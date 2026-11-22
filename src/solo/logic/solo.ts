// 单机模式状态机 — 章节地图 / 属性成长 / 卡组构筑 / 金币 / 存档
// 纯逻辑层，零依赖（设计文档 docs/solo-roguelike-design.md v0.8）

import {
  SOLO_CONST,
  SOLO_CHAPTERS,
  SOLO_CARDS,
  CARD_RARITY,
  SOLO_ENEMIES,
  EXP_CURVE,
  BATTLE_REWARD,
  SHOP_PRICE,
  calcMaxHp,
  cloneChapterNodes,
  getChapterDef,
  getSoloCharOrDefault,
  DEFAULT_CHAR_ID,
} from "./soloConstants.js";
import { createFullDeck, shuffleDeck, drawCards } from "../../game/core/cards.js";
import { createGameLogger, LOG_TYPE } from "../../game/gameLogger.js";
import type { Card } from "../../game/types.js";
import type {
  SoloAttrKey,
  SoloAttrs,
  SoloBattleReward,
  SoloCard,
  SoloMapNode,
  SoloPlayer,
  SoloRarity,
  SoloShopResult,
  SoloSnapshot,
  SoloState,
} from "./types.js";

// ---- 创建 ----

/** 创建单机模式状态（charId 未注册时回落到默认角色） */
export function createSoloState(charId: number = DEFAULT_CHAR_ID): SoloState {
  const charDef = getSoloCharOrDefault(charId);
  const attrs: SoloAttrs = { ...SOLO_CONST.INIT_ATTRS };
  const chapterDef = getChapterDef(1);
  const maxHp = calcMaxHp(attrs) + (charDef.maxHpMod ?? 0);
  const player: SoloPlayer = {
    charId: charDef.id,
    hp: maxHp,
    maxHp,
    level: 1,
    exp: 0,
    attrs,
    pendingAttrPoints: 0, // 待分配属性点
    deck: { ...charDef.startDeck }, // 角色插件的初始卡组聚合 {cardId: count}
    upgraded: {}, // 卡牌升级次数 {cardId: n}，效果 base + 2n
    gold: 0,
    removedCount: 0, // 已删卡次数（删卡价格递增）
  };
  const state: SoloState = {
    subMode: "pure",
    chapter: 1,
    chapterTitle: chapterDef.title,
    chapterFlavor: chapterDef.flavor ?? "",
    nodeIndex: 0,
    mapNodes: cloneChapterNodes(1),
    player,
    combat: null,
    pendingEvent: null,
    usedEvents: [], // 本局已抽过的事件 id（按章分池，同章内不重复）
    gameOver: false,
    victory: false,
    log: [],
    soundQueue: [], // 音效事件队列（useSoundSync 桥接层消费）
    // 结构化日志（[game] 控制台 + DevLogPanel），与多人模式同系统
    devLog: createGameLogger(() => state),
  };
  return state;
}

// ---- 节点 ----

/** 当前节点 */
export function getCurrentNode(state: SoloState): SoloMapNode | null {
  return state.mapNodes[state.nodeIndex] || null;
}

/** 是否通关（打完所有节点） */
export function isSoloFinished(state: SoloState): boolean {
  return state.nodeIndex >= state.mapNodes.length;
}

/**
 * 推进到下一节点（非战斗节点完成 / 战斗领奖后由控制器调用）。
 * 当前章最后一个节点之后：章 +1、回满 HP、nodeIndex=0、换章节节点表；
 * 第 3 章之后：victory（整局通关，无更多节点）。
 */
export function advanceNode(state: SoloState): void {
  state.nodeIndex += 1;
  if (state.nodeIndex < state.mapNodes.length) return;

  const nextChapter = state.chapter + 1;
  if (nextChapter > SOLO_CHAPTERS.length) {
    state.victory = true;
    state.gameOver = true;
    return;
  }

  const chapterDef = getChapterDef(nextChapter);
  state.chapter = nextChapter;
  state.chapterTitle = chapterDef.title;
  state.chapterFlavor = chapterDef.flavor ?? "";
  state.mapNodes = cloneChapterNodes(nextChapter);
  state.nodeIndex = 0;
  state.player.hp = state.player.maxHp; // 换章回满
}

// ---- 属性 / 经验 ----

