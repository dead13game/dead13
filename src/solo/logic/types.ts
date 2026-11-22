// 单机模式共享类型 — logic 层（solo / soloCombat / soloEvents / soloConstants）共用的形状。
// 纯类型文件：编译后全部擦除，不产生任何运行时依赖（import 路径仍保留 .js 后缀）。

import type { Card, SoundEvent } from "../../game/types.js";
import type { LogContext, LogEntry } from "../../game/gameLogger.js";

// ── 属性 / 聚合结构 ─────────────────────────────────────────
/** 三维属性（力量 / 法力 / 防御） */
export interface SoloAttrs {
  str: number;
  mag: number;
  def: number;
}

export type SoloAttrKey = keyof SoloAttrs;

/** 手牌 / 牌库 / 坟场 / 升级次数的聚合结构：`{cardId: count}` */
export type CardAgg = Record<string, number>;

// ── 技能卡 ────────────────────────────────────────────────
export type SoloCardType = "physical" | "magic" | "defense" | "utility";

/** 一张技能卡定义（SOLO_CARDS 的值；getCardStats 返回含升级加成的副本） */
export interface SoloCard {
  id: string;
  name: string;
  type: SoloCardType;
  cost: number;
  /**
   * 基础数值（+对应属性修正）。
   * 功能卡（utility）与「纯效果卡」（死守 / 盾击 / 放电）没有数值，故为可选；
   * 其余攻击/防御卡一定存在。
   */
  base?: number;
  /** 连击：每次打出的结算段数 */
  hits?: number;
  /** 破甲：穿透的护盾点数 */
  armorPen?: number;
  /** 冰锥：敌方下回合行动力 -N */
  actionDrain?: number;
  /** 治愈：命中后治疗自己 */
  heal?: boolean;
  /** 回气：打出后返还行动力 */
  actionRefund?: number;
  /** 狂怒：叠加斗志（由角色钩子 onCardPlayed 消费，战斗流程不直接读） */
  fightingSpirit?: number;
  /** 专注 / 斩击 / 壁垒：立即补抽 N 张 */
  drawBonus?: number;
  /**
   * 角色专属卡：非空表示只投给该角色 id 的奖励池，不进商店与通用奖励池。
   * （铸盾术 zhudun / 旧卡狂怒 kuangnu = 玛薇卡 6）
   */
  exclusive?: number;

  // ── 结算扩展（13 → 37 张卡池新增；语义见 soloCombat 结算注释）─────────
  /** 雷击：伤害无视敌方护盾（不破盾、不触发 onShieldBroken） */
  ignoreShield?: boolean;
  /** 铸盾术：结算伤害前先给敌方加 N 点护盾（随后伤害照常吃盾） */
  giveEnemyShield?: number;
  /** 追击：本回合已出过攻击卡（physical/magic，不含本次）则费用 -N，最低 0 */
  comboDiscount?: number;
  /** 回旋刃：打出后不进坟场，回到手牌 */
  returnToHand?: boolean;
  /** 回旋刃：每次回手，本回合内该卡费用 +N（回合结束重置） */
  costGrowth?: number;
  /** 反击：本回合玩家每次受击，反弹 N 点伤害给敌方（不吃盾，多张叠加） */
  thorns?: number;
  /** 盾击：造成 floor(当前玩家护盾 × ratio) 伤害，不消耗护盾、不吃敌方护盾 */
  shieldToDamage?: number;
  /** 死守：动态费用 = 当前全部行动力（至少 1 才能打出） */
  spendAllAp?: boolean;
  /** 死守：获得 floor(消耗行动力 × ratio) + 防御 护盾 */
  shieldFromAp?: number;
  /** 感电：敌方感电层数 +N */
  shock?: number;
  /** 放电：立即造成 层数×N 伤害（不吃盾）并清空感电层数 */
  detonate?: number;
  /** 雷铠：本回合玩家每次受击，敌方感电 +N */
  shockOnHit?: number;
  /** 蓄力：本回合下一张攻击卡最终数值 ×N（用掉即失效） */
  nextAttackMul?: number;
  /**
   * 角色钩子（modifyCardEffect）写入的瞬时伤害倍率：playCard 先按
   * `floor((基础 + 属性 + 加伤) × dmgMul)` 取整，再乘 nextAttackMul（薇斯纳连击）。
   * 只存在于本次结算用的卡副本里，不写进卡池数据、不参与存档。
   */
  dmgMul?: number;
  /** 药瓶：固定回血 N（不吃属性修正） */
  healFlat?: number;
  /** 磨刀：本回合攻击卡 +N 伤害（可叠加，回合结束清零） */
  atkBonus?: number;
  /** 过载：立即 +N 行动力 */
  apGain?: number;
  /** 过载：打出后自伤 N（不致死，最低留 1 HP） */
  selfDamage?: number;
  /** 决意：HP < 50% 时获得 N 护盾 */
  lowHpShield?: number;
  /** 决意：HP < 50% 时 +N 行动力 */
  lowHpAp?: number;
}

