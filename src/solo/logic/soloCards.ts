// 单机技能卡池（12.2，37 张在池 + 旧卡狂怒）与稀有度表
// 纯逻辑层，零依赖（设计文档 docs/solo-roguelike-design.md v0.8）
//
// 卡池结构：通用基础 8 / 破盾爆发 5 / 连段快攻 5 / 护盾反击 5 / 感电削弱 5 / 工具 9 = 37。
// `exclusive: 6` 的卡（铸盾术 / 旧卡狂怒）只投给玛薇卡的奖励池，不进商店与通用奖励池。
// 字段语义见 types.ts 的 SoloCard；结算顺序见 soloCombat.ts#playCard。

import type { SoloCard, SoloRarity } from "./types.js";

// type: physical=力量修正 / magic=法力修正 / defense=防御修正 / utility=功能
// cost: 行动力消耗；base: 基础数值（+对应属性修正）
export const SOLO_CARDS: Record<string, SoloCard> = {
  // ── 通用基础 8 ────────────────────────────────────────────
  mengji: { id: "mengji", name: "猛击", type: "physical", cost: 5, base: 3 },
  zhongji: { id: "zhongji", name: "重击", type: "physical", cost: 9, base: 6 },
  aoshu: { id: "aoshu", name: "奥术冲击", type: "magic", cost: 5, base: 2 },
  // 旧 id 是 huogiu（存档与敌人牌组都按它写），保持不变
  huogiu: { id: "huogiu", name: "火球", type: "magic", cost: 12, base: 5 },
  gedang: { id: "gedang", name: "格挡", type: "defense", cost: 4, base: 4 },
  tiebi: { id: "tiebi", name: "铁壁", type: "defense", cost: 8, base: 7 },
  zhiyu: { id: "zhiyu", name: "治愈", type: "magic", cost: 8, base: 4, heal: true },
  huiqi: { id: "huiqi", name: "回气", type: "defense", cost: 4, base: 2, actionRefund: 4 },

  // ── 破盾爆发 5 ────────────────────────────────────────────
  lianji: { id: "lianji", name: "连击", type: "physical", cost: 12, base: 3, hits: 2 },
  pojia: { id: "pojia", name: "破甲", type: "physical", cost: 8, base: 4, armorPen: 2 },
  suigu: { id: "suigu", name: "碎骨", type: "physical", cost: 6, base: 5, armorPen: 3 },
  leiji: { id: "leiji", name: "雷击", type: "magic", cost: 7, base: 4, ignoreShield: true },
  zhudun: {
    id: "zhudun",
    name: "铸盾术",
    type: "magic",
    cost: 5,
    base: 8,
    giveEnemyShield: 5,
    exclusive: 6,
  },

  // ── 连段快攻 5 ────────────────────────────────────────────
  jici: { id: "jici", name: "疾刺", type: "physical", cost: 3, base: 2 },
  zhanji: { id: "zhanji", name: "斩击", type: "physical", cost: 6, base: 4, drawBonus: 1 },
  huixuanzhan: {
    id: "huixuanzhan",
    name: "回旋斩",
    type: "physical",
    cost: 6,
    base: 5,
    actionRefund: 2,
  },
  zhuiji: {
    id: "zhuiji",
    name: "追击",
    type: "physical",
    cost: 6,
    base: 4,
    comboDiscount: 3,
  },
  huixuanren: {
    id: "huixuanren",
    name: "回旋刃",
    type: "physical",
    cost: 2,
    base: 2,
    returnToHand: true,
    costGrowth: 2,
  },

  // ── 护盾反击 5 ────────────────────────────────────────────
  bilei: { id: "bilei", name: "壁垒", type: "defense", cost: 6, base: 5, drawBonus: 1 },
  fanji: { id: "fanji", name: "反击", type: "defense", cost: 5, base: 3, thorns: 3 },
  dunji: { id: "dunji", name: "盾击", type: "defense", cost: 8, shieldToDamage: 0.5 },
  jianbi: { id: "jianbi", name: "坚壁", type: "defense", cost: 10, base: 12 },
  sishou: {
    id: "sishou",
    name: "死守",
    type: "defense",
    cost: 0, // 动态费用：实际消耗当前全部行动力
    spendAllAp: true,
    shieldFromAp: 1.5,
  },

  // ── 感电削弱 5 ────────────────────────────────────────────
  gandian: { id: "gandian", name: "感电", type: "magic", cost: 9, base: 2, shock: 2 },
  bingzhui: {
    id: "bingzhui",
    name: "冰锥",
    type: "magic",
    cost: 8,
    base: 3,
    actionDrain: 4,
  },
  shuanghuan: {
    id: "shuanghuan",
    name: "霜环",
    type: "magic",
    cost: 10,
    base: 4,
    actionDrain: 6,
  },
  fangdian: { id: "fangdian", name: "放电", type: "magic", cost: 12, detonate: 2 },
  leikai: {
    id: "leikai",
    name: "雷铠",
    type: "defense",
    cost: 5,
    base: 5,
    shockOnHit: 1,
  },

  // ── 工具 9 ────────────────────────────────────────────────
  zhuanzhu: {
    id: "zhuanzhu",
    name: "专注",
    type: "utility",
    cost: 5,
    drawBonus: 2,
  },
  xuli: { id: "xuli", name: "蓄力", type: "utility", cost: 3, nextAttackMul: 1.5 },
  yaoping: { id: "yaoping", name: "药瓶", type: "utility", cost: 3, healFlat: 8 },
  dongcha: { id: "dongcha", name: "洞察", type: "utility", cost: 4, drawBonus: 3 },
  jifeng: { id: "jifeng", name: "疾风", type: "utility", cost: 5, actionRefund: 4 },
  modao: { id: "modao", name: "磨刀", type: "utility", cost: 4, atkBonus: 1 },
  hushenfu: { id: "hushenfu", name: "护身符", type: "defense", cost: 4, base: 6 },
  jueyi: {
    id: "jueyi",
    name: "决意",
    type: "utility",
    cost: 5,
    lowHpShield: 8,
    lowHpAp: 4,
  },
  guozai: {
    id: "guozai",
    name: "过载",
    type: "utility",
    cost: 2,
    apGain: 6,
    selfDamage: 4,
  },

  // ── 旧卡（保留 id，旧存档里可能还在用；不入商店/通用奖励池）─────
  kuangnu: {
    id: "kuangnu",
    name: "狂怒",
    type: "utility",
    cost: 4,
    fightingSpirit: 2,
    exclusive: 6,
  },
};