/** 当前最大 HP（含角色插件的 maxHpMod，升级/分配属性点时不能丢修正） */
function maxHpOf(state: SoloState): number {
  const def = getSoloCharOrDefault(state.player.charId);
  return calcMaxHp(state.player.attrs) + (def.maxHpMod ?? 0);
}

/** 获得经验，自动升级（升级时累积待分配属性点） */
export function gainExp(state: SoloState, n: number): void {
  state.player.exp += n;
  while (
    state.player.level < EXP_CURVE.length + 1 &&
    state.player.exp >= EXP_CURVE[state.player.level - 1]
  ) {
    state.player.exp -= EXP_CURVE[state.player.level - 1];
    state.player.level += 1;
    state.player.pendingAttrPoints += SOLO_CONST.ATTR_POINTS_PER_LEVEL;
    // 升级回满血？设计层未定，采用升级回满（肉鸽惯例）
    state.player.maxHp = maxHpOf(state);
    state.player.hp = state.player.maxHp;
  }
}

/** 分配属性点（str/mag/def），更新 HP */
export function applyAttrPoints(
  state: SoloState,
  attr: SoloAttrKey,
  n: number,
): boolean {
  if (n > state.player.pendingAttrPoints) return false;
  if (!["str", "mag", "def"].includes(attr)) return false;
  state.player.attrs[attr] += n;
  state.player.pendingAttrPoints -= n;
  state.player.maxHp = maxHpOf(state);
  state.player.hp = Math.min(state.player.hp, state.player.maxHp);
  return true;
}

// ---- 卡组构筑 ----

/** 加卡到牌库（聚合） */
export function addCards(state: SoloState, cardId: string, count = 1): boolean {
  if (!SOLO_CARDS[cardId]) return false;
  state.player.deck[cardId] = (state.player.deck[cardId] || 0) + count;
  return true;
}

/** 从牌库删卡（随机删 1 张时由调用方先选 cardId） */
export function removeCard(state: SoloState, cardId: string): boolean {
  if (!state.player.deck[cardId]) return false;
  state.player.deck[cardId] -= 1;
  if (state.player.deck[cardId] <= 0) delete state.player.deck[cardId];
  state.player.removedCount += 1;
  return true;
}

/** 随机删 1 张卡（事件"绕路"用） */
export function removeRandomCard(state: SoloState): string | null {
  const ids = Object.keys(state.player.deck);
  if (ids.length === 0) return null;
  const cardId = ids[Math.floor(Math.random() * ids.length)];
  removeCard(state, cardId);
  return cardId;
}

/** 升级 1 张卡（base +2） */
export function upgradeCard(state: SoloState, cardId: string): boolean {
  if (!state.player.deck[cardId]) return false;
  state.player.upgraded[cardId] = (state.player.upgraded[cardId] || 0) + 1;
  return true;
}

/** 获取卡牌实际数值（含升级加成；无 base 的纯效果卡保持 undefined） */
export function getCardStats(state: SoloState, cardId: string): SoloCard | null {
  const card = SOLO_CARDS[cardId];
  if (!card) return null;
  const ups = state.player.upgraded[cardId] || 0;
  if (card.base === undefined) return { ...card };
  return { ...card, base: card.base + ups * 2 };
}

// ---- 金币 / 生命 ----

export function addGold(state: SoloState, n: number): void {
  state.player.gold = Math.max(0, state.player.gold + n);
}

export function spendGold(state: SoloState, n: number): boolean {
  if (state.player.gold < n) return false;
  state.player.gold -= n;
  return true;
}

export function healPlayer(state: SoloState, n: number): void {
  state.player.hp = Math.min(state.player.maxHp, state.player.hp + n);
}

// ---- 商店 ----

/** 商店可购买列表（排除角色专属卡 exclusive） */
export function shopCatalog(state: SoloState): string[] {
  return Object.keys(SOLO_CARDS).filter((id) => !SOLO_CARDS[id].exclusive);
}

/** 买卡 */
export function shopBuy(state: SoloState, cardId: string): SoloShopResult {
  const card = SOLO_CARDS[cardId];
  if (!card) return { ok: false, reason: "无此卡" };
  const price = CARD_RARITY_PRICE(cardId);
  if (!spendGold(state, price)) return { ok: false, reason: "金币不足" };
  addCards(state, cardId, 1);
  return { ok: true, price };
}