/**
 * 技能牌作为「牌堆元素」时的边界类型（仅类型层）。
 * 运行时元素是 `{ ...SOLO_CARDS[id], id }`，没有扑克牌的 value / faceUp；
 * 而 game/core 的 shuffleDeck / drawCards 以 Card[] 为契约。
 * 单机牌堆只用到 id 与数组语义（洗牌 / 抽牌 / 移出 / 洗回），故在构造处做一次结构性断言。
 */
export type SoloPileCard = SoloCard & Card;

/** 稀有度（战斗奖励 / 商店定价）；mix = 普通+稀有混合池 */
export type SoloRarity = "common" | "mix" | "rare" | "legend";

// ── 玩家 / 地图 ────────────────────────────────────────────
export interface SoloPlayer {
  charId: number;
  hp: number;
  maxHp: number;
  level: number;
  exp: number;
  attrs: SoloAttrs;
  /** 待分配属性点 */
  pendingAttrPoints: number;
  deck: CardAgg;
  /** 卡牌升级次数 `{cardId: n}`，效果 base + 2n */
  upgraded: CardAgg;
  gold: number;
  /** 已删卡次数（删卡价格递增） */
  removedCount: number;
}

export type SoloNodeType = "battle" | "event" | "shop" | "camp";

/** 一个地图节点；battle 带 enemy，event 可带 eventId（仅旧档兼容，新节点表不带） */
export interface SoloMapNode {
  type: SoloNodeType;
  enemy?: string;
  eventId?: string;
}

// ── 章节 ──────────────────────────────────────────────────
/** 章节缩放：hpMul 乘敌方 HP，dmgBonus 加敌方每段伤害 */
export interface SoloChapterScale {
  hpMul: number;
  dmgBonus: number;
}

/** 一章定义（SOLO_CHAPTERS 的元素） */
export interface SoloChapterDef {
  /** 章节号（1 起） */
  id: number;
  title: string;
  /** 章节氛围文案（本批不填内容，缺省空串） */
  flavor?: string;
  nodes: SoloMapNode[];
  scale: SoloChapterScale;
}

// ── 敌人 / 奖励 ────────────────────────────────────────────
/** 敌人强度档次（战斗奖励按它查 BATTLE_REWARD） */
export type SoloEnemyKind = "normal" | "elite" | "boss";

/**
 * 敌人专属 BUFF（按 kind 判别；结算见 soloCombat.ts）：
 * - spirit：破玩家护盾攒敌方斗志，每 5 层行动力 +1；
 * - thorns：每次被攻击伤害（每段）反弹 value 点给玩家（直接扣 HP，不吃玩家护盾 / 荆棘）；
 * - shieldUp：战斗开始获得 value 点护盾；
 * - enrage：敌方 HP 低于 50% 后，每段伤害 +value（与章节 dmgBonus 叠加）。
 */
export type SoloEnemyBuff =
  | { kind: "spirit" }
  | { kind: "thorns"; value: number }
  | { kind: "shieldUp"; value: number }
  | { kind: "enrage"; value: number };

export interface SoloEnemy {
  name: string;
  /** 强度档次：奖励表 / 后续 UI 都按它分类 */
  kind: SoloEnemyKind;
  /** HP 基数（普通 24 / 精英 36 / 首领 54）；章节缩放由 CHAPTER_SCALE 乘上去 */
  hp: number;
  deck: CardAgg;
  /** 专属 BUFF；null = 无 BUFF */
  buff: SoloEnemyBuff | null;
}

