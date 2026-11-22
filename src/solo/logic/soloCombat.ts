// 单机战斗结算 — 抽3选2 / 行动力 / 牌堆坟场 / 护盾 / 斗志 / AI 随机出牌
// 纯逻辑层，零依赖（设计文档 docs/solo-roguelike-design.md v0.8）

import {
  SOLO_CONST,
  SOLO_CARDS,
  SOLO_ENEMIES,
  SOLO_CHAPTERS,
  getChapterScale,
  getSoloCharOrDefault,
} from "./soloConstants.js";
import { createFullDeck, shuffleDeck, drawCards } from "../../game/core/cards.js";
import { LOG_TYPE } from "../../game/gameLogger.js";
import { recordSound } from "../../game/soundEvents.js";
import { getCardStats, awardBattleReward } from "./solo.js";
import type { Card } from "../../game/types.js";
import type { SoloCharCtx, SoloCharDef } from "./soloCharacters/types.js";
import type {
  CardAgg,
  SoloActionResult,
  SoloCard,
  SoloCombatState,
  SoloEnemyAnnounce,
  SoloEnemyBuff,
  SoloPickPokerResult,
  SoloPileCard,
  SoloPhase,
  SoloSide,
  SoloState,
} from "./types.js";

// ---- 聚合工具 ----

function expandDeck(agg: CardAgg): Card[] {
  const arr: Card[] = [];
  for (const [id, count] of Object.entries(agg)) {
    const card = SOLO_CARDS[id];
    if (!card) continue;
    // 技能牌元素运行时是 {id, ...卡定义}（没有扑克牌的 value/faceUp）；
    // 牌堆工具只用到 id 与数组语义，故在此做一次结构性断言（编译期擦除）。
    for (let i = 0; i < count; i++) arr.push({ ...card, id } as SoloPileCard);
  }
  return arr;
}

function addToAgg(agg: CardAgg, cardId: string, count: number): void {
  agg[cardId] = (agg[cardId] || 0) + count;
}

/** 读敌方 BUFF 的数值字段（无该 BUFF 或无数值型 BUFF 时为 0） */
function enemyBuffValue(c: SoloCombatState, kind: SoloEnemyBuff["kind"]): number {
  const buff = c.enemyBuff;
  if (!buff || buff.kind !== kind) return 0;
  return "value" in buff ? buff.value : 0;
}

/** 狂怒：敌方 HP 低于一半后，每段伤害 +value（与章节 dmgBonus 叠加） */
function enemyEnrageBonus(c: SoloCombatState): number {
  const buff = c.enemyBuff;
  if (!buff || buff.kind !== "enrage") return 0;
  return c.enemyHp * 2 < c.enemyMaxHp ? buff.value : 0;
}

function removeFromAgg(agg: CardAgg, cardId: string, count: number): void {
  if (!agg[cardId]) return;
  agg[cardId] -= count;
  if (agg[cardId] <= 0) delete agg[cardId];
}

/**
 * recordSound 只读写 state.soundQueue，参数类型是 `SoundQueueHost`，
 * 单机 SoloState 的结构天然满足（不需要断言）。
 */
function recordSoloSound(state: SoloState, type: string): void {
  recordSound(state, type);
}

/** 当前角色插件定义（charId 未注册时回落默认角色） */
function charDef(state: SoloState): SoloCharDef {
  return getSoloCharOrDefault(state.player.charId);
}

/** 构造角色钩子上下文（combat 不存在时返回 null） */
function charCtx(state: SoloState): SoloCharCtx | null {
  const c = state.combat;
  if (!c) return null;
  return { combat: c, player: state.player, state };
}

/** 从牌堆抽 n 张并聚合进 hand；牌堆空时从 grave 洗回 */
function drawIntoPile(
  state: SoloState,
  pile: Card[],
  hand: CardAgg,
  grave: CardAgg,
  n: number,
): void {
  let left = n;
  while (left > 0) {
    const { drawn, remaining } = drawCards(pile, left);
    for (const card of drawn) addToAgg(hand, card.id, 1);
    left -= drawn.length;
    // 真正从牌堆移除已抽的牌
    pile.splice(0, pile.length, ...remaining);
    if (drawn.length === 0) {
      // 牌堆空 → 坟场洗回（原地清空保持引用）
      const gravePile = expandDeck(grave);
      for (const k of Object.keys(grave)) delete grave[k];
      if (gravePile.length === 0) break;
      pile.splice(0, pile.length, ...shuffleDeck(gravePile));
    }
  }
}

/** 记录到"最近打出队列"（最多 6 种，同 cardId+side+回合 合并并置最新） */
function pushPlayedQueue(
  c: SoloCombatState,
  cardId: string,
  count: number,
  side: SoloSide,
): void {
  if (!c.playedQueue) c.playedQueue = [];
  const round = c.round;
  const idx = c.playedQueue.findIndex(
    (e) => e.cardId === cardId && e.side === side && e.round === round,
  );
  if (idx >= 0) {
    c.playedQueue[idx].count += count;
    const [item] = c.playedQueue.splice(idx, 1);
    c.playedQueue.push(item); // 移到最新
  } else {
    c.playedQueue.push({ cardId, count, side, round });
  }
  while (c.playedQueue.length > 6) c.playedQueue.shift();
}

/** 手牌种类上限爆牌：超种类的新牌进坟场 */
function enforceHandLimit(hand: CardAgg, grave: CardAgg): void {
  const kinds = Object.keys(hand);
  while (kinds.length > SOLO_CONST.HAND_KIND_LIMIT) {
    // 移除最后一个新种类（简单策略：保留先入的种类，新种类爆牌）
    const overflowId = kinds[kinds.length - 1];
    addToAgg(grave, overflowId, hand[overflowId]);
    delete hand[overflowId];
    kinds.pop();
  }
}