/** 删卡价格（逐张递增） */
export function shopRemovePrice(state: SoloState): number {
  return (
    SHOP_PRICE.removeBase +
    state.player.removedCount * SHOP_PRICE.removeIncrement
  );
}

/** 回血价格：每 5 HP 收 5 金 */
export function shopHealPrice(amount: number): number {
  return Math.ceil(amount / 5) * SHOP_PRICE.healPer5;
}

/** 升级卡价格 */
export function shopUpgradePrice(): number {
  return SHOP_PRICE.upgrade;
}

function CARD_RARITY_PRICE(cardId: string): number {
  // 稀有度价格：简化用 cost 区分（cost ≥ 8 视为稀有）
  const card = SOLO_CARDS[cardId];
  return card && card.cost >= 8 ? SHOP_PRICE.buyRare : SHOP_PRICE.buyCommon;
}

// ---- 战斗奖励 ----

/** 战斗胜利奖励（按 enemy.kind 查 BATTLE_REWARD；卡牌 3 选 1 由控制器弹候选） */
export function awardBattleReward(
  state: SoloState,
  enemyKey: string,
): SoloBattleReward | null {
  // 旧档可能还带着已删除的占位 key（normal/elite/boss）→ 按普通档兜底，绝不返回 null 让调用方炸掉
  const enemy = SOLO_ENEMIES[enemyKey];
  const reward = BATTLE_REWARD[enemy?.kind ?? "normal"];
  if (!reward) return null;
  const gold =
    reward.gold[0] + Math.floor(Math.random() * (reward.gold[1] - reward.gold[0] + 1));
  addGold(state, gold);
  gainExp(state, reward.exp);
  return { gold, exp: reward.exp, rarity: reward.rarity, attrPoint: reward.attrPoint || 0 };
}

/**
 * 按稀有度生成卡牌候选（3 选 1，不含角色专属卡）。
 * 旧口径按 cost 阈值分池（<8 普通 / ≥8 稀有 / mix 全池），保持调用方行为不变。
 */
export function rollCardCandidates(rarity: SoloRarity): string[] {
  const ids = Object.keys(SOLO_CARDS);
  const pool = ids.filter((id) => {
    const card = SOLO_CARDS[id];
    if (card.exclusive) return false; // 角色专属卡不进通用奖励池
    if (rarity === "rare" || rarity === "legend") return card.cost >= 8;
    if (rarity === "mix") return true;
    return card.cost < 8; // common
  });
  // 洗牌取 3（只借洗牌顺序，元素仅需 id）
  const shuffled = shuffleDeck(pool.map((id) => ({ id }) as Card));
  return shuffled.slice(0, 3).map((c) => c.id);
}

/**
 * 按稀有度表生成卡牌候选（3 选 1），并按角色过滤专属卡：
 * 先按 CARD_RARITY 筛（mix = 不过滤），再排除 `exclusive` 不为当前角色的卡。
 */
export function rollCardCandidatesFor(
  state: SoloState,
  rarity: SoloRarity,
): string[] {
  const charId = state.player.charId;
  const pool = Object.keys(SOLO_CARDS).filter((id) => {
    const card = SOLO_CARDS[id];
    if (rarity !== "mix" && CARD_RARITY[id] !== rarity) return false;
    // 专属卡：只投给对应角色（狂怒/铸盾术 → 玛薇卡）
    return !card.exclusive || card.exclusive === charId;
  });
  const shuffled = shuffleDeck(pool.map((id) => ({ id }) as Card));
  return shuffled.slice(0, 3).map((c) => c.id);
}

// ---- 存档 ----

/** 存档版本：v2 = subMode / chapter / combat.charState；无 v 字段视为 v1 旧档 */
const SOLO_SAVE_VERSION = 2;

export function serializeSolo(state: SoloState): SoloSnapshot {
  const data = JSON.parse(JSON.stringify(state)) as Record<string, unknown>;
  return { v: SOLO_SAVE_VERSION, ...data };
}

/**
 * 读档，兼容 v1（无 v 字段）旧档：
 * - 补 subMode="pure"、chapter=1；
 * - combat.fightingSpirit 迁到 combat.charState.spirit（其余字段照旧 Object.assign）；
 * - 节点表缺失时按章节重建，已有节点表（哪怕仍是旧 7 节点）沿用存档。
 */
