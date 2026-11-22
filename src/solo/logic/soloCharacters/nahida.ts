// 纳西妲 · 奇偶 — 按「实际支付的行动力」判定奇偶：
// 连续两张出牌里，先奇费（paidCost % 2 === 1）后偶费（=== 0）时，下回合行动力 +6。
// 偶数先出 / 奇数先出（如 4→3）不触发；4→3→4 只在第二组 3→4 触发一次。
// 本回合还没出牌时 lastParity = -1，奇偶状态存 charState.lastParity（随存档保存）。

import type { SoloCharCtx, SoloCharDef, SoloCharHooks } from "./types.js";

/** charState 中上一张牌的奇偶键名（存档字段，改动会破坏旧档兼容） */
const PARITY_KEY = "lastParity";
/** 本回合还没出过牌 */
const NO_PARITY = -1;
/** 奇费 → 偶费 一组的下回合行动力奖励 */
const PARITY_AP_BONUS = 6;

function parityOf(ctx: SoloCharCtx): number {
  return ctx.combat.charState[PARITY_KEY] ?? NO_PARITY;
}

const hooks: SoloCharHooks = {
  /** 新回合：重置为「还没出牌」 */
  onTurnStart(ctx) {
    ctx.combat.charState[PARITY_KEY] = NO_PARITY;
  },

  /** 出牌结算后：奇费紧跟偶费 → 下回合行动力 +6（一次出牌只判定一次） */
  onCardPlayed(ctx, _card, _count, paidCost) {
    const c = ctx.combat;
    const parity = paidCost % 2; // 1 = 奇数费 / 0 = 偶数费
    if (parityOf(ctx) === 1 && parity === 0) {
      c.nextTurnApBonus += PARITY_AP_BONUS;
    }
    c.charState[PARITY_KEY] = parity;
  },
};

export const NAHIDA: SoloCharDef = {
  id: 4,
  name: "纳西妲",
  title: "草神",
  startDeck: { mengji: 1, aoshu: 1, gedang: 1, jici: 1 },
  maxHpMod: 0,
  schema: { lastParity: NO_PARITY },
  hooks,
};