function refillPoker(state: SoloState): void {
  const c = state.combat!;
  if (c.pokerDeck.length < SOLO_CONST.POKER_DRAW) {
    c.pokerDeck = shuffleDeck(createFullDeck(1));
  }
}

// ---- 卡池扩展（13 → 37）辅助 ----

/** 是否攻击卡（physical / magic）：蓄力 / 磨刀 / 追击都按它判定 */
function isAttackCard(card: SoloCard | undefined): boolean {
  return !!card && (card.type === "physical" || card.type === "magic");
}

/** 本回合玩家是否已打出过攻击卡（不含本次，用于追击 comboDiscount） */
function hasPlayedAttackThisRound(c: SoloCombatState): boolean {
  return c.playedQueue.some(
    (e) =>
      e.side === "player" &&
      e.round === c.round &&
      isAttackCard(SOLO_CARDS[e.cardId]),
  );
}

/**
 * 单张实际费用：
 * - 死守 spendAllAp：当前全部行动力（由 playCard 统一处理，至少 1 才能打）；
 * - 回旋刃 costGrowth：base + 本回合累计递增；
 * - 追击 comboDiscount：本回合已出过攻击卡则 -N（最低 0）。
 */
function perCardCost(c: SoloCombatState, stats: SoloCard): number {
  if (stats.spendAllAp) return c.actionPoints;
  let cost = stats.cost + (c.costGrowth[stats.id] ?? 0);
  if (stats.comboDiscount && hasPlayedAttackThisRound(c)) {
    cost -= stats.comboDiscount;
  }
  return Math.max(0, cost);
}

// ---- 创建战斗 ----

/** 开始一场战斗（应用章节缩放 → 按角色 schema 重置 charState → onCombatStart → 玩家回合） */
export function startCombat(state: SoloState, enemyKey: string): void {
  const enemy = SOLO_ENEMIES[enemyKey];
  if (!enemy) return; // 无此敌人（脏节点/占位表）不进场
  const def = charDef(state);
  const scale = getChapterScale(state.chapter);
  // 章节缩放：hpMul 乘敌方 HP（dmgBonus 在敌方造成伤害时叠加）
  const enemyMaxHp = Math.max(1, Math.round(enemy.hp * scale.hpMul));
  // 敌方 BUFF：shieldUp = 战斗开始即获得护盾
  const enemyBuff = enemy.buff;
  const startShield =
    enemyBuff?.kind === "shieldUp" ? enemyBuff.value : 0;
  state.combat = {
    enemyKey,
    enemyName: enemy.name,
    enemyHp: enemyMaxHp,
    enemyMaxHp,
    enemyShield: startShield,
    enemyBuff,
    enemySpirit: 0,
    enemyNextActionDrain: 0, // 冰锥 debuff
    enemyNextShieldPen: 0, // 破甲 debuff（下回合敌方护盾获取 -2）
    enemyShock: 0, // 感电层数（敌方回合结束结算）
    playerPile: shuffleDeck(expandDeck(state.player.deck)),
    playerHand: {},
    playerGrave: {},
    enemyPile: shuffleDeck(expandDeck(enemy.deck)),
    enemyHand: {},
    enemyGrave: {},
    pokerDeck: shuffleDeck(createFullDeck(1)),
    pendingPoker: null,
    actionPoints: 0,
    drawCount: 0,
    playsThisTurn: 0,
    playedQueue: [], // 最近打出的牌（最多 6 种）：[{cardId, count, side:'player'|'enemy'}]
    playerShield: 0,
    playerThorns: 0, // 本回合荆棘反弹（新回合开始清零）
    nextAttackMul: 0, // 蓄力倍率（用掉清零）
    atkBonus: 0, // 本回合攻击卡加伤（磨刀叠加）
    shockOnHit: 0, // 本回合受击给敌叠感电（雷铠）
    nextTurnApBonus: 0, // 下回合行动力加成（角色钩子累积）
    costGrowth: {}, // 回旋刃本回合费用递增
    // 角色专属状态：每场战斗按插件 schema 重置（玛薇卡 = { spirit: 0 }）
    charState: { ...def.schema },
    round: 0,
    phase: "pick-poker", // pick-poker → draw-skill → play → enemy → won/lost
    log: [],
    // 敌方回合字段（startEnemyTurn 会覆盖）
    enemyActionPoints: 0,
    enemyDrawCount: 0,
    enemySpent: 0,
    enemyPendingPlay: null,
  };
  const ctx = charCtx(state);
  if (ctx) def.hooks.onCombatStart?.(ctx);
  state.devLog.info(LOG_TYPE.SOLO_NODE, `战斗开始：${enemy.name}`, {
    enemyKey,
    enemyKind: enemy.kind,
    enemyHp: enemyMaxHp,
    enemyBuff: enemy.buff,
    chapter: state.chapter,
    scale,
    playerHp: state.player.hp,
    playerDeck: { ...state.player.deck },
  });
  startPlayerTurn(state);
}

// ---- 玩家回合 ----

/** 回合开始：抽 3 张扑克等待玩家选 2 张 */
export function startPlayerTurn(state: SoloState): void {
  const c = state.combat;
  if (!c || c.phase === "won" || c.phase === "lost") return;
  refillPoker(state);
  const { drawn, remaining } = drawCards(c.pokerDeck, SOLO_CONST.POKER_DRAW);
  c.pokerDeck = remaining; // 更新牌堆（drawCards 返回新数组，原数组不变）
  c.pendingPoker = drawn;
  c.playsThisTurn = 0;
  c.enemyNextActionDrain = 0;
  c.enemyNextShieldPen = 0;
  // 回合级临时状态：上一回合的荆棘 / 蓄力 / 加伤 / 雷铠 / 费用递增全部清空。
  // 放在新回合开始清，是为了让「本回合」的荆棘与雷铠能覆盖中间的敌方回合。
  c.playerThorns = 0;
  c.nextAttackMul = 0;
  c.atkBonus = 0;
  c.shockOnHit = 0;
  c.costGrowth = {};
  c.phase = "pick-poker";
  // 角色钩子：回合开始（扑克已抽到手，等待选牌）
  const ctx = charCtx(state);
  if (ctx) charDef(state).hooks.onTurnStart?.(ctx);
}

