// 命令层 · misc — 由 flow/commands.js 拆分而来（纯搬运，行为不变）
import { executeHolyWord } from "../../rules/artifacts.js";
import { resetAttackStreak } from "../../characters/helpers.js";
import type { Card, Ctx, GameState } from "../../types.js";

// ════════════════════════════════════════
//  圣言 / 取消
// ════════════════════════════════════════

export function holyWord(ctx: Ctx): boolean {
  const player = ctx.players.current();
  if (player) {
    resetAttackStreak(player);
    player.relations.consecutiveGambles = 0;
  }
  return executeHolyWord(ctx);
}

/**
 * 收集「已抽出但尚未结算」的牌。
 *
 * 同一张牌可能同时挂在兼容字段与 pending.data 上，按**对象身份**去重；
 * 例外：温迪双卡攻击的 pendingAttackCard 是 pendingVentiCards[0] 的展示副本
 * （`{...cards[0], value: total}`），不是新抽的牌 —— 有 pendingVentiCards 时
 * 以它为准，否则会把一张牌当两张放回牌库。
 */
export function pendingReleaseCards(state: GameState): Card[] {
  const out: Card[] = [];
  const push = (card: Card | null | undefined) => {
    if (card && !out.includes(card)) out.push(card);
  };
  const pushAll = (cards: Card[] | null | undefined) => {
    for (const card of cards ?? []) push(card);
  };

  if (state.pendingVentiCards?.length) pushAll(state.pendingVentiCards);
  else push(state.pendingAttackCard);
  pushAll(state.scryCards);
  pushAll(state.pendingGamble?.drawnCards);

  // 只挂在 pending.data 上的牌（如团战防御支援的 data.card）也不能丢
  const data = state.pending?.data as { card?: Card; cards?: Card[] } | null;
  push(data?.card);
  pushAll(data?.cards);

  return out;
}

/** 取消当前待决(替代 UI 直接改 step + 手清私有 flag,顺带修掉 KB-2) */
export function cancel(ctx: Ctx): boolean {
  const state = ctx.state;
  const player = ctx.players.current();
  if (player) resetAttackStreak(player);
  // 抽出来但未结算的牌回牌库；已进防御区/陷阱区的牌不动
  ctx.deck.putBack(pendingReleaseCards(state));
  state.pendingAttackCard = null;
  state.pendingVentiCards = null;
  state.pendingGamble = null;
  state.scryCards = null;
  ctx.clearPending();
  return true;
}
