// 薇斯纳 · 连击 — 同回合连续打出攻击卡时，第 N 张攻击卡吃倍率。
// 倍率表（n = 本回合第几张攻击卡）：n≥5 ×3 / n=4 ×2 / n=3 ×1.5 / 其余 ×1；
// 打出一张非攻击卡（防御 / 功能 / 治愈）立即清零连击。
// 「一次出牌」= 一次出牌动作：同名牌一次打 N 张只算 1 张攻击卡。
//
// 倍率通过 SoloCard.dmgMul 交给 solveCombat#playCard 统一结算（不在这里直接改伤害），
// 连击数存 charState.combo（随存档保存）。

import type { SoloCard } from "../types.js";
import type { SoloCharCtx, SoloCharDef, SoloCharHooks } from "./types.js";

/** charState 中连击数的键名（存档字段，改动会破坏旧档兼容） */
const COMBO_KEY = "combo";

function comboOf(ctx: SoloCharCtx): number {
  return ctx.combat.charState[COMBO_KEY] ?? 0;
}

/** 攻击卡 = 物理，或非治愈的法术（治愈只回血，不算攻击） */
function isAttackCard(card: SoloCard): boolean {
  return card.type === "physical" || (card.type === "magic" && !card.heal);
}

/** 连击倍率表：第 3 张 ×1.5 / 第 4 张 ×2 / 第 5 张起 ×3 */
function comboMultiplier(n: number): number {
  if (n >= 5) return 3;
  if (n === 4) return 2;
  if (n === 3) return 1.5;
  return 1;
}

const hooks: SoloCharHooks = {
  /** 新回合：连击清零 */
  onTurnStart(ctx) {
    ctx.combat.charState[COMBO_KEY] = 0;
  },

  /** 出牌结算前：攻击卡按「本回合第几张」写入瞬时伤害倍率（n=1 不加字段） */
  modifyCardEffect(ctx, card) {
    if (!isAttackCard(card)) return;
    const n = comboOf(ctx) + 1;
    if (n <= 1) return;
    return { ...card, dmgMul: comboMultiplier(n) };
  },

  /** 出牌结算后：攻击卡连击 +1，非攻击卡清零（一次出牌只算 1 次） */
  onCardPlayed(ctx, card) {
    ctx.combat.charState[COMBO_KEY] = isAttackCard(card) ? comboOf(ctx) + 1 : 0;
  },
};

export const WEISINA: SoloCharDef = {
  id: 16,
  name: "薇斯纳",
  title: "连击",
  startDeck: { mengji: 2, lianji: 1, pojia: 1 },
  maxHpMod: 0,
  schema: { combo: 0 },
  hooks,
};