/**
 * 卡面费用标签：死守这类「消耗当前全部行动力」的卡显示「全部」，
 * 其余按数值显示（不再出现 ⚡0 这种误读）。
 * 纯展示逻辑，放逻辑层以便单测（UI 只负责套 ⚡ 前缀）。
 */
export function soloCardCostLabel(card: SoloCard): string {
  return card.spendAllAp ? "全部" : String(card.cost);
}

/** 往描述里追加一个可选数值段（undefined 跳过，避免拼出 undefined / NaN） */
function pushNumber(
  parts: string[],
  value: number | undefined,
  format: (n: number) => string,
): void {
  if (value !== undefined) parts.push(format(value));
}

/**
 * 卡面效果描述（手牌 / 商店 / 奖励 / 详情弹层共用）。
 * 按固定顺序拼接全部已实现效果字段，用「，」分隔；无任何效果字段时兜底「特殊效果」。
 * 纯逻辑：不读 state、不引用 Vue，卡池任意字段组合都不会拼出 undefined / NaN。
 */
export function describeSoloCard(card: SoloCard): string {
  const parts: string[] = [];
  const base = card.base;

  // 1. 基础数值（按卡牌类型走对应属性修正；治愈卡由下面的 heal 段统一描述，避免重复）
  if (base !== undefined) {
    if (card.type === "physical") parts.push(`${base}+力量 伤害`);
    else if (card.type === "magic" && !card.heal) parts.push(`${base}+法力`);
    else if (card.type === "defense") parts.push(`获得 ${base}+防御 护盾`);
  }

  // 2. 连击段数
  if (card.hits !== undefined && card.hits > 1) parts.push(`${card.hits} 段`);

  // 3. 治疗
  if (card.heal) parts.push(`回复 ${base ?? 0}+法力 HP`);
  pushNumber(parts, card.healFlat, (n) => `回复 ${n} HP`);

  // 4. 破盾 / 无视护盾 / 先给敌方护盾
  pushNumber(parts, card.armorPen, (n) => `穿透 ${n} 护盾`);
  if (card.ignoreShield) parts.push("无视护盾");
  pushNumber(parts, card.giveEnemyShield, (n) => `先给敌方 ${n} 护盾`);

  // 5. 感电体系
  pushNumber(parts, card.shock, (n) => `感电 +${n} 层`);
  pushNumber(parts, card.detonate, (n) => `结算感电 ×${n} 并清空`);
  pushNumber(parts, card.shockOnHit, (n) => `受击时感电 +${n}`);

  // 6. 护盾 / 行动力转换
  pushNumber(
    parts,
    card.shieldToDamage,
    (ratio) => `造成当前护盾 ${Math.round(ratio * 100)}% 的伤害`,
  );
  if (card.spendAllAp) parts.push("消耗全部行动力");
  pushNumber(parts, card.shieldFromAp, (ratio) => `每点行动力换 ${ratio} 护盾`);

  // 7. 本回合增益 / 反弹
  pushNumber(parts, card.thorns, (n) => `本回合受击反弹 ${n}`);
  pushNumber(parts, card.nextAttackMul, (n) => `下张攻击卡 ×${n}`);
  pushNumber(parts, card.atkBonus, (n) => `本回合攻击卡 +${n}`);

  // 8. 行动力 / 抽牌 / 敌方减益
  pushNumber(parts, card.apGain, (n) => `行动力 +${n}`);
  pushNumber(parts, card.actionRefund, (n) => `返还 ${n} 行动力`);
  pushNumber(parts, card.drawBonus, (n) => `抽 ${n} 张`);
  pushNumber(parts, card.actionDrain, (n) => `敌方下回合行动力 -${n}`);

  // 9. 出牌规则 / 回手
  pushNumber(parts, card.comboDiscount, (n) => `已出过攻击卡则费用 -${n}`);
  if (card.returnToHand) parts.push("回到手牌");
  pushNumber(parts, card.costGrowth, (n) => `每次回手费用 +${n}`);

  // 10. 自伤 / 半血以下 / 斗志
  pushNumber(parts, card.selfDamage, (n) => `自伤 ${n}`);
  pushNumber(parts, card.lowHpShield, (n) => `半血以下：${n} 护盾`);
  pushNumber(parts, card.lowHpAp, (n) => `半血以下：行动力 +${n}`);
  pushNumber(parts, card.fightingSpirit, (n) => `斗志 +${n}`);

  return parts.length > 0 ? parts.join("，") : "特殊效果";
}