/** 选牌预览（不改变状态）：UI 在玩家选满 2 张时显示，必须与 pickPoker 的算法完全一致 */
export interface SoloPokerPreview {
  /** 最终行动力（含奇偶累积 + 角色钩子加成） */
  actionPoints: number;
  /** 两张点数和 */
  base: number;
  /** 上回合累积的行动力加成（纳西妲奇偶） */
  carryBonus: number;
  /** 角色钩子带来的额外行动力（玛薇卡斗志等） */
  hookBonus: number;
  drawCount: number;
  drawRank: string;
  drawSuit: string;
}

/**
 * 预览「选这两张当行动力」的结果。
 * 与 `pickPoker` 同源：点数和 → 加上 `nextTurnApBonus` → 再过 `onPokerPicked` 钩子。
 * 钩子只读不写（现有角色的 `onPokerPicked` 都是纯函数），因此可以安全地用于预览。
 */
export function previewPokerPick(
  state: SoloState,
  actionIdxA: number,
  actionIdxB: number,
): SoloPokerPreview | null {
  const c = state.combat;
  if (!c || c.phase !== "pick-poker") return null;
  const poker = c.pendingPoker;
  if (!poker || poker.length !== 3) return null;
  if (actionIdxA === actionIdxB) return null;
  if ([actionIdxA, actionIdxB].some((i) => i < 0 || i > 2)) return null;
  const drawIdx = [0, 1, 2].find((i) => i !== actionIdxA && i !== actionIdxB);
  if (drawIdx === undefined) return null;

  const base = poker[actionIdxA].value + poker[actionIdxB].value;
  const carryBonus = c.nextTurnApBonus || 0;
  let ap = base + carryBonus;
  const drawCount = poker[drawIdx].value;
  const ctx = charCtx(state);
  if (ctx) {
    const patch = charDef(state).hooks.onPokerPicked?.(ctx, ap, drawCount);
    if (patch && typeof patch.actionPoints === "number") ap = patch.actionPoints;
  }
  return {
    actionPoints: ap,
    base,
    carryBonus,
    hookBonus: ap - base - carryBonus,
    drawCount,
    drawRank: poker[drawIdx].rank!,
    drawSuit: poker[drawIdx].suit!,
  };
}

/**
 * 玩家从 3 张扑克中选 2 张作行动力，剩 1 张作抽牌数。
 * @param actionIdxA/B - 行动力扑克下标
 * @param drawIdx - 抽牌数扑克下标
 */
export function pickPoker(
  state: SoloState,
  actionIdxA: number,
  actionIdxB: number,
  drawIdx: number,
): SoloPickPokerResult {
  const c = state.combat;
  if (!c || c.phase !== "pick-poker") return { ok: false, reason: "时机不对" };
  const poker = c.pendingPoker;
  if (!poker || poker.length !== 3) return { ok: false, reason: "扑克未就绪" };
  const idxs = [actionIdxA, actionIdxB, drawIdx];
  if (new Set(idxs).size !== 3 || idxs.some((i) => i < 0 || i > 2)) {
    return { ok: false, reason: "选择非法" };
  }
  let ap = poker[actionIdxA].value + poker[actionIdxB].value;
  let drawCount = poker[drawIdx].value; // 1-13 直接抽
  // 角色累积的「下回合行动力加成」：本回合消费掉
  const carriedAp = c.nextTurnApBonus || 0;
  if (carriedAp) {
    ap += carriedAp;
    c.nextTurnApBonus = 0;
  }
  // 角色钩子：算完行动力/抽牌数后允许钩子改写（玛薇卡：每 5 层斗志行动力 +1）
  const def = charDef(state);
  const ctx = charCtx(state);
  if (ctx) {
    const patch = def.hooks.onPokerPicked?.(ctx, ap, drawCount);
    if (patch) {
      if (typeof patch.actionPoints === "number") ap = patch.actionPoints;
      if (typeof patch.drawCount === "number") drawCount = patch.drawCount;
    }
  }
  c.actionPoints = ap;
  c.drawCount = drawCount;
  c.pendingPoker = null;
  c.phase = "draw-skill";
  state.devLog.debug(LOG_TYPE.SOLO_POKER_PICK, "选牌：行动力+抽牌数", {
    actionCards: [poker[actionIdxA].rank! + poker[actionIdxA].suit!, poker[actionIdxB].rank! + poker[actionIdxB].suit!],
    drawCard: poker[drawIdx].rank! + poker[drawIdx].suit!,
    actionPoints: ap,
    spirit: c.charState.spirit ?? 0,
    drawCount: c.drawCount,
  });
  drawSkill(state);
  return { ok: true, actionPoints: ap, drawCount: c.drawCount };
}

/** 按抽牌数抽技能卡进手牌 */
export function drawSkill(state: SoloState): void {
  const c = state.combat!;
  if (c.phase !== "draw-skill") return;
  drawIntoPile(state, c.playerPile, c.playerHand, c.playerGrave, c.drawCount);
  enforceHandLimit(c.playerHand, c.playerGrave);
  state.devLog.debug(LOG_TYPE.SOLO_SKILL_DRAW, "抽取技能卡", {
    drawCount: c.drawCount,
    hand: { ...c.playerHand },
    pileLeft: c.playerPile.length,
  });
  c.phase = "play";
}

