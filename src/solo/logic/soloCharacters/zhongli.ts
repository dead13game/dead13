// 钟离 · 岩之护佑 — 护盾增益按「半点累计」结算：
// 每点护盾按 3 个半点计（T = amount × 3 + 结转），实际获得 floor(T / 2)，余数留到下次。
// 例：1 盾 → 1（结转 1）；再 1 盾 → 2（合计 3）；单次 2 盾 → 3；单次 3 盾 → 4。
// 结转存 charState.defCarry（随存档保存，跨回合保留，战斗开始时按 schema 清零）。

import type { SoloCharCtx, SoloCharDef, SoloCharHooks } from "./types.js";

/** charState 中护盾半点结转的键名（存档字段，改动会破坏旧档兼容） */
const CARRY_KEY = "defCarry";

const hooks: SoloCharHooks = {
  /** 护盾获取：半点累计，向下取整发放，余数留到下一次 */
  modifyShieldGain(ctx, amount) {
    const total = amount * 3 + (ctx.combat.charState[CARRY_KEY] ?? 0);
    const gain = Math.floor(total / 2);
    ctx.combat.charState[CARRY_KEY] = total % 2;
    return gain;
  },
};

export const ZHONGLI: SoloCharDef = {
  id: 2,
  name: "钟离",
  title: "岩神",
  startDeck: { gedang: 2, tiebi: 1, mengji: 1 },
  maxHpMod: 0,
  schema: { defCarry: 0 },
  hooks,
};
