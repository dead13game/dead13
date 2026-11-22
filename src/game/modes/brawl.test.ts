import { describe, it, expect } from "vitest";

import { createSession, dispatch } from "../api.js";
import { createGameState } from "../flow/setup.js";
import { createBrawlMode, initBrawlOrder } from "./brawl.js";
import type { BrawlInfo, BrawlMode, BrawlModeRuntime } from "./brawl.js";
import { createTowers, towersOf } from "../core/units.js";
import {
  ATTACK_MODIFIERS,
  DEFENSE_MODIFIERS,
  collectModifiers,
  reduceModifiers,
} from "../rules/modifiers.js";
import type { GameState } from "../types.js";

/**
 * 团战 adapter 的 info 是数据对象，而 ModeAdapter 把 info 声明成旧的方法签名。
 * 先收窄到工厂声明的 BrawlMode，再按运行时扩展形状拿 info（不做 any 断言）。
 */
function brawlInfo(state: GameState): BrawlInfo {
  const adapter = state.mode as BrawlMode | null;
  if (!adapter) throw new Error("局面尚未安装团战模式");
  return (adapter as BrawlModeRuntime).info;
}

function newBrawl(chars = [13, 14, 15, 16, 1, 2]) {
  const state = createGameState();
  const mode = createBrawlMode({
    maxRounds: 60,
    respawnRounds: 5,
    playerTeamId: 0,
  });
  const { ctx } = createSession({
    state,
    chars,
    weather: false,
    startRound: 1,
    teamIds: [0, 0, 0, 1, 1, 1],
    mode,
  });
  createTowers(state, [0, 1]);
  initBrawlOrder(ctx);
  return { state, ctx, mode };
}

describe("3v3 团战 — 基础局面", () => {
  it("6 英雄 + 每队 5 塔，开局进入 4 回合和平期", () => {
    const { state } = newBrawl();
    expect(state.players).toHaveLength(6);
    expect(towersOf(state, 0)).toHaveLength(5);
    expect(towersOf(state, 1)).toHaveLength(5);
    expect(state.phase).toBe("peace");
    expect(state.peaceRounds).toBe(4);
    expect(state.round).toBe(1);
  });

  it("前 4 回合禁止攻击，第 5 回合开战", () => {
    const { state } = newBrawl();
    expect(dispatch(state, { type: "attack" })).toBe(false);
    state.round = 4;
    expect(dispatch(state, { type: "attack" })).toBe(false);
    state.round = 5;
    state.phase = "normal";
    expect(dispatch(state, { type: "attack" })).toBe(true);
  });

  it("行动顺序按当前 HP 升序，同血随机但 uid 稳定", () => {
    const { state, ctx } = newBrawl();
    state.players[0].hp = 12;
    state.players[1].hp = 3;
    state.players[2].hp = 8;
    state.players[3].hp = 5;
    state.players[4].hp = 10;
    state.players[5].hp = 1;
    initBrawlOrder(ctx);
    const hps = state.players.map((p) => p.hp);
    expect(hps).toEqual([...hps].sort((a, b) => a - b));
  });

  it("和平期塔群待命；开战后 5 座塔 → 敌方全体 2 点", () => {
    const { state, mode, ctx } = newBrawl();
    const enemyBeforePeace = state.players
      .filter((p) => p.teamId === 1)
      .map((p) => p.hp);
    mode.onRoundEnd(ctx, 1);
    expect(
      state.players.filter((p) => p.teamId === 1).map((p) => p.hp),
    ).toEqual(enemyBeforePeace);

    state.phase = "normal";
    const enemyBefore = state.players
      .filter((p) => p.teamId === 1)
      .map((p) => p.hp);
    mode.onRoundEnd(ctx, 5);
    const enemyAfter = state.players
      .filter((p) => p.teamId === 1)
      .map((p) => p.hp);
    enemyAfter.forEach((hp, i) => {
      expect(enemyBefore[i] - hp).toBe(2);
    });
  });

  it("塔数 <3 → 3 点伤害", () => {
    const { state, mode, ctx } = newBrawl();
    state.phase = "normal";
    towersOf(state, 0).forEach((t, i) => {
      t.alive = i < 2;
    });
    const enemyBefore = state.players
      .filter((p) => p.teamId === 1)
      .map((p) => p.hp);
    mode.onRoundEnd(ctx, 5);
    const enemyAfter = state.players
      .filter((p) => p.teamId === 1)
      .map((p) => p.hp);
    enemyAfter.forEach((hp, i) => {
      expect(enemyBefore[i] - hp).toBe(3);
    });
  });

  it("拆光敌方 5 塔 → 我方胜利", () => {
    const { state, mode, ctx } = newBrawl();
    towersOf(state, 1).forEach((t) => {
      t.alive = false;
      t.hp = 0;
    });
    mode.checkGameOver(ctx);
    expect(state.gameOver).toBe(true);
    expect(brawlInfo(state).result?.winnerTeam).toBe(0);
  });
});

