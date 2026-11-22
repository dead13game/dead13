// GameContext — 显式传递的运行时依赖
//
// 旧实现靠 6 组 `_injectXDeps()` 把 currentPlayer/addLog/ensureDeck/endAction
// 塞进各模块的模块级变量,测试里还必须再注入一遍。
//
// 新实现:所有规则/角色/流程函数的第一个参数都是 ctx。
//   - 依赖方向固定:flow → characters → rules → core,没有反向边
//   - 测试:createContext(state, { rng: createSeededRng(42) }) 一行
//   - ctx.turn 由 flow/turn.js 通过 attachEngine 注入,避免 context ↔ turn 循环

import { createRng } from "../core/rng.js";
import { createFullDeck, draw, shuffle } from "../core/cards.js";
import { CAT } from "../core/log.js";
import {
  alivePlayers,
  currentPlayer,
  playerByIndex,
  playerByUid,
} from "../core/player.js";
import {
  aliveUnits,
  allUnits,
  unitByUid,
} from "../core/units.js";
import { clearPending, setPending } from "./pending.js";
import type {
  Card,
  Ctx,
  DrawEventMeta,
  GameLogger,
  GameState,
  ModeAdapter,
  Pending,
  Rng,
  TurnEngine,
} from "../types.js";

const SOUND_QUEUE_LIMIT = 32;

export interface ContextDeps {
  rng?: Rng;
  logger?: GameLogger | null;
  mode?: ModeAdapter | null;
}

