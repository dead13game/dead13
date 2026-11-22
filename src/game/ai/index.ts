import { PHASE } from "../core/constants.js";
import { getCharData } from "../characters/index.js";
import { alivePlayers } from "../core/player.js";
import type { AiViewPlayer, AiViewState, Card } from "../types.js";
import {
  decideEasyTop,
  decideEasyTarget,
  decideEasyGamble,
  decideEasyNahida,
  decideEasyLiniya,
  decideEasyCaiyueang,
} from "./easy.js";
import {
  decideSkilledTop,
  decideSkilledTarget,
  decideSkilledGamble,
  decideSkilledNahida,
  decideSkilledLiniya,
  decideSkilledCaiyueang,
  scoreSkillSkilled,
} from "./skilled.js";
import {
  decideHellTop,
  decideHellTarget,
  decideHellGamble,
  decideHellNahida,
} from "./hell.js";

// ════════════════════════════════════════════════════════════
//  共享工具函数（所有难度共用）
// ════════════════════════════════════════════════════════════

/** 目标选择的上下文:action 来自 UI 当前步骤,characterId 只在技能步骤使用 */
export interface AiTargetContext {
  action?: string;
  /**
   * 角色标识。宽成 `number | string` 是**如实反映现状**:
   * UI 侧的 `skillTagOf` 一直往里塞技能标签字符串(P6a 起的错位),
   * AI 内部按数字比较 → 恒落 `"attack"` 分支。放宽类型只是承认既有行为,
   * 不改变任何运行时取值(要真修得改 UI 传值,那会改变 AI 选目标行为)。
   */
  characterId?: number | string;
}

export function getDifficulty(player: AiViewPlayer): string {
  return player?.aiDifficulty || "easy";
}

export function currentAiPlayer(state: AiViewState): AiViewPlayer {
  return state.players[state.currentPlayerIndex];
}

export function avgDeckValue(state: AiViewState): number {
  if (state.deck.length > 0) {
    const sum = state.deck.reduce((s, c) => s + c.value, 0);
    return sum / state.deck.length;
  }
  return 7;
}

export function extraAttackBonus(
  state: AiViewState,
  player: AiViewPlayer,
): number {
  let b = 0;
  if (state.currentWeather === "sun") b += 2;
  if (player.characterId === 7 && player.moonPhase === 0) b += 4; // 哥伦比娅弦月
  if (player.characterId === 6) b += player.fightingSpirit; // 玛薇卡
  if (
    player.relations.allyIndex !== null &&
    player.relations.allianceTurns > 0 &&
    player.relations.betrayalPenalty <= 0
  )
    b += 2;
  return b;
}

export function getGambleDrawCount(
  state: AiViewState,
  player: AiViewPlayer,
): number {
  let count = 2;
  if (state.currentWeather === "wind") count += 1;
  if (player.characterId === 7 && player.moonPhase === 2) count += 1; // 哥伦比娅新月
  return count;
}

export function getNextAliveIndex(
  state: AiViewState,
  currentIdx: number,
): number {
  const sorted = [...state.players].sort((a, b) => a.index - b.index);
  const startIdx = sorted.findIndex((p) => p.index === currentIdx);
  for (let i = 1; i <= sorted.length; i++) {
    const next = sorted[(startIdx + i) % sorted.length];
    if (next.alive) return next.index;
  }
  return currentIdx;
}

export function canAttackAi(state: AiViewState): boolean {
  // 与 attack.ts 的门槛同一口径：所有模式（经典/世界杯/联赛/团战）都按阶段判定。
  // 旧实现用 round>=4 兜底，T-1 后第 4 回合仍是 PEACE，AI 会尝试攻击被拒。
  return state.phase !== PHASE.PEACE;
}

/**
 * 上下文映射（decideTarget 用）
 */
export function mapContext(
  context: AiTargetContext | null | undefined,
): string {
  if (!context) return "attack";
  const { action, characterId } = context;
  if (action === "attack") return "attack";
  if (action === "ally") return "ally";
  if (action === "skill") {
    if (characterId === 3) return "skillRaiden"; // 雷神
    if (characterId === 5) return "skillFurina"; // 芙宁娜
    if (characterId === 8) return "skillFenjin"; // 风堇
    if (characterId === 10) return "skillAimiliya"; // 爱蜜莉雅
    if (characterId === 9) return "skillLiniya"; // 莉奈娅
    return "attack";
  }
  return "attack";
}

// ════════════════════════════════════════════════════════════
//  公共 API（7个导出函数）
// ════════════════════════════════════════════════════════════

/** 判断玩家是否为 AI */
export function isAiPlayer(player: AiViewPlayer): boolean {
  return !!player.isAI;
}

/** 顶层决策：选择行动（攻击/防御/赌命/技能） */
export function decideTopAction(state: AiViewState): {
  action: string;
  reason: string;
} {
  const player = currentAiPlayer(state);
  const diff = getDifficulty(player);

  if (diff === "skilled") return decideSkilledTop(state, player);
  if (diff === "hell") return decideHellTop(state, player);
  return decideEasyTop(state, player);
}

/** 选择目标 */
export function decideTarget(
  state: AiViewState,
  context: AiTargetContext | null | undefined,
): { targetIndex: number; reason: string } {
  const player = currentAiPlayer(state);
  const diff = getDifficulty(player);
  const ctx = mapContext(context);

  if (diff === "skilled") return decideSkilledTarget(state, player, ctx);
  if (diff === "hell") return decideHellTarget(state, player, ctx);
  return decideEasyTarget(state, player);
}

/** 赌命选牌（陷阱 + 诱饵） */
export function decideGamblePick(
  state: AiViewState,
  drawnCards: Card[],
): { trapIdx: number; baitIdx: number; reason: string } {
  const player = currentAiPlayer(state);
  const diff = getDifficulty(player);

  if (diff === "skilled") return decideSkilledGamble(state, player, drawnCards);
  if (diff === "hell") return decideHellGamble(state, player, drawnCards);
  return decideEasyGamble(state, player, drawnCards);
}

/** 纳西妲占卜牌排序 */
export function decideNahidaOrder(
  state: AiViewState,
  scryCards: Card[],
): number[] {
  const player = currentAiPlayer(state);
  const diff = getDifficulty(player);

  if (diff === "skilled") return decideSkilledNahida(state, player, scryCards);
  if (diff === "hell") return decideHellNahida(state, player, scryCards);
  return decideEasyNahida(state, player, scryCards);
}

/** 莉奈娅子技能 + 目标选择 */
export function decideLiniyaChoice(state: AiViewState): {
  subSkill: number;
  targetIndex: number;
  reason: string;
} {
  const player = currentAiPlayer(state);
  const diff = getDifficulty(player);

  if (diff === "skilled" || diff === "hell")
    return decideSkilledLiniya(state, player);
  return decideEasyLiniya(state, player);
}

/** 菜月昴存档/读档选择 */
export function decideCaiyueangChoice(state: AiViewState): {
  choice: string;
  reason: string;
} {
  const player = currentAiPlayer(state);
  const diff = getDifficulty(player);

  if (diff === "skilled" || diff === "hell")
    return decideSkilledCaiyueang(state, player);
  return decideEasyCaiyueang(state, player);
}
