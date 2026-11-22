// 雷电将军 · 无想的一刀 — 伤害回归
//
// T-5：删掉「施法者 characterId === 6 就加斗志」的死分支（施法者必为雷电 3），
// 这里锁死伤害公式：基础 27，烈日 +2，不再受斗志影响。

import { describe, it, expect } from "vitest";

import { createContext } from "../flow/context.js";
import { createPlayer } from "../core/player.js";
import { createSeededRng } from "../core/rng.js";
import { createDeck } from "../core/cards.js";
import { STEP } from "../core/constants.js";
import { CHARACTERS, characterStateFor } from "./index.js";
import raiden from "./raiden.js";
import type { Ctx, GameState, Pending, Player } from "../types.js";

function makeCtx(): Ctx {
  const state: GameState = {
    players: [],
    towers: [],
    summons: [],
    unitSeq: 0,
    drawFeed: [],
    drawSeq: 0,
    currentPlayerIndex: 0,
    deck: createDeck(),
    grave: [],
    messageLog: [],
    soundQueue: [],
    soundSeq: 0,
    idSeq: 0,
    round: 10,
    phase: "normal",
    step: STEP.PICK_ACTION,
    pending: null,
    turn: { extraAction: false, suspend: null, resync: false, savedBy: null },
    peaceRounds: 0,
    peaceStartRound: 0,
    gameOver: false,
    winnerIndex: -1,
    currentWeather: null,
    nextWeather: null,
    useWeather: false,
    weatherDeck: [],
    mode: { id: "test", rules: {} },
    pendingAttackCard: null,
    pendingVentiCards: null,
    scryCards: null,
    pendingGamble: null,
  };
  const ctx = createContext(state, { rng: createSeededRng(1) });
  ctx.attachEngine({ pass() {}, extra() {}, next() {} });
  return ctx;
}

/** 只给角色插件看 `purpose` / `data` 的最小待决对象（type/asker 按命令层惯例填） */
function pendingOf(purpose: string): Pending {
  return { type: "target", purpose, asker: 1, options: [], data: null };
}

function addHero(ctx: Ctx, uid: number, characterId: number): Player {
  const meta = CHARACTERS[characterId];
  const p = createPlayer({
    uid,
    index: ctx.state.players.length,
    characterId,
    meta,
    charState: characterStateFor(characterId),
  });
  ctx.state.players.push(p);
  return p;
}

/** 雷电打一个 50 血的靶子，返回扣血量 */
function castRaiden({ spirit = 0 } = {}): number {
  const ctx = makeCtx();
  const caster = addHero(ctx, 1, 3);
  const target = addHero(ctx, 2, 1);
  target.hp = 50;
  target.maxHp = 50;
  if (spirit > 0) caster.char.fightingSpirit = spirit;

  raiden.onAnswer(ctx, caster, pendingOf("skill:raiden"), target.uid);
  return 50 - target.hp;
}

describe("雷电将军 — 无想的一刀伤害", () => {
  it("基础伤害 27 点", () => {
    expect(castRaiden()).toBe(27);
  });

  it("烈日当空 +2 → 29 点", () => {
    const ctx = makeCtx();
    const caster = addHero(ctx, 1, 3);
    const target = addHero(ctx, 2, 1);
    target.hp = 50;
    target.maxHp = 50;
    ctx.state.currentWeather = "sun";

    raiden.onAnswer(ctx, caster, pendingOf("skill:raiden"), target.uid);
    expect(50 - target.hp).toBe(29);
  });

  it("不因斗志改变：施法者斗志再高也仍是 27 点", () => {
    expect(castRaiden({ spirit: 5 })).toBe(27);
  });
});
