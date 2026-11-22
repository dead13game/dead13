// T-1 回归：经典模式和平期改为「按阶段判定」
//
// 旧规则 attackGate:"round" + attackMinRound:4 会让第 4 回合（仍处 PEACE）放行普攻。
// 现在两个模式都用 attackGate:"phase"：第 1–4 回合 PEACE 拒绝攻击，第 5 回合才能打。

import { describe, it, expect } from "vitest";

import { createGameState, initGame } from "./setup.js";
import { createContext } from "./context.js";
import { attachTurnEngine } from "./turn.js";
import { attack } from "./commands.js";
import { createSeededRng } from "../core/rng.js";
import { createClassicMode } from "../modes/classic.js";
import { PHASE } from "../core/constants.js";
import type { Ctx, GameState, ModeAdapter } from "../types.js";

function makeGame(mode: ModeAdapter): { state: GameState; ctx: Ctx } {
  const state = createGameState();
  initGame(state, { chars: [3, 1], startRound: 1, mode });
  const ctx = createContext(state, { rng: createSeededRng(5), mode });
  attachTurnEngine(ctx);
  return { state, ctx };
}

/** 让所有存活者各行动一次 → 回合 +1（触发 roundStart 的阶段切换） */
function passFullRound(ctx: Ctx): void {
  const alive = ctx.state.players.filter((p) => p.alive).length;
  for (let i = 0; i < alive; i++) ctx.turn.pass();
}

describe("经典模式 — 和平期按阶段判定（T-1）", () => {
  it("规则值：attackGate=phase，且不再声明 attackMinRound", () => {
    const mode = createClassicMode();
    expect(mode.rules.attackGate).toBe("phase");
    expect(mode.rules.attackMinRound).toBeUndefined();
  });

  it("第 4 回合仍处 PEACE → 普攻被拒", () => {
    const { state, ctx } = makeGame(createClassicMode());
    state.round = 4;
    expect(state.phase).toBe(PHASE.PEACE);

    expect(attack(ctx)).toBe(false);
    expect(state.messageLog).toContain("和平阶段禁止攻击");
    expect(state.pending).toBeNull();
  });

  it("第 5 回合切换到 NORMAL → 普攻放行", () => {
    const { state, ctx } = makeGame(createClassicMode());
    state.round = 4;
    expect(attack(ctx)).toBe(false);

    passFullRound(ctx);
    expect(state.round).toBe(5);
    expect(state.phase).toBe(PHASE.NORMAL);

    expect(attack(ctx)).toBe(true);
    expect(state.pending?.purpose).toBe("attack");
  });
});
