// 单机战斗状态条 — 把战斗中的增益 / 减益派生成可点击的标签，并提供角色机制说明。
// 纯逻辑层，零依赖：只读 SoloState，不引用 Vue / PIXI / 浏览器 API；UI 只负责渲染。
// `tone` 表示「对持有者」：敌方斗志 = buff，敌方感电 = debuff，玩家荆棘 = buff。

import { MAWEIKA } from "./soloCharacters/maweika.js";
import { WEISINA } from "./soloCharacters/weisina.js";
import { ZHONGLI } from "./soloCharacters/zhongli.js";
import { RAIDEN } from "./soloCharacters/raiden.js";
import { NAHIDA } from "./soloCharacters/nahida.js";
import type { SoloCombatState, SoloState } from "./types.js";

/** 标签色调（对持有者而言：增益 / 减益 / 中性） */
export type SoloStatusTone = "buff" | "debuff" | "neutral";

/** 状态条上的一枚标签 */
export interface SoloStatusChip {
  /** 稳定 key（渲染与选中用） */
  id: string;
  /** emoji */
  icon: string;
  /** 展示文案，如「感电 2」 */
  label: string;
  /** 点击后展示的完整说明 */
  detail: string;
  /** 对持有者的增益 / 减益 */
  tone: SoloStatusTone;
}

/** 双方状态条 */
export interface SoloStatusView {
  player: SoloStatusChip[];
  enemy: SoloStatusChip[];
}

/** 角色机制说明（点击机制状态条后展示） */
export interface SoloMechanicDetail {
  label: string;
  detail: string;
}

/** 敌方标签（按状态存在与否输出；顺序固定） */
function buildEnemyChips(c: SoloCombatState): SoloStatusChip[] {
  const chips: SoloStatusChip[] = [];
  const buff = c.enemyBuff;

  if (c.enemyShield > 0) {
    chips.push({
      id: "enemy-shield",
      icon: "🛡",
      label: `🛡 护盾 ${c.enemyShield}`,
      detail: "先扣护盾再扣 HP，护盾没被打空之前不会掉血。",
      tone: "buff",
    });
  }

  if (c.enemyShock > 0) {
    chips.push({
      id: "enemy-shock",
      icon: "⚡",
      label: `⚡ 感电 ${c.enemyShock}`,
      detail: `敌方回合结束时受到 ${c.enemyShock} 点伤害（无视护盾），随后层数 −1。放电会一次结算全部层数。`,
      tone: "debuff",
    });
  }

  if (buff?.kind === "spirit") {
    chips.push({
      id: "enemy-spirit",
      icon: "🔥",
      label: `🔥 斗志 ${c.enemySpirit}`,
      detail: "破玩家护盾时累积，每 5 层使敌方行动力 +1。",
      tone: "buff",
    });
  }

  if (c.enemyNextActionDrain > 0) {
    chips.push({
      id: "enemy-drain",
      icon: "🌀",
      label: `🌀 迟滞 ${c.enemyNextActionDrain}`,
      detail: `敌方下回合行动力 −${c.enemyNextActionDrain}；可为负，抽牌后仍为负则归 0。`,
      tone: "debuff",
    });
  }

  if (c.enemyNextShieldPen > 0) {
    chips.push({
      id: "enemy-shield-pen",
      icon: "💔",
      label: `💔 破盾 ${c.enemyNextShieldPen}`,
      detail: `敌方下次获得护盾时数值 −${c.enemyNextShieldPen}。`,
      tone: "debuff",
    });
  }

  if (buff?.kind === "thorns") {
    chips.push({
      id: "enemy-thorns",
      icon: "🌵",
      label: `🌵 荆棘 ${buff.value}`,
      detail: `每次被攻击（含多段）反弹 ${buff.value} 点伤害，直接扣 HP。`,
      tone: "buff",
    });
  }

  if (buff?.kind === "shieldUp") {
    chips.push({
      id: "enemy-shieldup",
      icon: "🏰",
      label: `🏰 开局护盾 ${buff.value}`,
      detail: `战斗开始时获得 ${buff.value} 点护盾。`,
      tone: "buff",
    });
  }

  if (buff?.kind === "enrage") {
    // 与 soloCombat 的 enemyEnrageBonus 同口径：HP 严格低于一半才算激活
    const active = c.enemyHp * 2 < c.enemyMaxHp;
    chips.push({
      id: "enemy-enrage",
      icon: "😡",
      label: `😡 狂暴 ${buff.value}${active ? "（已激活）" : ""}`,
      detail: `敌方 HP 低于一半后，每段伤害 +${buff.value}。`,
      tone: "buff",
    });
  }

  return chips;
}

