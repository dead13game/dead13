import { describe, expect, it } from "vitest";

import { canAttackAi } from "./index.js";
import { PHASE } from "../core/constants.js";
import type { AiViewState } from "../types.js";

function makeView(): AiViewState {
  return {
    players: [],
    currentPlayerIndex: 0,
    deck: [],
    currentWeather: null,
    phase: PHASE.PEACE,
    round: 4,
    matchContext: null,
  };
}

describe("AI 攻击门槛（T-1 契约）", () => {
  it("PEACE 阶段一律不攻击，哪怕 round 已到 4", () => {
    const view = makeView();
    view.round = 4;
    expect(view.phase).toBe(PHASE.PEACE);
    expect(canAttackAi(view)).toBe(false);
  });

  it("NORMAL 阶段允许攻击（经典/世界杯/联赛/团战同一口径）", () => {
    const view = makeView();
    view.phase = PHASE.NORMAL;
    expect(canAttackAi(view)).toBe(true);
  });
});