/** 卡牌稀有度（商店/奖励定价用）；not-in-pool 的卡（狂怒）也在这里登记 */
export const CARD_RARITY: Record<string, SoloRarity> = {
  // 通用基础 8
  mengji: "common",
  zhongji: "common",
  aoshu: "common",
  huogiu: "rare",
  gedang: "common",
  tiebi: "rare",
  zhiyu: "common",
  huiqi: "common",
  // 破盾爆发 5
  lianji: "rare",
  pojia: "rare",
  suigu: "common",
  leiji: "legend",
  zhudun: "common",
  // 连段快攻 5
  jici: "common",
  zhanji: "common",
  huixuanzhan: "rare",
  zhuiji: "legend",
  huixuanren: "rare",
  // 护盾反击 5
  bilei: "common",
  fanji: "rare",
  dunji: "legend",
  jianbi: "legend",
  sishou: "rare",
  // 感电削弱 5
  gandian: "common",
  bingzhui: "rare",
  shuanghuan: "rare",
  fangdian: "legend",
  leikai: "rare",
  // 工具 9
  zhuanzhu: "common",
  xuli: "common",
  yaoping: "common",
  dongcha: "rare",
  jifeng: "common",
  modao: "common",
  hushenfu: "common",
  jueyi: "rare",
  guozai: "rare",
  // 旧卡
  kuangnu: "common",
};