/** 玩家标签（按状态存在与否输出；顺序固定） */
function buildPlayerChips(c: SoloCombatState): SoloStatusChip[] {
  const chips: SoloStatusChip[] = [];

  if (c.playerShield > 0) {
    chips.push({
      id: "player-shield",
      icon: "🛡",
      label: `🛡 护盾 ${c.playerShield}`,
      detail: "先扣护盾再扣 HP。",
      tone: "buff",
    });
  }

  if (c.playerThorns > 0) {
    chips.push({
      id: "player-thorns",
      icon: "🌵",
      label: `🌵 荆棘 ${c.playerThorns}`,
      detail: `本回合受击时反弹 ${c.playerThorns} 点伤害。`,
      tone: "buff",
    });
  }

  if (c.nextAttackMul > 1) {
    chips.push({
      id: "player-charge",
      icon: "💥",
      label: `💥 蓄力 ×${c.nextAttackMul}`,
      detail: `本回合下一张攻击卡伤害 ×${c.nextAttackMul}，用掉即失效。`,
      tone: "buff",
    });
  }

  if (c.atkBonus > 0) {
    chips.push({
      id: "player-atk",
      icon: "🗡",
      label: `🗡 磨刀 +${c.atkBonus}`,
      detail: `本回合攻击卡 +${c.atkBonus} 伤害，可叠加。`,
      tone: "buff",
    });
  }

  if (c.shockOnHit > 0) {
    chips.push({
      id: "player-shock-on-hit",
      icon: "⚡",
      label: `⚡ 雷铠 ${c.shockOnHit}`,
      detail: `本回合每次受击，给敌方 +${c.shockOnHit} 层感电。`,
      tone: "buff",
    });
  }

  if (c.nextTurnApBonus > 0) {
    chips.push({
      id: "player-next-ap",
      icon: "⏭",
      label: `⏭ 下回合 +${c.nextTurnApBonus} 行动力`,
      detail: "纳西妲奇偶累积，下回合选完扑克后生效。",
      tone: "buff",
    });
  }

  return chips;
}

/**
 * 由单机状态派生双方状态条。
 * 战斗中无任何状态时返回空数组；`state.combat` 为 null 时返回空视图。
 */
export function buildSoloStatusView(state: SoloState): SoloStatusView {
  const c = state.combat;
  if (!c) return { player: [], enemy: [] };
  return {
    player: buildPlayerChips(c),
    enemy: buildEnemyChips(c),
  };
}

/** 各角色机制说明（点击「🧩 机制」行展示；文案与角色钩子语义一致） */
const MECHANIC_DETAILS: Record<number, SoloMechanicDetail> = {
  [MAWEIKA.id]: {
    label: "斗志",
    detail:
      "对敌方护盾造成伤害时积累等量斗志；每 5 层使本回合行动力 +1（向下取整）。",
  },
  [WEISINA.id]: {
    label: "连击",
    detail:
      "同回合连续打出攻击卡：第 3 张 ×1.5、第 4 张 ×2、第 5 张及以后 ×3；打出非攻击卡会清零。",
  },
  [ZHONGLI.id]: {
    label: "护盾结转",
    detail:
      "每次获得护盾按 1.5 倍结算，不足 1 点的余数会结转，下次获得护盾时补上（例：连续两次 1 点护盾实际得到 1 + 2 = 3 点）。",
  },
  [RAIDEN.id]: {
    label: "麻痹",
    detail:
      "每次感电伤害结算时，敌方下回合行动力 −2（可减为负，抽牌后仍为负则归 0）。",
  },
  [NAHIDA.id]: {
    label: "奇偶",
    detail:
      "单回合内按出牌顺序，连续「奇数费 → 偶数费」算一组；每打出一组，下回合行动力 +6（无上限）。",
  },
};

/**
 * 角色机制说明；没有战斗或角色无机制时返回 null（UI 不渲染详情栏）。
 */
export function buildSoloMechanicDetail(state: SoloState): SoloMechanicDetail | null {
  if (!state.combat) return null;
  return MECHANIC_DETAILS[state.player.charId] ?? null;
}