describe("3v3 团战 — 复活", () => {
  it("阵亡 5 回合后满状态复活，获得 3 张防御牌并第一个行动", () => {
    const { state, ctx, mode } = newBrawl();
    const hero = state.players.find((p) => p.teamId === 0);
    if (!hero) throw new Error("测试局面缺少我方英雄");
    hero.alive = false;
    hero.hp = 0;
    hero.respawnRound = 5;
    hero.resources.skillUses = 0;
    hero.char.chorus = 9;

    state.round = 5;
    mode.onNewRound(ctx, 5);

    expect(hero.alive).toBe(true);
    expect(hero.hp).toBe(hero.maxHp);
    expect(hero.defensePile).toHaveLength(3);
    expect(hero.resources.skillUses).toBeGreaterThan(0);
    expect(hero.char.chorus ?? 0).toBe(0);
    expect(state.players[0].uid).toBe(hero.uid);
  });

  it("复活不重置圣遗物次数与击破，但取消激活（T-4）", () => {
    const { state, ctx, mode } = newBrawl();
    const hero = state.players.find((p) => p.teamId === 0);
    if (!hero) throw new Error("测试局面缺少我方英雄");
    hero.alive = false;
    hero.hp = 0;
    hero.respawnRound = 5;
    hero.resources.holyWordUses = 1;
    hero.resources.breakCount = 5;
    hero.artifact.active = true;
    hero.artifact.roundsLeft = 1;

    state.round = 5;
    mode.onNewRound(ctx, 5);

    expect(hero.alive).toBe(true);
    expect(hero.resources.holyWordUses).toBe(1);
    expect(hero.resources.breakCount).toBe(5);
    expect(hero.artifact.active).toBe(false);
    expect(hero.artifact.roundsLeft).toBe(0);
  });
});