/**
 * 打出技能卡（同名牌可一次打 count 张）。
 *
 * 结算顺序（顺序即规则）：
 * 1. 费用：死守 = 全部行动力（≥1 才能打）/ 否则 (基础 + 递增 − 追击减费) × count；
 * 2. 扣行动力、移出手牌 → 坟场（回旋刃回手并递增本回合费用）；
 * 3. 铸盾术：结算前先给敌方加盾（随后伤害照常吃盾）；
 * 4. 主效果：攻击（蓄力 ×N → 磨刀 +N → hits 段 ×count）/ 防御（盾击 / 死守 / 常规护盾）；
 * 5. 通用效果：回气 → 补抽 → 感电 → 放电 → 固定回血 → 行动力 → 蓄力 → 磨刀 → 荆棘
 *    → 雷铠 → 决意 → 过载自伤；
 * 6. 角色钩子 onCardPlayed → 胜负判定。
 */
export function playCard(
  state: SoloState,
  cardId: string,
  count = 1,
): SoloActionResult {
  const c = state.combat;
  if (!c || c.phase !== "play") {
    state.devLog?.warn(LOG_TYPE.SOLO_CARD_PLAY, "出牌失败：非出牌阶段", {
      cardId,
      count,
      phase: c?.phase ?? null,
    });
    return { ok: false, reason: "非出牌阶段" };
  }
  const baseStats = getCardStats(state, cardId); // 含升级加成
  if (!baseStats) {
    state.devLog?.warn(LOG_TYPE.SOLO_CARD_PLAY, "出牌失败：无此卡", { cardId });
    return { ok: false, reason: "无此卡" };
  }
  const held = c.playerHand[cardId] || 0;
  if (held < count) {
    state.devLog?.warn(LOG_TYPE.SOLO_CARD_PLAY, "出牌失败：手牌不足", {
      cardId,
      count,
      held,
    });
    return { ok: false, reason: "手牌不足" };
  }
  // 角色钩子：结算前允许改费用 / 数值（返回 void = 不改，返回新卡 = 按新卡结算）
  const def = charDef(state);
  const ctx = charCtx(state);
  const modified = ctx ? def.hooks.modifyCardEffect?.(ctx, baseStats) : undefined;
  const stats = modified ?? baseStats;

  // 1. 费用（死守是动态费用，按「当前全部行动力」一次性结算，不乘 count）
  let cost: number;
  if (stats.spendAllAp) {
    if (c.actionPoints < 1) {
      state.devLog?.warn(LOG_TYPE.SOLO_CARD_PLAY, "出牌失败：死守需要行动力", {
        cardId,
        actionPoints: c.actionPoints,
      });
      return { ok: false, reason: "行动力不足" };
    }
    cost = c.actionPoints;
  } else {
    cost = perCardCost(c, stats) * count;
  }
  if (c.actionPoints < cost) {
    state.devLog?.warn(LOG_TYPE.SOLO_CARD_PLAY, "出牌失败：行动力不足", {
      cardId,
      count,
      cost,
      actionPoints: c.actionPoints,
    });
    return { ok: false, reason: "行动力不足" };
  }

  // 2. 付费与去处
  c.actionPoints -= cost;
  c.playsThisTurn += 1;
  removeFromAgg(c.playerHand, cardId, count);
  if (stats.returnToHand) {
    // 回旋刃：不进坟场，回到手牌；本回合内该卡费用递增（回合结束清空）
    c.costGrowth[stats.id] = (c.costGrowth[stats.id] || 0) + (stats.costGrowth || 0);
    addToAgg(c.playerHand, cardId, count);
  } else {
    addToAgg(c.playerGrave, cardId, count);
  }
  pushPlayedQueue(c, cardId, count, "player"); // 记录到最近打出队列
  state.devLog.info(LOG_TYPE.SOLO_CARD_PLAY, `打出 ${stats.name}×${count}`, {
    cardId,
    count,
    cost,
    actionPointsLeft: c.actionPoints,
    playsThisTurn: c.playsThisTurn,
    spirit: c.charState.spirit ?? 0,
    playerHp: state.player.hp,
    playerShield: c.playerShield,
    enemyShock: c.enemyShock,
    atkBonus: c.atkBonus,
    nextAttackMul: c.nextAttackMul,
  });

  // 3. 铸盾术：先给敌方加盾（随后伤害照常吃盾，会被自己给的盾吸收）
  if (stats.giveEnemyShield) {
    c.enemyShield += stats.giveEnemyShield * count;
  }

  const attr = state.player.attrs;

  // 4. 主效果
  if (isAttackCard(stats) && stats.base !== undefined) {
    if (stats.heal && stats.hits === undefined) {
      // 治愈：只回血，不造成伤害（设计 §12.2「4 + 法力 回血」）
      recordSoloSound(state, "defense");
      healSelf(state, stats.base + attr.mag, count);
    } else {
      // 攻击卡可多段（连击 hits）
      recordSoloSound(state, "attack");
      // 角色倍率（薇斯纳连击 dmgMul）：先按「基础 + 属性 + 加伤」乘倍率并向下取整；
      // 蓄力 nextAttackMul 在它之后另乘一次（顺序固定，见函数注释）。
      let dmg = Math.floor(
        (stats.base + attr[stats.type === "physical" ? "str" : "mag"] + c.atkBonus) *
          (stats.dmgMul ?? 1),
      );
      // 蓄力：本回合下一张攻击卡最终数值 ×N（向下取整），用掉清零
      if (c.nextAttackMul > 1) {
        dmg = Math.floor(dmg * c.nextAttackMul);
        c.nextAttackMul = 0;
      }
      const hits = stats.hits || 1;
      for (let i = 0; i < count * hits; i++) {
        damageEnemy(state, dmg, stats.armorPen || 0, stats.ignoreShield === true);
        // 结算函数可能改写 phase（TS 控制流看不到），断言避免窄化误判
        if ((c.phase as SoloPhase) === "won" || (c.phase as SoloPhase) === "lost") break;
        // 敌方荆棘：每段攻击伤害后反弹（放电 / 盾击 / 感电不走这条路径，不触发）
        const thorns = enemyBuffValue(c, "thorns");
        if (thorns > 0) {
          damagePlayerDirect(state, thorns, "敌方荆棘");
          if ((c.phase as SoloPhase) === "won" || (c.phase as SoloPhase) === "lost") break;
        }
      }
      if (stats.heal) healSelf(state, stats.base + attr.mag, count);
    }
    // 降行动力：同回合多张叠加（敌方回合开始时统一消费并清零）
    if (stats.actionDrain) c.enemyNextActionDrain += stats.actionDrain;
  } else if (stats.type === "defense") {
    recordSoloSound(state, "defense");
    if (stats.shieldToDamage) {
      // 盾击：floor(当前护盾 × ratio)，不清空护盾、不吃敌方护盾（直接扣 HP）
      const dmg = Math.floor(c.playerShield * stats.shieldToDamage) * count;
      if (dmg > 0) damageEnemyDirect(state, dmg, "盾击");
    } else if (stats.spendAllAp) {
      // 死守：盾 = floor(消耗行动力 × ratio) + 防御（已按全部行动力付费）
      const shield = Math.floor(cost * (stats.shieldFromAp || 0)) + attr.def;
      gainShield(state, shield);
    } else {
      gainShield(state, ((stats.base || 0) + attr.def) * count);
    }
  }

  // 5. 通用效果（跨类型；顺序见函数注释）
  if (stats.actionRefund) c.actionPoints += stats.actionRefund;
  if (stats.drawBonus) {
    drawIntoPile(
      state,
      c.playerPile,
      c.playerHand,
      c.playerGrave,
      stats.drawBonus * count,
    );
    enforceHandLimit(c.playerHand, c.playerGrave);
  }
  if (stats.shock) c.enemyShock += stats.shock * count;
  if (stats.detonate) {
    // 放电：立即结算 层数 × N（不吃盾）并清空层数
    const dmg = c.enemyShock * stats.detonate;
    if (dmg > 0) damageEnemyDirect(state, dmg, "放电");
    c.enemyShock = 0;
  }
  if (stats.healFlat) healSelf(state, stats.healFlat, count);
  if (stats.apGain) c.actionPoints += stats.apGain * count;
  if (stats.nextAttackMul) c.nextAttackMul = stats.nextAttackMul;
  if (stats.atkBonus) c.atkBonus += stats.atkBonus; // 磨刀叠加
  if (stats.thorns) c.playerThorns += stats.thorns; // 多张叠加
  if (stats.shockOnHit) c.shockOnHit += stats.shockOnHit;
  if (stats.lowHpShield || stats.lowHpAp) {
    // 决意：仅 HP < 50% 生效，否则只吃费用、日志注明未触发
    const belowHalf = state.player.hp * 2 < state.player.maxHp;
    if (belowHalf) {
      if (stats.lowHpShield) gainShield(state, stats.lowHpShield);
      if (stats.lowHpAp) c.actionPoints += stats.lowHpAp;
    } else {
      state.devLog.debug(LOG_TYPE.SOLO_CARD_PLAY, "决意未触发（HP 不低于半血）", {
        cardId,
        hp: state.player.hp,
        maxHp: state.player.maxHp,
      });
    }
  }
  if (stats.selfDamage) selfDamage(state, stats.selfDamage * count); // 过载：不致死

  // 结算完成 → 角色钩子（玛薇卡：「狂怒」在这里叠斗志）
  if (ctx) def.hooks.onCardPlayed?.(ctx, stats, count, cost);

  if ((c.phase as SoloPhase) !== "won" && (c.phase as SoloPhase) !== "lost") {
    checkVictory(state);
  }
  return { ok: true };
}