/** 旧档占位敌人 key → 第 1 章具名敌人（v1 存档兼容） */
const LEGACY_ENEMY_KEYS: Record<string, string> = {
  normal: "jie_toushou",
  elite: "bangpai",
  boss: "huijin",
};

export function deserializeSolo(state: SoloState, data: unknown): boolean {
  if (!data) return false;
  const raw = JSON.parse(JSON.stringify(data)) as Record<string, unknown>;
  delete raw.v; // v 只是版本标记，不写进运行时状态

  // v1 旧档：斗志从 combat.fightingSpirit 迁到 combat.charState.spirit
  const rawCombat = raw.combat;
  if (rawCombat && typeof rawCombat === "object") {
    const combat = rawCombat as Record<string, unknown>;
    const legacySpirit =
      typeof combat.fightingSpirit === "number" ? combat.fightingSpirit : undefined;
    delete combat.fightingSpirit;
    const charState =
      combat.charState && typeof combat.charState === "object"
        ? { ...(combat.charState as Record<string, number>) }
        : {};
    if (legacySpirit !== undefined) charState.spirit = legacySpirit;
    // 旧档完全没有 charState：按角色 schema 补默认值，保证字段存在
    if (Object.keys(charState).length === 0) {
      const rawPlayer = raw.player;
      const charId =
        rawPlayer && typeof rawPlayer === "object"
          ? Number((rawPlayer as Record<string, unknown>).charId)
          : DEFAULT_CHAR_ID;
      const def = getSoloCharOrDefault(
        Number.isFinite(charId) ? charId : DEFAULT_CHAR_ID,
      );
      Object.assign(charState, def.schema);
    }
    combat.charState = charState;

    // 卡池扩展（13 → 37）新增的战斗字段：旧档没有这些字段 → 补默认值，
    // 避免读档后 combat.costGrowth[...] 之类读到 undefined 直接崩。
    const numberDefaults: Record<string, number> = {
      enemyShock: 0,
      playerThorns: 0,
      nextAttackMul: 0,
      atkBonus: 0,
      shockOnHit: 0,
      nextTurnApBonus: 0,
    };
    for (const [key, fallback] of Object.entries(numberDefaults)) {
      if (typeof combat[key] !== "number") combat[key] = fallback;
    }
    if (!combat.costGrowth || typeof combat.costGrowth !== "object") {
      combat.costGrowth = {};
    }

    // 旧档敌人 key / BUFF 结构迁移：占位 key → 具名敌人；字符串 BUFF → 判别联合
    if (typeof combat.enemyKey === "string" && LEGACY_ENEMY_KEYS[combat.enemyKey]) {
      combat.enemyKey = LEGACY_ENEMY_KEYS[combat.enemyKey];
    }
    if (typeof combat.enemyBuff === "string") {
      combat.enemyBuff = { kind: "spirit" };
    }
  }

  // 旧档节点表里的占位敌人 key 同步迁移
  if (Array.isArray(raw.mapNodes)) {
    for (const node of raw.mapNodes as Record<string, unknown>[]) {
      if (typeof node.enemy === "string" && LEGACY_ENEMY_KEYS[node.enemy]) {
        node.enemy = LEGACY_ENEMY_KEYS[node.enemy];
      }
    }
  }

  // v1 旧档缺子模式 / 章节号
  if (raw.subMode !== "pure" && raw.subMode !== "story") raw.subMode = "pure";
  const chapter =
    typeof raw.chapter === "number" && raw.chapter >= 1 ? raw.chapter : 1;
  raw.chapter = chapter;
  // 节点表缺失才按章节重建；已有节点表沿用存档（旧档 7 节点也能继续跑）
  if (!Array.isArray(raw.mapNodes) || raw.mapNodes.length === 0) {
    raw.mapNodes = cloneChapterNodes(chapter);
  }
  // 旧档没有事件池记录 → 补空数组（否则 rollEventForChapter 读 usedEvents 会崩）
  if (!Array.isArray(raw.usedEvents)) raw.usedEvents = [];

  Object.assign(state, raw);
  // JSON 序列化会丢失 devLog 的方法（只剩 entries 残壳），读档后重建
  state.devLog = createGameLogger(() => state);
  return true;
}

// 复用扑克牌堆工具（solo 战斗内抽 3 选 2 用）
export { createFullDeck, shuffleDeck, drawCards };
export { calcMaxHp }; // re-export（供外部使用）