describe("3v3 团战 — 劣势补偿（攻防 +2×人数差）", () => {
  /** 让某队前 n 名英雄阵亡（不设 respawnRound，保持阵亡） */
  function killHeroes(state: GameState, teamId: number, n: number) {
    state.players
      .filter((p) => p.teamId === teamId)
      .slice(0, n)
      .forEach((p) => {
        p.alive = false;
        p.hp = 0;
      });
  }

  it("3v2：劣势方每个存活英雄 brawlBonus=2，优势方=0，且不再发防御牌", () => {
    const { state, ctx, mode } = newBrawl();
    killHeroes(state, 1, 1);
    const defenseBefore = state.players.map((p) => p.defensePile.length);

    mode.onNewRound(ctx, 2);

    for (const p of state.players.filter((p) => p.teamId === 1 && p.alive)) {
      expect(p.effects.brawlBonus).toBe(2);
    }
    for (const p of state.players.filter((p) => p.teamId === 0)) {
      expect(p.effects.brawlBonus).toBe(0);
    }
    // 替换旧补给：不再发防御牌
    expect(state.players.map((p) => p.defensePile.length)).toEqual(defenseBefore);
    // 塔不吃劣势补偿（加成只写在存活英雄身上）
    expect(state.towers?.every((t) => t.effects.brawlBonus === 0)).toBe(true);
  });

  it("3v1：劣势方每个存活英雄 brawlBonus=4", () => {
    const { state, ctx, mode } = newBrawl();
    killHeroes(state, 0, 2);

    mode.onNewRound(ctx, 2);

    const weaker = state.players.filter((p) => p.teamId === 0 && p.alive);
    expect(weaker).toHaveLength(1);
    weaker.forEach((p) => expect(p.effects.brawlBonus).toBe(4));
    state.players
      .filter((p) => p.teamId === 1)
      .forEach((p) => expect(p.effects.brawlBonus).toBe(0));
  });

  it("人数相等时清零（上回合残留的加成不保留）", () => {
    const { state, ctx, mode } = newBrawl();
    state.players.forEach((p) => {
      p.effects.brawlBonus = 6;
    });

    mode.onNewRound(ctx, 2);

    state.players.forEach((p) => expect(p.effects.brawlBonus).toBe(0));
  });

  it("攻击管道：劣势方普攻 +2（3v2）/ +4（3v1），weather=false 无其它加成", () => {
    const v2 = newBrawl();
    killHeroes(v2.state, 1, 1);
    v2.mode.onNewRound(v2.ctx, 2);
    const attacker2 = v2.state.players.find((p) => p.teamId === 1 && p.alive);
    const target2 = v2.state.players.find((p) => p.teamId === 0);
    if (!attacker2 || !target2) throw new Error("测试局面缺少英雄");
    const env2 = {
      kind: "attack",
      source: attacker2,
      target: target2,
      trapTriggered: false,
      besieged: false,
    };
    expect(
      reduceModifiers(v2.ctx, 5, collectModifiers(ATTACK_MODIFIERS), env2).total,
    ).toBe(7);

    const v1 = newBrawl();
    killHeroes(v1.state, 1, 2);
    v1.mode.onNewRound(v1.ctx, 2);
    const attacker1 = v1.state.players.find((p) => p.teamId === 1 && p.alive);
    const target1 = v1.state.players.find((p) => p.teamId === 0);
    if (!attacker1 || !target1) throw new Error("测试局面缺少英雄");
    const env1 = {
      kind: "attack",
      source: attacker1,
      target: target1,
      trapTriggered: false,
      besieged: false,
    };
    expect(
      reduceModifiers(v1.ctx, 5, collectModifiers(ATTACK_MODIFIERS), env1).total,
    ).toBe(9);
  });

  it("无人机不吃劣势攻防加成", () => {
    const { state, ctx, mode } = newBrawl();
    killHeroes(state, 1, 1);
    mode.onNewRound(ctx, 2);
    const owner = state.players.find((p) => p.teamId === 1 && p.alive);
    const target = state.players.find((p) => p.teamId === 0);
    if (!owner || !target) throw new Error("测试局面缺少英雄");
    expect(owner.effects.brawlBonus).toBe(2);

    const droneEnv = {
      kind: "drone",
      source: owner,
      target,
      trapTriggered: false,
      besieged: false,
    };
    expect(
      reduceModifiers(ctx, 5, collectModifiers(ATTACK_MODIFIERS), droneEnv).total,
    ).toBe(5);
  });

  it("防御管道：劣势方每张防御牌 +2（3v2）/ +4（3v1）", () => {
    const v2 = newBrawl();
    killHeroes(v2.state, 1, 1);
    v2.mode.onNewRound(v2.ctx, 2);
    const hero2 = v2.state.players.find((p) => p.teamId === 1 && p.alive);
    if (!hero2) throw new Error("测试局面缺少英雄");
    const env2 = { kind: "defense", source: hero2, target: null };
    expect(
      reduceModifiers(v2.ctx, 5, collectModifiers(DEFENSE_MODIFIERS), env2).total,
    ).toBe(7);

    const v1 = newBrawl();
    killHeroes(v1.state, 1, 2);
    v1.mode.onNewRound(v1.ctx, 2);
    const hero1 = v1.state.players.find((p) => p.teamId === 1 && p.alive);
    if (!hero1) throw new Error("测试局面缺少英雄");
    const env1 = { kind: "defense", source: hero1, target: null };
    expect(
      reduceModifiers(v1.ctx, 5, collectModifiers(DEFENSE_MODIFIERS), env1).total,
    ).toBe(9);
  });
});

describe("3v3 团战 — 60 回合判定", () => {
  it("拆塔数多者胜", () => {
    const { state, ctx, mode } = newBrawl();
    towersOf(state, 1)[0].alive = false;
    state.round = 60;
    state.phase = "normal";
    mode.onRoundEnd(ctx, 60);
    expect(state.gameOver).toBe(true);
    expect(brawlInfo(state).result?.winnerTeam).toBe(0);
    expect(brawlInfo(state).result?.reason).toContain("拆塔数");
  });
});