/** 结束玩家回合 → 敌方回合 */
export function endTurn(state: SoloState): SoloActionResult {
  const c = state.combat;
  if (!c || c.phase !== "play") return { ok: false };
  // 角色钩子：玩家回合结束（在切敌方回合之前）
  const ctx = charCtx(state);
  if (ctx) charDef(state).hooks.onTurnEnd?.(ctx);
  startEnemyTurn(state);
  return { ok: true };
}

// ---- 伤害结算 ----

/**
 * 直接扣敌方 HP：无视护盾、不触发 onShieldBroken。
 * 用于放电 / 盾击 / 感电结算 / 荆棘反弹。
 */
function damageEnemyDirect(state: SoloState, dmg: number, source: string): void {
  const c = state.combat!;
  if (c.phase === "won" || dmg <= 0) return;
  const hpBefore = c.enemyHp;
  c.enemyHp = Math.max(0, c.enemyHp - dmg);
  state.devLog.debug(LOG_TYPE.SOLO_DAMAGE, `无视护盾伤害：${source}`, {
    source,
    dmg,
    enemyHpBefore: hpBefore,
    enemyHp: c.enemyHp,
    enemyShield: c.enemyShield,
  });
}

/** 玩家获得护盾（经角色钩子 modifyShieldGain 修正；向下取整、负数归零） */
function gainShield(state: SoloState, amount: number): void {
  const c = state.combat!;
  if (amount <= 0) return;
  let gain = amount;
  const ctx = charCtx(state);
  if (ctx) {
    const patched = charDef(state).hooks.modifyShieldGain?.(ctx, amount);
    if (typeof patched === "number" && Number.isFinite(patched)) gain = patched;
  }
  gain = Math.max(0, Math.floor(gain));
  if (gain === 0) return;
  c.playerShield += gain;
  state.devLog.debug(LOG_TYPE.SOLO_DAMAGE, "获得护盾", {
    amount,
    gain,
    playerShield: c.playerShield,
  });
}

