// 雷电将军 · 麻痹 — 感电每次结算（不是每层）给「麻痹」+2；
// 感电在敌方回合末结算，而 startPlayerTurn 会先清零 enemyNextActionDrain，
// 所以麻痹先存进 charState.paralysis，等玩家回合开始再注入 enemyNextActionDrain，
// 下一回合敌方算行动力时 ap -= drain（负数由战斗流程钳到 0）。

import type { SoloCharCtx, SoloCharDef, SoloCharHooks } from "./types.js";

/** charState 中待注入的麻痹值键名（存档字段，改动会破坏旧档兼容） */
const PARALYSIS_KEY = "paralysis";

/** 每次感电结算给敌方下回合行动力造成的减益（固定 2，与层数无关） */
const PARALYSIS_PER_TICK = 2;

function paralysisOf(ctx: SoloCharCtx): number {
  return ctx.combat.charState[PARALYSIS_KEY] ?? 0;
}

const hooks: SoloCharHooks = {
  /** 感电结算（敌方回合末，layers = 结算前层数）：每次结算 +2，不按层数放大 */
  onShockTick(ctx, _layers) {
    ctx.combat.charState[PARALYSIS_KEY] = paralysisOf(ctx) + PARALYSIS_PER_TICK;
  },

  /** 玩家回合开始（drain 已清零）：把上一敌方回合攒下的麻痹注入下个敌方回合 */
  onTurnStart(ctx) {
    const c = ctx.combat;
    c.enemyNextActionDrain += paralysisOf(ctx);
    c.charState[PARALYSIS_KEY] = 0;
  },
};

export const RAIDEN: SoloCharDef = {
  id: 3,
  name: "雷电将军",
  title: "雷神",
  startDeck: { aoshu: 2, gandian: 1, gedang: 1 },
  maxHpMod: 0,
  schema: { paralysis: 0 },
  hooks,
};
