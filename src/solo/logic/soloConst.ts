// 单机模式数值常量 — 玩家基准 / 节点元信息 / 商店定价 / 经验曲线
// 纯逻辑层，零依赖（设计文档 docs/solo-roguelike-design.md v0.8）

import type { SoloAttrs } from "./types.js";

// ---- 数值常量（12.1 玩家基准）----
export const SOLO_CONST = {
  INIT_ATTRS: { str: 2, mag: 2, def: 2 }, // 初始属性
  ATTR_POINTS_PER_LEVEL: 2, // 每级 +2 属性点
  HP_BASE: 20, // 最大 HP = 20 + def × 2
  HP_PER_DEF: 2,
  HAND_KIND_LIMIT: 6, // 手牌种类上限
  AI_PLAY_DELAY: 1500, // AI 出牌慢放延迟（ms）
  SPIRIT_PER_ACTION: 5, // 玛薇卡：每 5 层斗志 → 行动力 +1
  TURN_LIMIT: 30, // 平局回合上限
  POKER_DRAW: 3, // 每回合抽 3 张扑克（抽3选2）
};

/** 节点类型元信息（图标 + 名称，避免 UI 层硬编码映射） */
export const NODE_META: Record<string, { icon: string; name: string }> = {
  battle: { icon: "⚔️", name: "战斗" },
  event: { icon: "❓", name: "事件" },
  shop: { icon: "🛒", name: "商店" },
  camp: { icon: "🏕️", name: "营地" },
};

// ---- 经验曲线（12.4）：1→2 ... 9→10 ----
export const EXP_CURVE = [10, 14, 19, 25, 32, 40, 49, 59, 70];

// ---- 商店定价（12.6）----
export const SHOP_PRICE = {
  buyCommon: 15,
  buyRare: 25,
  removeBase: 20, // 删卡基础价，每删 1 张 +5
  removeIncrement: 5,
  healPer5: 5, // 每 5 HP 收费
  upgrade: 15, // 升级卡（数值 +2）
};

/** 最大 HP = 20 + 防御 × 2 */
export function calcMaxHp(attrs?: Partial<SoloAttrs> | null): number {
  return SOLO_CONST.HP_BASE + (attrs?.def ?? 0) * SOLO_CONST.HP_PER_DEF;
}