/** 过载自伤：不致死（最低留 1 HP） */
function selfDamage(state: SoloState, amount: number): void {
  if (amount <= 0) return;
  const before = state.player.hp;
  state.player.hp = Math.max(1, state.player.hp - amount);
  state.player.hp = Math.min(before, state.player.hp);
  state.devLog.debug(LOG_TYPE.SOLO_DAMAGE, "过载自伤", {
    amount,
    hpBefore: before,
    playerHp: state.player.hp,
  });
}

/**
 * 对敌方造成伤害：先扣护盾（破盾量 → 斗志），剩余扣 HP。
 * ignoreShield = true 时直接扣 HP（不减盾、不触发破盾钩子）。
 */
function damageEnemy(
  state: SoloState,
  dmg: number,
  pen = 0,
  ignoreShield = false,
): void {
  const c = state.combat!;
  if (c.phase === "won") return;
  if (ignoreShield) {
    damageEnemyDirect(state, dmg, "无视护盾卡");
    return;
  }
  let d = dmg;
  // 破甲：穿透 pen 点护盾（直接伤 HP）
  const penDmg = Math.min(d, pen);
  c.enemyHp -= penDmg;
  d -= penDmg;
  // 扣护盾
  const shieldDmg = Math.min(c.enemyShield, d);
  c.enemyShield -= shieldDmg;
  d -= shieldDmg;
  // 角色钩子：打掉敌方护盾 → 把实际破盾量交给角色（玛薇卡：斗志 += 破盾量）
  if (shieldDmg > 0) {
    const ctx = charCtx(state);
    if (ctx) charDef(state).hooks.onShieldBroken?.(ctx, shieldDmg);
  }
  // 剩余扣 HP
  c.enemyHp -= d;
  if (c.enemyHp < 0) c.enemyHp = 0;
  state.devLog.debug(LOG_TYPE.SOLO_DAMAGE, "对敌方造成伤害", {
    dmg,
    pen,
    shieldDmg,
    enemyShieldLeft: c.enemyShield,
    hpDmg: d + penDmg,
    enemyHp: c.enemyHp,
    spiritGain: shieldDmg,
    spirit: c.charState.spirit ?? 0,
  });
}

function healSelf(state: SoloState, amount: number, count: number): void {
  const c = state.combat;
  state.player.hp = Math.min(
    state.player.maxHp,
    state.player.hp + amount * count,
  );
}

/** 对玩家造成伤害（敌方攻击）：先扣玩家护盾，首领破盾攒斗志；荆棘 / 雷铠按「受击」触发 */
function damagePlayer(state: SoloState, dmg: number): void {
  const c = state.combat!;
  if (c.phase === "lost") return;
  let d = dmg;
  const shieldDmg = Math.min(c.playerShield, d);
  c.playerShield -= shieldDmg;
  d -= shieldDmg;
  // 首领斗志：破玩家盾攒敌方斗志
  if (shieldDmg > 0 && c.enemyBuff?.kind === "spirit") {
    c.enemySpirit += shieldDmg;
  }
  // 雷铠：本回合每次受击（护盾吸收也算受击），敌方感电 +N
  if (dmg > 0 && c.shockOnHit > 0) {
    c.enemyShock += c.shockOnHit;
  }
  // 角色钩子：致死伤害先问 onPlayerLethal，返回 true 则免死并跳过扣血
  if (d > 0) {
    const ctx = charCtx(state);
    if (
      ctx &&
      state.player.hp - d <= 0 &&
      charDef(state).hooks.onPlayerLethal?.(ctx) === true
    ) {
      d = 0;
    }
  }
  state.player.hp -= d;
  if (state.player.hp < 0) state.player.hp = 0;
  if (d > 0) recordSoloSound(state, "hit"); // 玩家受伤音效
  state.devLog.debug(LOG_TYPE.SOLO_DAMAGE, `敌方攻击：${c.enemyName} -${dmg}`, {
    dmg,
    shieldDmg,
    playerShieldLeft: c.playerShield,
    hpDmg: d,
    playerHp: state.player.hp,
    enemySpirit: c.enemySpirit,
    enemyShock: c.enemyShock,
  });
  if (state.player.hp <= 0) {
    endCombat(state, "lost");
    return; // 已败：荆棘不再反弹
  }
  // 荆棘：受击后反弹给敌方（无视护盾），可能反杀
  if (dmg > 0 && c.playerThorns > 0) {
    damageEnemyDirect(state, c.playerThorns, "荆棘");
    checkVictory(state);
  }
}

/**
 * 直接扣玩家 HP（敌方 BUFF 反弹用）：不吃玩家护盾，也不触发玩家荆棘 / 雷铠
 * （这两者只响应「敌方攻击」）。可能致死 → endCombat(lost)。
 */
function damagePlayerDirect(state: SoloState, dmg: number, source: string): void {
  const c = state.combat!;
  if (c.phase === "lost" || c.phase === "won" || dmg <= 0) return;
  let d = dmg;
  // 角色钩子：致死伤害先问 onPlayerLethal（与普通受击一致）
  const ctx = charCtx(state);
  if (
    ctx &&
    state.player.hp - d <= 0 &&
    charDef(state).hooks.onPlayerLethal?.(ctx) === true
  ) {
    d = 0;
  }
  state.player.hp -= d;
  if (state.player.hp < 0) state.player.hp = 0;
  if (d > 0) recordSoloSound(state, "hit");
  state.devLog.debug(LOG_TYPE.SOLO_DAMAGE, `${source}：${c.enemyName} -${dmg}`, {
    source,
    dmg,
    hpDmg: d,
    playerHp: state.player.hp,
    playerShield: c.playerShield,
  });
  if (state.player.hp <= 0) endCombat(state, "lost");
}

