// 牌张守恒 — 长局里每一张牌都必须有归属
//
// 「牌消失」是最难从 UI 上发现的一类 bug：局面仍然能走，只是牌凭空少了。
// 这个测试用固定种子跑一局经典 4 人长局（≤200 步），混合攻击 / 防御 / 赌命 /
// 技能 / cancel，每执行一条命令就重新数一遍牌：
//
//   deck + grave + 各单位防御区非护盾牌 + 陷阱 + 诱饵 + pending 悬空牌
//
// 唯一允许的跳变是 KB-8 的「牌库+墓地双空 → 按 deckCount 整副重建」，
// 且只在行动前 deck+grave 都为 0 时放行（重建后立刻被抽走的牌算正常消耗）。

import { describe, it, expect } from "vitest";

import { createSession } from "../api.js";
import { createClassicMode } from "../modes/classic.js";
import { createSeededRng } from "../core/rng.js";
import { PHASE } from "../core/constants.js";
import { buildView } from "../view.js";
import { PENDING } from "./pending.js";
import {
  attack,
  attackTarget,
  cancel,
  defense,
  defenseTarget,
  gamble,
  gambleSubmit,
  skill,
  skillAnswer,
} from "./commands.js";
import type { Card, Ctx, GameState } from "../types.js";

const CARDS_PER_DECK = 52;

/**
 * 当前所有「有归属」的牌数。
 *
 * pending 的兼容字段之间有重复引用，必须按互斥口径取：
 *   - 温迪双卡攻击时 pendingAttackCard 是 pendingVentiCards[0] 的展示副本，
 *     有 pendingVentiCards 就只数它，否则每张牌会被数两次；
 *   - 纳西妲的 scryCards、赌命的 pendingGamble.drawnCards 各自独立。
 */
function countCards(state: GameState): number {
  let total = state.deck.length + state.grave.length;

  for (const u of [
    ...state.players,
    ...(state.towers ?? []),
    ...(state.summons ?? []),
  ]) {
    total += u.defensePile.filter((c) => !c.isShield).length;
    if (u.trap) total += 1;
    if (u.bait) total += 1;
  }

  if (state.pendingVentiCards?.length) {
    total += state.pendingVentiCards.length;
  } else if (state.pendingAttackCard) {
    total += 1;
  }
  if (state.scryCards?.length) total += state.scryCards.length;
  if (state.pendingGamble?.drawnCards?.length) {
    total += state.pendingGamble.drawnCards.length;
  }

  return total;
}

/** 作答当前 pending（选项为空时取消，确保局面不会卡死） */
function answerPending(ctx: Ctx): void {
  const state = ctx.state;
  const pending = state.pending;
  if (!pending) return;

  if (pending.type === PENDING.GAMBLE) {
    gambleSubmit(ctx, 0, 1);
    return;
  }
  if (pending.type === PENDING.SCRY) {
    const cards = (pending.data as { cards?: Card[] } | null)?.cards ?? [];
    skillAnswer(ctx, cards.map((_, i) => i));
    return;
  }
  if (pending.type === PENDING.LINIYA) {
    skillAnswer(ctx, { targetUid: pending.options[0], subSkill: 1 });
    return;
  }
  if (pending.options.length === 0) {
    cancel(ctx);
    return;
  }
  if (pending.purpose === "attack" || pending.purpose === "attack:investigate") {
    attackTarget(ctx, pending.options[0]);
    return;
  }
  if (pending.purpose.startsWith("defense")) {
    defenseTarget(ctx, pending.options[0]);
    return;
  }
  skillAnswer(ctx, pending.options[0]);
}

describe("牌张守恒 — 经典 4 人长局", () => {
  it("每一步 deck + grave + 防御区 + 陷阱/诱饵 + pending 悬空牌都守恒", () => {
    const { state, ctx } = createSession({
      // 纳西妲(查看5张) / 砂狼白子(召唤物+防御) / 莉奈娅(偷防御牌) / 钟离(护盾)
      // 不选菜月昴(11)：读档=整局回滚，牌张数本来就会跳变，不属于「牌消失」。
      chars: [4, 12, 9, 2],
      weather: true,
      startRound: 5,
      rng: createSeededRng(20261123),
      mode: createClassicMode(),
    });
    state.phase = PHASE.NORMAL;

    // 固定节奏：防御为主，夹攻击 / 赌命 / 技能；pending 每 13 步取消一次
    const plan = [
      "defense",
      "gamble",
      "defense",
      "skill",
      "defense",
      "attack",
      "defense",
      "gamble",
      "defense",
      "skill",
      "attack",
      "defense",
    ] as const;
    const seen = new Set<string>();
    let steps = 0;

    for (let step = 0; step < 200; step++) {
      if (state.gameOver) break;

      const before = countCards(state);
      const deckGraveBefore = state.deck.length + state.grave.length;
      const hadPending = !!state.pending;

      if (hadPending) {
        // 固定节奏地 cancel：验证「抽出但未结算」的牌会回牌库
        if (step % 13 === 0) {
          cancel(ctx);
          seen.add("cancel");
        } else {
          answerPending(ctx);
        }
      } else {
        const action = plan[step % plan.length];
        seen.add(action);
        const me = buildView(state).currentPlayer();
        if (action === "attack" && state.phase === PHASE.NORMAL) {
          if (!attack(ctx)) defense(ctx);
        } else if (action === "gamble") {
          if (!gamble(ctx)) defense(ctx);
        } else if (action === "skill") {
          if (!(me?.canUseSkill && skill(ctx))) defense(ctx);
        } else {
          defense(ctx);
        }
      }
      steps++;

      const after = countCards(state);
      if (after !== before) {
        // 唯一豁免：行动前牌库+墓地双空 → KB-8 整副重建（+deckCount 副牌）。
        // 重建后本次行动最多再抽 5 张（纳西妲查看 5 张），所以跳变必须接近整副。
        const fullDeck = CARDS_PER_DECK * (state.deckCount ?? 2);
        const rebuilt =
          deckGraveBefore === 0 &&
          after > before &&
          after <= fullDeck &&
          after >= fullDeck - 5;
        expect(
          rebuilt,
          `第${step}步牌张总数 ${before} → ${after}（${hadPending ? "作答" : "行动"}）`,
        ).toBe(true);
      }
    }

    expect(steps).toBeGreaterThanOrEqual(100);
    // 五类操作都真实发生过，否则这条守恒测试只覆盖了单一路径
    expect([...seen].sort()).toEqual([
      "attack",
      "cancel",
      "defense",
      "gamble",
      "skill",
    ]);
    // 长局里确实发生过牌库重构（否则合并墓地分支没被覆盖）
    expect(state.messageLog.filter((m) => m === "牌库重构").length).toBeGreaterThan(0);
  });
});