/** BATTLE_REWARD 的一项配置 */
export interface SoloBattleRewardConfig {
  /** 金币随机区间 [min, max] */
  gold: [number, number];
  exp: number;
  rarity: SoloRarity;
  attrPoint?: number;
}

/** 战斗胜利发放的奖励（awardBattleReward 返回值 / combat.lastReward） */
export interface SoloBattleReward {
  gold: number;
  exp: number;
  rarity: SoloRarity;
  attrPoint: number;
  /** 已领取的卡牌（领奖后写入，供 UI 显示） */
  claimedCard?: string;
}

// ── 战斗 ──────────────────────────────────────────────────
export type SoloPhase =
  | "pick-poker"
  | "draw-skill"
  | "play"
  | "enemy-announce"
  | "enemy-resolve"
  | "won"
  | "lost";

export type SoloSide = "player" | "enemy";

/** 最近打出队列的元素（最多 6 种） */
export interface SoloPlayedCard {
  cardId: string;
  count: number;
  side: SoloSide;
  round: number;
}

/** 敌方已宣布、等待慢放后结算的牌 */
export interface SoloPendingEnemyPlay {
  cardId: string;
  count: number;
  cost: number;
}

/** 单机战斗状态（字段与 startCombat 里的对象字面量一一对应） */
export interface SoloCombatState {
  enemyKey: string;
  enemyName: string;
  enemyHp: number;
  enemyMaxHp: number;
  enemyShield: number;
  /** 敌方专属 BUFF（kind 判别；spirit 时破玩家盾攒敌方斗志） */
  enemyBuff: SoloEnemyBuff | null;
  enemySpirit: number;
  /** 冰锥 debuff：敌方下回合行动力 -N */
  enemyNextActionDrain: number;
  /** 破甲 debuff：下回合敌方护盾获取 -N */
  enemyNextShieldPen: number;
  /** 敌方感电层数（敌方回合结束时结算：扣等量 HP 后 -1） */
  enemyShock: number;

  playerPile: Card[];
  playerHand: CardAgg;
  playerGrave: CardAgg;
  enemyPile: Card[];
  enemyHand: CardAgg;
  enemyGrave: CardAgg;

  /** 扑克牌堆（抽 3 选 2） */
  pokerDeck: Card[];
  /** 本回合抽到的 3 张扑克，选牌后清空 */
  pendingPoker: Card[] | null;

  actionPoints: number;
  drawCount: number;
  playsThisTurn: number;
  playedQueue: SoloPlayedCard[];

  playerShield: number;
  /** 本回合荆棘反弹值（玩家受击时反弹给敌方，多张叠加；新回合开始清零） */
  playerThorns: number;
  /** 蓄力倍率（0 = 未蓄力，1.5 = 下一张攻击卡 ×1.5；用掉清零） */
  nextAttackMul: number;
  /** 本回合攻击卡加伤（磨刀叠加，新回合开始清零） */
  atkBonus: number;
  /** 本回合受击给敌叠感电层数（雷铠，新回合开始清零） */
  shockOnHit: number;
  /** 下回合行动力加成（纳西妲等角色累积，选完扑克后消费清零） */
  nextTurnApBonus: number;
  /** 本回合回旋刃等卡的费用递增 `{cardId: +N}`（新回合开始清空） */
  costGrowth: Record<string, number>;
  /**
   * 角色专属战斗状态（由角色插件 schema 声明，战斗开始时按 schema 重置）。
   * 玛薇卡：charState.spirit = 斗志（破盾累积，每 5 层行动力 +1）。
   */
  charState: Record<string, number>;

  round: number;
  phase: SoloPhase;
  log: string[];

  // ── 敌方回合（startEnemyTurn 写入；startCombat 预置 0 以免读到 undefined）──
  enemyActionPoints: number;
  enemyDrawCount: number;
  enemySpent: number;
  enemyPendingPlay: SoloPendingEnemyPlay | null;

  /** 战斗胜利奖励（endCombat 写入，claimCardReward 读取） */
  lastReward?: SoloBattleReward | null;
}