// ---- 敌方 AI 回合 ----

/** 敌方回合：平衡选牌 → 随机出牌（行动力上限 7） */
/**
 * 敌方回合开始：抽扑克定行动力/抽牌数、抽技能卡（一次性准备）。
 * phase: play → enemy-announce
 */
export function startEnemyTurn(state: SoloState): void {
  const c = state.combat;
  if (!c || c.phase !== "play") return;
  c.phase = "enemy-announce";

  // 1. AI 抽 3 张扑克，选 2 张最大作行动力（平衡：保行动力）
  refillPoker(state);
  const { drawn, remaining } = drawCards(c.pokerDeck, SOLO_CONST.POKER_DRAW);
  c.pokerDeck = remaining; // 更新牌堆
  const sorted = [...drawn].sort((a, b) => b.value - a.value);
  let ap = sorted[0].value + sorted[1].value;
  const drawCount = sorted[2] ? sorted[2].value : 1;
  // 首领斗志：每 5 层行动力 +1
  ap += Math.floor(c.enemySpirit / SOLO_CONST.SPIRIT_PER_ACTION);
  // 冰锥 debuff：敌方下回合行动力 -4
  ap -= c.enemyNextActionDrain || 0;
  if (ap < 0) ap = 0;
  // 记录敌方行动力/抽牌数（供 UI 面板显示）
  c.enemyActionPoints = ap;
  c.enemyDrawCount = drawCount;
  c.enemySpent = 0;
  c.enemyPendingPlay = null;

  // 2. AI 抽技能卡
  drawIntoPile(state, c.enemyPile, c.enemyHand, c.enemyGrave, drawCount);
  enforceHandLimit(c.enemyHand, c.enemyGrave);
  state.devLog.debug(LOG_TYPE.SOLO_ENEMY_TURN, `敌方回合开始：${c.enemyName}`, {
    round: c.round + 1,
    actionPoints: ap,
    drawCount,
    spirit: c.enemySpirit,
    hand: { ...c.enemyHand },
    enemyHp: c.enemyHp,
    enemyShield: c.enemyShield,
  });
}

/**
 * 敌方宣布要打出的牌（供 UI 高亮 + 1.5s 延迟）。
 * 出牌：从所有可出的攻击/防御卡中**纯随机**均匀选取；
 * 直到行动力不足或手牌打空才结束回合（无消耗上限）。
 * 返回 { playing, cardId, count }；playing=false 表示出牌结束（已回玩家回合）。
 */
export function enemyAnnounce(state: SoloState): SoloEnemyAnnounce {
  const c = state.combat;
  if (!c || c.phase !== "enemy-announce") return { playing: false };
  if ((c.phase as SoloPhase) === "lost" || (c.phase as SoloPhase) === "won") {
    return { playing: false };
  }

  // 所有可出的牌（攻击+防御，纯随机均匀选取）
  // base === undefined 的纯效果卡（放电 / 死守等）依赖玩家侧状态，敌方不出：
  // 既不浪费回合，也避免结算读到 undefined 变成 NaN。
  const playable = Object.keys(c.enemyHand).filter((id) => {
    const card = SOLO_CARDS[id];
    return (
      card &&
      card.type !== "utility" &&
      card.base !== undefined &&
      c.enemyHand[id] > 0 &&
      card.cost <= c.enemyActionPoints
    );
  });
  // 行动力不足或手牌无可用卡 → 结束敌方回合
  if (playable.length === 0) {
    finishEnemyTurn(state);
    return { playing: false };
  }
  const id = playable[Math.floor(Math.random() * playable.length)];
  const card = SOLO_CARDS[id];
  // 打出数量：行动力允许范围内的全部持有数（同名牌一次打出，直观）
  const maxCount = Math.min(
    c.enemyHand[id],
    Math.floor(c.enemyActionPoints / card.cost),
  );
  const count = maxCount;
  c.enemyPendingPlay = { cardId: id, count, cost: card.cost * count };
  c.phase = "enemy-resolve"; // 等待 1.5s 后 enemyResolve 结算
  state.devLog.debug(LOG_TYPE.SOLO_ENEMY_TURN, `敌方宣布打出 ${card.name}×${count}`, {
    cardId: id,
    count,
    cost: card.cost * count,
    actionPointsLeft: c.enemyActionPoints,
  });
  return { playing: true, cardId: id, count };
}

/** 结算敌方宣布的牌（1.5s 延迟后调用） */
export function enemyResolve(state: SoloState): void {
  const c = state.combat;
  if (!c || c.phase !== "enemy-resolve" || !c.enemyPendingPlay) return;
  const { cardId, count, cost } = c.enemyPendingPlay;
  const card = SOLO_CARDS[cardId];
  c.enemyActionPoints -= cost;
  c.enemySpent += cost;
  removeFromAgg(c.enemyHand, cardId, count);
  addToAgg(c.enemyGrave, cardId, count);
  pushPlayedQueue(c, cardId, count, "enemy"); // 记录到最近打出队列（敌方，黄色）

  // 章节缩放：dmgBonus 叠加到敌方每段伤害（hpMul 已在 startCombat 应用）
  const chapterDmgBonus = getChapterScale(state.chapter).dmgBonus;
  state.devLog.debug(LOG_TYPE.SOLO_ENEMY_TURN, `敌方打出 ${card.name}×${count}`, {
    dmg: card.base,
    dmgBonus: chapterDmgBonus,
    count,
    actionPointsLeft: c.enemyActionPoints,
    spentTotal: c.enemySpent,
  });

  if (card.type === "physical" || card.type === "magic") {
    // base ?? 0：兜底旧档 / 脏手牌里的无 base 卡，绝不让 undefined 进运算
    const dmg = (card.base ?? 0) + chapterDmgBonus; // 敌方无属性修正，强度靠数值+牌组+章节加成
    const hits = card.hits || 1;
    for (let i = 0; i < count * hits; i++) {
      // 狂怒：敌方 HP 低于一半后每段伤害 +value（与章节 dmgBonus 叠加）
      damagePlayer(state, dmg + enemyEnrageBonus(c));
      // 玩家死亡 / 荆棘反杀都会切终态，终止剩余段数
      if ((c.phase as SoloPhase) === "lost" || (c.phase as SoloPhase) === "won") break;
    }
  } else if (card.type === "defense") {
    let shield = card.base ?? 0; // 同上：无 base 的纯效果防御卡按 0 盾兜底
    if (c.enemyNextShieldPen > 0) shield = Math.max(0, shield - c.enemyNextShieldPen);
    c.enemyShield += shield * count;
  }
  c.enemyPendingPlay = null;
  // 若结算中玩家死亡/敌方已败（phase 已切终态），保持终态，不再继续宣布
  if ((c.phase as SoloPhase) !== "lost" && (c.phase as SoloPhase) !== "won") {
    c.phase = "enemy-announce"; // 继续宣布下一张
  }
}

