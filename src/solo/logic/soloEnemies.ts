// 单机敌人数据（12.3）/ 战斗奖励表（12.5）/ 章节缩放常量
// 纯逻辑层，零依赖（设计文档 docs/solo-roguelike-design.md v0.8）

import type {
  SoloBattleRewardConfig,
  SoloChapterScale,
  SoloEnemy,
} from "./types.js";

// ---- 敌人数据（12.3）----
// 12 个具名敌人：键 = 敌人 key（章节节点表引用），kind = 奖励档次。
// hp 只写基数（普通 24 / 精英 36 / 首领 54），章节缩放由 CHAPTER_SCALE 乘上去。
// deck: 预设技能卡牌组 {cardId: count}；buff: 专属 BUFF（见 types.ts#SoloEnemyBuff）。
// 牌组只放有 base 的卡：敌方 AI 不出「放电 / 死守」这类依赖玩家侧状态的纯效果卡。
export const SOLO_ENEMIES: Record<string, SoloEnemy> = {
  // ── 第 1 章 ──────────────────────────────────────────────
  jie_toushou: {
    name: "街头打手",
    kind: "normal",
    hp: 24,
    deck: { mengji: 4, zhongji: 1 },
    buff: null,
  },
  du_fang: {
    name: "赌坊打手",
    kind: "normal",
    hp: 24,
    deck: { mengji: 3, aoshu: 2, gedang: 1 },
    buff: null,
  },
  bangpai: {
    name: "帮派头目",
    kind: "elite",
    hp: 36,
    deck: { zhongji: 2, suigu: 2, bilei: 2 },
    buff: { kind: "thorns", value: 2 },
  },
  huijin: {
    name: "灰烬拳王",
    kind: "boss",
    hp: 54,
    deck: { lianji: 2, zhongji: 2, bilei: 2 },
    buff: { kind: "spirit" },
  },

  // ── 第 2 章 ──────────────────────────────────────────────
  mengmian: {
    name: "蒙面客",
    kind: "normal",
    hp: 24,
    deck: { zhanji: 2, jici: 3, gedang: 2 },
    buff: null,
  },
  fengdutu: {
    name: "疯赌徒",
    kind: "normal",
    hp: 24,
    deck: { aoshu: 3, jici: 2, gedang: 1 },
    buff: null,
  },
  shuangdao: {
    name: "双刀手",
    kind: "elite",
    hp: 36,
    deck: { huixuanzhan: 2, jici: 2, fanji: 2 },
    buff: { kind: "thorns", value: 3 },
  },
  tufu: {
    name: "暗巷屠夫",
    kind: "boss",
    hp: 54,
    deck: { zhongji: 2, huogiu: 2, jianbi: 2 },
    buff: { kind: "enrage", value: 2 },
  },

  // ── 第 3 章 ──────────────────────────────────────────────
  weibing: {
    name: "高塔卫兵",
    kind: "normal",
    hp: 24,
    deck: { tiebi: 2, bilei: 2, zhongji: 2 },
    buff: { kind: "shieldUp", value: 8 },
  },
  chuxing: {
    name: "处刑人",
    kind: "normal",
    hp: 24,
    deck: { pojia: 2, huogiu: 2, zhongji: 1 },
    buff: null,
  },
  wumian: {
    name: "无面者",
    kind: "elite",
    hp: 36,
    deck: { leiji: 2, huogiu: 1, gedang: 2 },
    buff: { kind: "spirit" },
  },
  zhuzai: {
    name: "十三街之主",
    kind: "boss",
    hp: 54,
    deck: { lianji: 2, huogiu: 2, jianbi: 1, bilei: 1 },
    buff: { kind: "enrage", value: 2 },
  },
};

// ---- 战斗奖励（12.5）----
// key 是 SoloEnemy.kind：normal / elite / boss
// rarity: common=普通卡池 / mix=普通+稀有 / legend=传说卡池
export const BATTLE_REWARD: Record<string, SoloBattleRewardConfig> = {
  normal: { gold: [8, 15], exp: 10, rarity: "common" },
  elite: { gold: [15, 25], exp: 20, rarity: "mix" },
  boss: { gold: [30, 45], exp: 40, rarity: "legend", attrPoint: 1 },
};

// ---- 章节缩放常量（第 N 章取 CHAPTER_SCALE[N - 1]；第 1 章为基准）----
// hpMul: 敌方 HP 乘数（startCombat 应用）；dmgBonus: 敌方每段伤害加成（敌方结算时应用）
export const CHAPTER_SCALE: SoloChapterScale[] = [
  { hpMul: 1, dmgBonus: 0 },
  { hpMul: 1.3, dmgBonus: 1 },
  { hpMul: 1.6, dmgBonus: 2 },
];