// ── 事件 ──────────────────────────────────────────────────
/** 事件选项结算后的效果（也可直接作为 fixed 选项） */
export interface SoloEventEffect {
  /** 金币增减（±） */
  gold?: number;
  /** HP 增减（±） */
  hp?: number;
  /** 随机删 N 张卡 */
  removeRandom?: number;
  /** 随机加 N 张稀有卡 */
  addRareCard?: number;
  /** 加指定卡 */
  addCard?: string;
  /** 待分配属性点 +N */
  attrPoint?: number;
  /** 按稀有度随机发卡（排除 exclusive 的非本角色卡） */
  addRandomCard?: { count: number; rarity: SoloRarity };
  /** 按卡类型随机发卡（排除 exclusive 的非本角色卡） */
  addCardByType?: { count: number; type: SoloCardType };
  /** 回满 HP */
  healFull?: boolean;
  note?: string;

  // ── 结算时写入的结果字段（供 UI / 日志展示）──
  removedCard?: string | null;
  gainedCard?: string;
  dead?: boolean;
}

/** 直接生效的选项 */
export interface SoloEventFixedOption extends SoloEventEffect {
  text: string;
  type: "fixed";
}

/** 扑克检定选项 */
export interface SoloEventCheckOption extends SoloEventEffect {
  text: string;
  type: "check";
  attr: SoloAttrKey;
  dc: number;
  success: SoloEventEffect;
  fail: SoloEventEffect;
}

export type SoloEventOption = SoloEventFixedOption | SoloEventCheckOption;

export interface SoloEventDef {
  id: string;
  /** 所属章节（事件池按章划分：1-3） */
  chapter: 1 | 2 | 3;
  title: string;
  desc: string;
  options: SoloEventOption[];
}

/** 扑克检定结果 */
export interface SoloCheckResult {
  success: boolean;
  total: number;
  card: Card;
  rerolled: boolean;
}

// ── 返回值形状（UI / 测试按字段读取，失败时字段缺省）──────────
export interface SoloActionResult {
  ok: boolean;
  reason?: string;
}

export interface SoloPickPokerResult extends SoloActionResult {
  actionPoints?: number;
  drawCount?: number;
}

export interface SoloEnemyAnnounce {
  playing: boolean;
  /** playing=true 时才有 */
  cardId?: string;
  count?: number;
}

export interface SoloShopResult extends SoloActionResult {
  price?: number;
}

export interface SoloEventResult {
  ok: boolean;
  option?: SoloEventOption;
  check?: SoloCheckResult | null;
  outcome?: SoloEventEffect;
}

/** 单机存档快照（JSON 序列化后的纯数据） */
export type SoloSnapshot = Record<string, unknown>;

/** 开发日志器（createGameLogger 的返回值里单机用到的部分） */
export interface SoloLogger {
  entries: LogEntry[];
  debug(typeOrCat: string, msg: string, data?: Record<string, unknown>): void;
  info(typeOrCat: string, msg: string, data?: Record<string, unknown>): void;
  warn(typeOrCat: string, msg: string, data?: Record<string, unknown>): void;
  error(typeOrCat: string, msg: string, data?: Record<string, unknown>): void;
}

/** 单机子模式：pure=纯爬塔（本批唯一实现） / story=剧情模式（后续批次） */
export type SoloSubMode = "pure" | "story";

/** 单机模式完整状态 */
export interface SoloState extends LogContext {
  subMode: SoloSubMode;
  chapter: number;
  chapterTitle: string;
  chapterFlavor: string;
  nodeIndex: number;
  mapNodes: SoloMapNode[];
  player: SoloPlayer;
  combat: SoloCombatState | null;
  pendingEvent: SoloEventDef | null;
  /** 本局已抽过的事件 id（按章分池，同章内不重复；读档缺失时补 []） */
  usedEvents: string[];
  gameOver: boolean;
  victory: boolean;
  log: string[];
  /** 音效事件队列（useSoundSync 桥接层消费） */
  soundQueue: SoundEvent[];
  /** 结构化日志（[game] 控制台 + DevLogPanel） */
  devLog: SoloLogger;
}