/** 敌方回合结束：感电结算 → 回合推进 → 平局判定 → 回玩家回合 */
function finishEnemyTurn(state: SoloState): void {
  const c = state.combat!;
  c.enemyPendingPlay = null;
  // 感电结算（敌方回合结束时）：敌方受到 enemyShock 点伤害（不经过护盾，直接扣 HP），
  // 随后层数 -1；结算时调用角色钩子 onShockTick（麻痹等）。
  if (c.enemyShock > 0) {
    const layers = c.enemyShock;
    const ctx = charCtx(state);
    if (ctx) charDef(state).hooks.onShockTick?.(ctx, layers);
    damageEnemyDirect(state, layers, "感电");
    c.enemyShock = Math.max(0, layers - 1);
    state.devLog.debug(LOG_TYPE.SOLO_DAMAGE, "感电结算", {
      layers,
      dmg: layers,
      enemyShockLeft: c.enemyShock,
      enemyHp: c.enemyHp,
    });
    checkVictory(state);
    if ((c.phase as SoloPhase) === "won" || (c.phase as SoloPhase) === "lost") return;
  }
  c.round += 1;
  if (c.round >= SOLO_CONST.TURN_LIMIT) {
    // 平局：HP 比例高者胜，相同玩家败
    const pRatio = state.player.hp / state.player.maxHp;
    const eRatio = c.enemyHp / c.enemyMaxHp;
    if (eRatio > pRatio) endCombat(state, "won");
    else endCombat(state, "lost");
    return;
  }
  if (c.phase !== "lost" && c.phase !== "won") startPlayerTurn(state);
}

// ---- 战斗结束 ----

function checkVictory(state: SoloState): void {
  const c = state.combat!;
  if (c.enemyHp <= 0) endCombat(state, "won");
}

/** 战斗结束：发放奖励 / 失败 / 推进节点 */
function endCombat(state: SoloState, result: "won" | "lost"): void {
  const c = state.combat;
  if (!c || c.phase === "won" || c.phase === "lost") return;
  c.phase = result;
  if (result === "won") {
    recordSoloSound(state, "match_end");
    // 奖励
    const reward = awardBattleReward(state, c.enemyKey)!;
    c.lastReward = reward;
    state.log.push(`击败 ${c.enemyName}，+${reward.gold} 金币 +${reward.exp} 经验`);
    state.devLog.info(LOG_TYPE.SOLO_END, `战斗胜利：${c.enemyName}`, {
      result,
      gold: reward.gold,
      exp: reward.exp,
      rarity: reward.rarity,
      attrPoint: reward.attrPoint || 0,
      roundUsed: c.round,
      playerHp: state.player.hp,
      spirit: c.charState.spirit ?? 0,
      level: state.player.level,
    });
  } else {
    recordSoloSound(state, "lose");
    state.gameOver = true;
    state.log.push(`败于 ${c.enemyName}，单机模式结束`);
    state.devLog.warn(LOG_TYPE.SOLO_END, `战斗失败：${c.enemyName}`, {
      result,
      roundUsed: c.round,
      playerHp: state.player.hp,
      enemyHp: c.enemyHp,
    });
  }
  // 角色钩子：战斗结束（奖励/失败已结算完毕）
  const ctx = charCtx(state);
  if (ctx) charDef(state).hooks.onCombatEnd?.(ctx, result === "won");
}

/** 战斗胜利后领取卡牌候选（3 选 1）。推进节点由控制器完成（goNext） */
export function claimCardReward(state: SoloState, cardId: string): SoloActionResult {
  const c = state.combat;
  if (!c || c.phase !== "won" || !c.lastReward) return { ok: false };
  if (!SOLO_CARDS[cardId]) return { ok: false, reason: "无此卡" };
  // 加卡 + 首领额外属性点
  addCardsToDeck(state, cardId);
  if (c.lastReward.attrPoint > 0) {
    state.player.pendingAttrPoints += c.lastReward.attrPoint;
  }
  c.lastReward.claimedCard = cardId; // 保留奖励信息供 UI 显示，标记已领
  // 通关判定：当前章最后一个节点 + 已是最后一章（章间推进由 advanceNode 处理）
  if (
    state.nodeIndex >= state.mapNodes.length - 1 &&
    state.chapter >= SOLO_CHAPTERS.length
  ) {
    state.victory = true;
    state.gameOver = true;
  }
  return { ok: true };
}

function addCardsToDeck(state: SoloState, cardId: string): void {
  state.player.deck[cardId] = (state.player.deck[cardId] || 0) + 1;
}
