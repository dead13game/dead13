// 玛薇卡 · 火神 — 单机模式唯一已实现角色插件
// 斗志（combat.charState.spirit）：对敌破盾 / 打出「狂怒」累积，每 5 层行动力 +1。
// 原 combat.fightingSpirit 的破盾攒斗志、每 5 层 +1 行动力逻辑迁入本文件钩子。

import { SOLO_CONST } from "../soloConst.js";
import type { SoloCharCtx, SoloCharDef, SoloCharHooks } from "./types.js";

/** charState 中斗志的键名（存档字段，改动会破坏旧档兼容） */
const SPIRIT_KEY = "spirit";

function spiritOf(ctx: SoloCharCtx): number {
  return ctx.combat.charState[SPIRIT_KEY] ?? 0;
}

const hooks: SoloCharHooks = {
  /** 选完扑克：每 5 层斗志 → 行动力 +1（抽牌数不变） */
  onPokerPicked(ctx, ap, draw) {
    const bonus = Math.floor(spiritOf(ctx) / SOLO_CONST.SPIRIT_PER_ACTION);
    return { actionPoints: ap + bonus, drawCount: draw };
  },

  /** 打掉敌方护盾 → 斗志 += 实际破盾量 */
  onShieldBroken(ctx, amount) {
    ctx.combat.charState[SPIRIT_KEY] = spiritOf(ctx) + amount;
  },

  /**
   * 「狂怒」等带 fightingSpirit 标签的卡：叠加斗志。
   * paidCost（实际支付行动力）目前不参与玛薇卡结算，保留参数对齐钩子签名。
   */
  onCardPlayed(ctx, card, count, _paidCost) {
    if (card.fightingSpirit) {
      ctx.combat.charState[SPIRIT_KEY] = spiritOf(ctx) + card.fightingSpirit * count;
    }
  },
};

export const MAWEIKA: SoloCharDef = {
  id: 6,
  name: "玛薇卡",
  title: "火神",
  startDeck: { mengji: 2, zhongji: 1, gedang: 1 },
  maxHpMod: 0,
  schema: { spirit: 0 },
  hooks,
};