export function createContext(state: GameState, deps: ContextDeps = {}): Ctx {
  const rng = deps.rng ?? createRng();
  const logger = deps.logger ?? state.devLog ?? null;

  const ctx: Ctx = {
    state,
    rng,

    // ── 日志 ──
    log(msg) {
      state.messageLog.push(msg);
    },
    dev(cat, msg, data) {
      logger?.info?.(cat, msg, data);
    },
    devDebug(cat, msg, data) {
      logger?.debug?.(cat, msg, data);
    },
    devWarn(cat, msg, data) {
      logger?.warn?.(cat, msg, data);
    },
    devError(cat, msg, data) {
      logger?.error?.(cat, msg, data);
    },
    hpChange(...args) {
      logger?.hpChange?.(...args);
    },

    // ── 音效 ──
    sound(type) {
      if (!state.soundQueue) state.soundQueue = [];
      state.soundSeq = (state.soundSeq ?? 0) + 1;
      state.soundQueue.push({ type, seq: state.soundSeq });
      if (state.soundQueue.length > SOUND_QUEUE_LIMIT) {
        state.soundQueue.splice(
          0,
          state.soundQueue.length - SOUND_QUEUE_LIMIT,
        );
      }
    },

    // ── 玩家查询 ──
    players: {
      all: () => state.players,
      alive: () => alivePlayers(state),
      current: () => currentPlayer(state),
      byUid: (uid) => playerByUid(state, uid),
      byIndex: (i) => playerByIndex(state, i),
    },

    // ── 单位查询（英雄 + 塔 + 召唤物）──
    units: {
      all: () => allUnits(state),
      alive: () => aliveUnits(state),
      byUid: (uid) => unitByUid(state, uid),
    },

    // ── 牌堆 ──
    deck: {
      /** 抽 n 张(牌堆顶 = 数组尾部) */
      draw(n = 1) {
        const r = draw(state.deck, n);
        state.deck = r.remaining;
        return r.drawn;
      },
      /**
       * 保证牌库至少有 n 张。
       * 墓地非空时把「牌库剩余 + 墓地」一起洗回牌库（牌库里的 1..n-1 张不能丢）；
       * 合并后仍不足 n 张时不造牌，由调用方按实际抽到的数量处理。
       * 牌库与墓地同时为空时(牌全在防御区/陷阱里)按开局副数重新生成一副新牌库(KB-8)。
       */
      ensure(n = 1) {
        if (state.deck.length >= n) return;

        if (state.grave.length > 0) {
          const deckLeft = state.deck.length;
          const graveCount = state.grave.length;
          // 旧实现 state.deck = reshuffleFromGrave(state.grave) 只用墓地替换牌库，
          // 牌库剩余的 1..n-1 张会凭空消失。合并洗牌才守恒。
          state.deck = shuffle([...state.deck, ...state.grave], rng);
          state.grave = [];
          ctx.log("牌库重构");
          ctx.dev(
            CAT.DECK,
            `牌库重构: 牌库${deckLeft}张+墓地${graveCount}张 → 牌库${state.deck.length}张`,
            {
              deckLeft,
              graveCount,
              deckCount: state.deck.length,
              round: state.round,
            },
          );
          return;
        }

        if (state.deck.length > 0) return; // 牌不够但有牌,不做处理

        const decks = state.deckCount ?? 2;
        state.deck = shuffle(createFullDeck(decks), rng);
        ctx.log(`牌库耗尽，重新洗牌（${state.deck.length}张）`);
        ctx.devWarn(
          CAT.ANOMALY,
          `牌库与墓地同时为空，重新生成 ${decks} 副牌（KB-8 边界）`,
          { deckCount: state.deck.length, round: state.round },
        );
      },
      /** 把「抽出但未结算」的牌放回牌库并洗牌（cancel / 赌命抽不满） */
      putBack(cards) {
        const list = (cards ?? []).filter((c): c is Card => !!c);
        if (list.length === 0) return;
        state.deck = shuffle([...state.deck, ...list], rng);
        ctx.devDebug(
          CAT.DECK,
          `牌回牌库: ${list.length}张 → 牌库${state.deck.length}张`,
          { returned: list.map((c) => c.id), deckCount: state.deck.length },
        );
      },
      /** 入墓(跳过空值) */
      discard(...cards) {
        for (const c of cards) if (c) state.grave.push(c);
      },
      /** 牌库 + 墓地同时为空 = 资源耗尽(KB-8 的边界) */
      isExhausted() {
        return state.deck.length === 0 && state.grave.length === 0;
      },
    },

    // ── 决策 ──
    ask(pending) {
      // 模式可以改写可选目标（团战：按技能类型过滤敌我、把塔/召唤物加进目标）
      const mode = state.mode;
      if (mode?.filterPending) {
        const next = mode.filterPending(ctx, pending);
        if (next) pending = next;
      }
      // setPending 返回的永远是传入的同一个对象，这里直接回传它（语义等价，且给出非空类型）
      setPending(state, pending);
      return pending;
    },
    clearPending() {
      clearPending(state);
    },

    /**
     * 记录一次摸牌（仅驱动 UI 抽牌动画，不入存档）。
     * @param cards 实际摸到的牌
     */
    drawEvent(cards, meta = {}) {
      const list = (cards ?? []).filter((c): c is Card => !!c);
      if (list.length === 0) return null;
      state.drawSeq = (state.drawSeq ?? 0) + 1;
      const entry = {
        seq: state.drawSeq,
        kind: meta.kind ?? "draw",
        actorUid: meta.actorUid ?? null,
        source: meta.source ?? null,
        // 防御牌/无人机防御牌是暗牌，UI 只做抽牌动画、不展示点数
        hidden: !!meta.hidden,
        cards: list.map((c) => ({ ...c, faceUp: true })),
      };
      if (!Array.isArray(state.drawFeed)) state.drawFeed = [];
      state.drawFeed.push(entry);
      if (state.drawFeed.length > 30) {
        state.drawFeed.splice(0, state.drawFeed.length - 30);
      }
      return entry;
    },

    /** 生成可复现的唯一 id(替代 Date.now 造 id) */
    uniqueId(prefix = "id") {
      state.idSeq = (state.idSeq ?? 1e12) + 1;
      return `${prefix}-${state.idSeq}`;
    },

    // ── 回合(由 flow/turn.js 注入实现) ──
    turn: {
      pass() {
        return requireEngine(ctx).pass(ctx);
      },
      extra() {
        return requireEngine(ctx).extra(ctx);
      },
      next() {
        return requireEngine(ctx).next(ctx);
      },
      suspend(reason = true) {
        if (!state.turn) state.turn = { extraAction: false, suspend: null, resync: false, savedBy: null };
        state.turn.suspend = reason;
      },
      resync() {
        if (!state.turn) state.turn = { extraAction: false, suspend: null, resync: false, savedBy: null };
        state.turn.resync = true;
      },
    },

    engine: null,
    attachEngine(api) {
      ctx.engine = api;
      return ctx;
    },

    /** 模式适配器(P4 由 modes/* 挂载):提供 rules 配置与生命周期回调 */
    mode: deps.mode ?? state.mode ?? null,
  };

  return ctx;
}

function requireEngine(ctx: Ctx): TurnEngine {
  if (!ctx.engine) {
    throw new Error(
      "ctx.turn 尚未接线:请在创建 context 后调用 attachEngine(flow/turn.js)",
    );
  }
  return ctx.engine;
}
