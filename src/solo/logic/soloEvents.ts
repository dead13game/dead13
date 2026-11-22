// 单机事件 — 文本 / 选项 / 扑克检定 / 事件池
// 纯逻辑层，零依赖（设计文档 §6.2）
//
// 12 个事件按 3 章分池（每章 4 个）：EVENT_POOL + rollEventForChapter 负责抽池，
// state.usedEvents 记录本局已抽过的事件 id（同章内不重复，池抽空后保底返回首个事件）。
// 玩家界面不显示 DC：checkHint / checkSuccessRate 把「DC - 属性」换算成「需 N 点以上」。

import { createFullDeck, shuffleDeck, drawCards } from "../../game/core/cards.js";
import { LOG_TYPE } from "../../game/gameLogger.js";
import { addGold, healPlayer, removeRandomCard, addCards } from "./solo.js";
import { SOLO_CARDS, CARD_RARITY } from "./soloConstants.js";
import type {
  SoloAttrKey,
  SoloCard,
  SoloCheckResult,
  SoloEventDef,
  SoloEventEffect,
  SoloEventOption,
  SoloEventResult,
  SoloState,
} from "./types.js";

/** 属性名（检定提示用） */
const ATTR_LABELS: Record<SoloAttrKey, string> = {
  str: "力量",
  mag: "法力",
  def: "防御",
};

/** 单次检定的点数范围（标准 52 张：4 花色 × 13 点） */
const DIE_FACES = 13;

/**
 * 事件定义：
 * options[].type: 'fixed' 直接生效 | 'check' 扑克检定
 * check 项: attr(str/mag/def) + dc；success/fail 为各自结果
 * 结果字段: gold(±) / hp(±) / removeRandom(N) / addRareCard(N) / addCard(cardId) /
 *           attrPoint(N) / addRandomCard({count,rarity}) / addCardByType({count,type}) / healFull
 * 文本约束：text / desc 不出现 DC，检定只写「比力气」「砍价」这类描述。
 */
export const SOLO_EVENTS: Record<string, SoloEventDef> = {
  // ── 第 1 章 ────────────────────────────────────────────────
  hunter: {
    id: "hunter",
    chapter: 1,
    title: "岔路猎手",
    desc: "一名猎手横在岔路上，弩没上弦，眼神却不让路。「要么付过路费，要么跟我比划比划。」",
    options: [
      {
        text: "付 10 金币",
        type: "fixed",
        gold: -10,
        note: "交钱过路，安稳上路",
      },
      {
        text: "跟他比力气",
        type: "check",
        attr: "str",
        dc: 12,
        success: { gold: 5, note: "你把他按在地上，他还倒贴 5 金" },
        fail: { hp: -5, note: "被他一肘顶开，扣 5 HP" },
      },
      {
        text: "绕远路",
        type: "fixed",
        removeRandom: 1,
        note: "绕路费鞋，还丢了一张卡",
      },
    ],
  },
  merchant: {
    id: "merchant",
    chapter: 1,
    title: "神秘商人",
    desc: "黑市商人掀开斗篷，露出一张泛着微光的卡。「价钱好说——只要你出得起。」",
    options: [
      {
        text: "花 25 金币买下",
        type: "fixed",
        addRareCard: 1,
        gold: -25,
        note: "25 金换一张稀有卡",
      },
      {
        text: "砍价",
        type: "check",
        attr: "mag",
        dc: 13,
        success: { addRareCard: 1, gold: -15, note: "磨到 15 金成交" },
        fail: { addRareCard: 1, gold: -25, note: "谈崩了，原价 25 金" },
      },
      {
        text: "谢绝，收下他的『诚意』",
        type: "fixed",
        gold: 5,
        note: "他塞来 5 金封口费",
      },
    ],
  },
  duzhuo: {
    id: "duzhuo",
    chapter: 1,
    title: "断指赌桌",
    desc: "桌上摊着三张扣着的牌，庄家缺了两根手指。「押多少？赢了翻倍，输了也翻倍。」",
    options: [
      {
        text: "押 15 金币赌一把",
        type: "check",
        attr: "str",
        dc: 11,
        success: { gold: 35, note: "翻倍！净赚 35 金" },
        fail: { gold: -15, note: "输了 15 金" },
      },
      {
        text: "只看不赌",
        type: "fixed",
        gold: 3,
        note: "庄家赏了 3 金茶水钱",
      },
      {
        text: "买下庄家的旧牌",
        type: "fixed",
        gold: -5,
        addCardByType: { count: 1, type: "physical" },
        note: "5 金买了一张旧牌",
      },
    ],
  },
  wuqi: {
    id: "wuqi",
    chapter: 1,
    title: "旧武器摊",
    desc: "摊上堆着卷刃的刀和生锈的甲，老板正擦一柄还算完整的剑。「挑一件？还是拿你身上的换？」",
    options: [
      {
        text: "花 20 金币挑一件",
        type: "fixed",
        gold: -20,
        addCardByType: { count: 1, type: "physical" },
        note: "20 金换一件像样的武器",
      },
      {
        text: "跟老板扳手腕",
        type: "check",
        attr: "str",
        dc: 11,
        success: {
          addCardByType: { count: 1, type: "physical" },
          note: "赢了他，白拿一件武器",
        },
        fail: { hp: -5, note: "手腕被压得生疼，扣 5 HP" },
      },
      {
        text: "拿自己的卡换 8 金币",
        type: "fixed",
        removeRandom: 1,
        gold: 8,
        note: "抵掉一张卡，换 8 金",
      },
    ],
  },

  // ── 第 2 章 ────────────────────────────────────────────────
  quanshi: {
    id: "quanshi",
    chapter: 2,
    title: "护院拳师",
    desc: "拳师堵在院门口，指节全是老茧。「想过去？打赢我，或者给钱。」",
    options: [
      {
        text: "付 20 金币",
        type: "fixed",
        gold: -20,
        note: "花钱买路",
      },
      {
        text: "接他一拳",
        type: "check",
        attr: "str",
        dc: 14,
        success: { addRareCard: 1, note: "他认了，还送你一张稀有卡" },
        fail: { hp: -8, note: "这一拳扎实，扣 8 HP" },
      },
      {
        text: "帮他把院子收拾了",
        type: "fixed",
        hp: -6,
        attrPoint: 1,
        note: "干了半天活，累掉 6 HP，换来 1 属性点",
      },
    ],
  },
  midi: {
    id: "midi",
    chapter: 2,
    title: "密探交易",
    desc: "兜帽下的人递来一张纸条。「教会据点的巡逻表。要，还是不要？」",
    options: [
      {
        text: "付 30 金币",
        type: "fixed",
        gold: -30,
        addRandomCard: { count: 2, rarity: "common" },
        note: "30 金换来两张普通卡",
      },
      {
        text: "套他的话",
        type: "check",
        attr: "mag",
        dc: 13,
        success: { addRareCard: 1, note: "他多说漏了一张稀有卡" },
        fail: { gold: -25, note: "他反手讹了 25 金" },
      },
      {
        text: "不接这张纸条",
        type: "fixed",
        gold: 5,
        note: "他留下 5 金封口费走了",
      },
    ],
  },
  shangbing: {
    id: "shangbing",
    chapter: 2,
    title: "伤兵营地",
    desc: "几个受伤的刀客蜷在墙根，看见你，眼睛亮了一下。",
    options: [
      {
        text: "替他们包扎",
        type: "fixed",
        hp: -6,
        attrPoint: 1,
        note: "忙到脱力，扣 6 HP，换来 1 属性点",
      },
      {
        text: "指挥他们撤到安全处",
        type: "check",
        attr: "def",
        dc: 13,
        success: { attrPoint: 1, note: "撤得干净，你学到 1 属性点" },
        fail: { hp: -10, note: "被追兵咬上，扣 10 HP" },
      },
      {
        text: "搜走他们剩下的钱",
        type: "fixed",
        gold: 20,
        removeRandom: 1,
        note: "搜出 20 金，走时丢了一张卡",
      },
    ],
  },
  dangpu: {
    id: "dangpu",
    chapter: 2,
    title: "当铺",
    desc: "掌柜把算盘拨得飞快。「押点什么？还是赎点什么？」",
    options: [
      {
        text: "押一张卡换 25 金币",
        type: "fixed",
        removeRandom: 1,
        gold: 25,
        note: "一张卡换了 25 金",
      },
      {
        text: "跟他谈价",
        type: "check",
        attr: "mag",
        dc: 14,
        success: { removeRandom: 2, gold: 60, note: "谈成了，2 张卡换 60 金" },
        fail: { removeRandom: 1, gold: 15, note: "被压价，1 张卡只换 15 金" },
      },
      {
        text: "赎回一张稀有卡",
        type: "fixed",
        gold: -25,
        addRareCard: 1,
        note: "25 金赎回一张稀有卡",
      },
    ],
  },

  // ── 第 3 章 ────────────────────────────────────────────────
  shoumen: {
    id: "shoumen",
    chapter: 3,
    title: "高塔守门人",
    desc: "守门人把长枪横在阶前，枪尖上还挂着干涸的血。「上去的人，没几个下来过。」",
    options: [
      {
        text: "付 40 金币",
        type: "fixed",
        gold: -40,
        note: "交了 40 金过路钱",
      },
      {
        text: "让他掂量掂量你",
        type: "check",
        attr: "def",
        dc: 15,
        success: { attrPoint: 1, note: "他让开半步，你摸清了门道：1 属性点" },
        fail: { hp: -10, note: "枪杆扫在肋骨上，扣 10 HP" },
      },
      {
        text: "硬闯",
        type: "fixed",
        hp: -12,
        removeRandom: 1,
        note: "闯过去了，但挂了彩、丢了一张卡",
      },
    ],
  },
  paimai: {
    id: "paimai",
    chapter: 3,
    title: "黑市拍卖",
    desc: "台上一张卡被布盖着，出价的声音压得很低。「最后一件，也是最好的一件。」",
    options: [
      {
        text: "出价 60 金币",
        type: "fixed",
        gold: -60,
        addRandomCard: { count: 1, rarity: "legend" },
        note: "60 金拍下一张传说卡",
      },
      {
        text: "跟人对着喊价",
        type: "check",
        attr: "mag",
        dc: 16,
        success: {
          addRandomCard: { count: 1, rarity: "legend" },
          gold: -30,
          note: "压住场子，30 金拿下传说卡",
        },
        fail: {
          addRandomCard: { count: 1, rarity: "legend" },
          gold: -60,
          note: "被抬到 60 金才拿下",
        },
      },
      {
        text: "放弃，收下流拍的辛苦费",
        type: "fixed",
        gold: 15,
        note: "拿到 15 金辛苦费",
      },
    ],
  },
  choujia: {
    id: "choujia",
    chapter: 3,
    title: "旧日仇家",
    desc: "巷子尽头站着一个人，你认得那张脸——至少你以为你认得。",
    options: [
      {
        text: "动手",
        type: "fixed",
        hp: -10,
        attrPoint: 1,
        addRareCard: 1,
        note: "打完只剩半条命，但摸到 1 属性点与一张稀有卡",
      },
      {
        text: "把话说开",
        type: "check",
        attr: "def",
        dc: 15,
        success: { attrPoint: 1, note: "话说开了，你放下一点执念：1 属性点" },
        fail: { hp: -8, note: "话不投机，挨了一刀：扣 8 HP" },
      },
      {
        text: "转身离开",
        type: "fixed",
        removeRandom: 1,
        note: "走了，但心里空了一块——丢一张卡",
      },
    ],
  },
  jiu: {
    id: "jiu",
    chapter: 3,
    title: "最后一口酒",
    desc: "酒馆里只剩最后一坛。老板把它推到你面前，什么也没说。",
    options: [
      {
        text: "花 25 金币喝个痛快",
        type: "fixed",
        gold: -25,
        healFull: true,
        note: "25 金喝到饱，HP 回满",
      },
      {
        text: "请老板一起喝",
        type: "check",
        attr: "mag",
        dc: 15,
        success: { healFull: true, note: "聊得投缘，HP 回满" },
        fail: { hp: -5, note: "酒劲上头摔了一跤，扣 5 HP" },
      },
      {
        text: "把酒卖了换钱",
        type: "fixed",
        gold: 10,
        hp: -5,
        note: "换了 10 金，酒瘾犯得心疼：扣 5 HP",
      },
    ],
  },
};

// ---- 事件池（按章分池，同章内不重复）----------------------------

/** 每章 4 个事件 id（章内抽完即保底复用首个） */
export const EVENT_POOL: Record<1 | 2 | 3, string[]> = {
  1: ["hunter", "merchant", "duzhuo", "wuqi"],
  2: ["quanshi", "midi", "shangbing", "dangpu"],
  3: ["shoumen", "paimai", "choujia", "jiu"],
};

/** 章节号收窄（脏存档 / 越界回落到第 1 章池） */
function normalizeEventChapter(chapter: number): 1 | 2 | 3 {
  if (chapter === 2) return 2;
  if (chapter === 3) return 3;
  return 1;
}

/**
 * 从当前章池里排除本局已抽过的事件，随机取一个并记入 `state.usedEvents`。
 * 池被抽空时返回该章第一个事件（保底不崩，且不重复记入 usedEvents）。
 */
export function rollEventForChapter(state: SoloState): SoloEventDef {
  const pool = EVENT_POOL[normalizeEventChapter(state.chapter)];
  const available = pool.filter((id) => !state.usedEvents.includes(id));
  if (available.length === 0) return SOLO_EVENTS[pool[0]];
  const picked = available[Math.floor(Math.random() * available.length)];
  state.usedEvents.push(picked);
  return SOLO_EVENTS[picked];
}

// ---- 检定提示（玩家界面不显示 DC）------------------------------

/** 检定所需点数 = dc - 属性（点数范围 1-13） */
function checkNeed(state: SoloState, opt: SoloEventOption & { type: "check" }): number {
  return opt.dc - state.player.attrs[opt.attr];
}

/**
 * 检定提示文案：`力量 · 必定成功` / `力量 · 需 8 点以上` / `力量 · 几乎不可能`。
 * 非检定选项返回空串（UI 只给 check 选项加提示）。
 */
export function checkHint(state: SoloState, opt: SoloEventOption): string {
  if (opt.type !== "check") return "";
  const label = ATTR_LABELS[opt.attr] ?? opt.attr;
  const need = checkNeed(state, opt);
  if (need <= 1) return `${label} · 必定成功`;
  if (need > DIE_FACES) return `${label} · 几乎不可能`;
  return `${label} · 需 ${need} 点以上`;
}

/**
 * 检定成功率（0-1）：k = 14 - need 为单次成功的点数个数，
 * ♥ 失败重抽一次（标准 52 张 → ♥ 概率 1/4，故第二次项 = (need-1)/52 × k/13）。
 */
export function checkSuccessRate(state: SoloState, opt: SoloEventOption): number {
  if (opt.type !== "check") return 0;
  const need = checkNeed(state, opt);
  if (need <= 1) return 1;
  if (need > DIE_FACES) return 0;
  const k = DIE_FACES + 1 - need;
  const p = k / DIE_FACES + ((need - 1) / (DIE_FACES * 4)) * (k / DIE_FACES);
  return Math.min(1, Math.max(0, p));
}

// ---- 检定额定 / 结算 ------------------------------------------

/**
 * 扑克检定：抽 1 张扑克（点数 1-13）+ 属性修正 vs DC；
 * ♥ 花色检定失败时可重抽 1 次（§3.1）。
 */
export function rollCheck(
  state: SoloState,
  attr: SoloAttrKey,
  dc: number,
): SoloCheckResult {
  const deck = shuffleDeck(createFullDeck(1));
  const card = drawCards(deck, 1).drawn[0];
  let total = card.value + state.player.attrs[attr];
  let rerolled = false;
  if (card.suit === "♥" && total < dc) {
    const second = drawCards(deck, 1).drawn[0];
    if (second) {
      total = second.value + state.player.attrs[attr];
      rerolled = true;
    }
  }
  return { success: total >= dc, total, card, rerolled };
}

/**
 * 事件发卡池：按 predicate 过滤，并排除「exclusive 且不属于当前角色」的卡
 * （角色专属卡只投给自己的角色，同 rollCardCandidatesFor 口径）。
 */
function eventCardPool(
  state: SoloState,
  predicate: (card: SoloCard) => boolean,
): string[] {
  const charId = state.player.charId;
  return Object.keys(SOLO_CARDS).filter((id) => {
    const card = SOLO_CARDS[id];
    if (card.exclusive !== undefined && card.exclusive !== charId) return false;
    return predicate(card);
  });
}

/** 从池里不重复随机取 count 张（池不足时返回全部） */
function drawRandomIds(pool: string[], count: number): string[] {
  const rest = [...pool];
  const picked: string[] = [];
  for (let i = 0; i < count && rest.length > 0; i++) {
    const idx = Math.floor(Math.random() * rest.length);
    picked.push(rest[idx]);
    rest.splice(idx, 1);
  }
  return picked;
}

/** 发卡 + 写 outcome.gainedCard（多张用逗号拼接，保持字段类型兼容） */
function grantCards(
  state: SoloState,
  cardIds: string[],
  outcome: SoloEventEffect,
): void {
  if (cardIds.length === 0) return;
  for (const id of cardIds) addCards(state, id, 1);
  outcome.gainedCard = cardIds.join(",");
}

/** 应用事件选项结果（含检定），返回结果摘要 */
export function applyEventOption(
  state: SoloState,
  eventId: string,
  optionIdx: number,
): SoloEventResult {
  const ev = SOLO_EVENTS[eventId];
  if (!ev || !ev.options[optionIdx]) return { ok: false };
  const opt = ev.options[optionIdx];

  // 结果对象一律做副本：结算时写入 removedCard / gainedCard / dead 等字段，
  // 若直接改事件定义（模块级单例）会把上一次的结果泄漏到下一局 / 下一个选项。
  let outcome: SoloEventEffect;
  let check: SoloCheckResult | null = null;
  if (opt.type === "check") {
    check = rollCheck(state, opt.attr, opt.dc);
    outcome = { ...(check.success ? opt.success : opt.fail) };
  } else {
    outcome = { ...opt };
  }

  // 应用效果
  if (outcome.gold) addGold(state, outcome.gold);
  if (outcome.hp) {
    if (outcome.hp < 0) {
      state.player.hp = Math.max(0, state.player.hp + outcome.hp);
    } else {
      healPlayer(state, outcome.hp);
    }
  }
  if (outcome.healFull) state.player.hp = state.player.maxHp;
  if (outcome.attrPoint) state.player.pendingAttrPoints += outcome.attrPoint;
  if (outcome.removeRandom) {
    const removed = removeRandomCard(state);
    outcome.removedCard = removed;
  }
  if (outcome.addRareCard) {
    // 稀有卡池按稀有度取（不再是 cost>=8 的近似），并排除非本角色的专属卡
    const rareIds = eventCardPool(state, (card) => CARD_RARITY[card.id] === "rare");
    const picked = rareIds[Math.floor(Math.random() * rareIds.length)];
    if (picked) addCards(state, picked, 1);
    outcome.gainedCard = picked;
  }
  if (outcome.addCard) {
    addCards(state, outcome.addCard, 1);
    outcome.gainedCard = outcome.addCard;
  }
  if (outcome.addRandomCard) {
    const { count, rarity } = outcome.addRandomCard;
    const pool = eventCardPool(state, (card) =>
      rarity === "mix" ? true : CARD_RARITY[card.id] === rarity,
    );
    grantCards(state, drawRandomIds(pool, count), outcome);
  }
  if (outcome.addCardByType) {
    const { count, type } = outcome.addCardByType;
    const pool = eventCardPool(state, (card) => card.type === type);
    grantCards(state, drawRandomIds(pool, count), outcome);
  }

  // 事件扣血致死判定
  if (state.player.hp <= 0) {
    state.player.hp = 0;
    state.gameOver = true;
    outcome.dead = true;
  }

  // 事件日志（含检定详情）
  state.devLog.info(LOG_TYPE.SOLO_EVENT, `事件：${ev.title} → ${opt.text}`, {
    eventId,
    optionIdx,
    check:
      check && opt.type === "check"
        ? {
            attr: opt.attr,
            dc: opt.dc,
            total: check.total,
            success: check.success,
            rerolled: check.rerolled,
            card: `${check.card.rank ?? ""}${check.card.suit ?? ""}`,
          }
        : null,
    outcome: {
      gold: outcome.gold || 0,
      hp: outcome.hp || 0,
      attrPoint: outcome.attrPoint || 0,
      healFull: outcome.healFull || false,
      removedCard: outcome.removedCard || null,
      gainedCard: outcome.gainedCard || null,
      dead: outcome.dead || false,
    },
    playerHp: state.player.hp,
    gold: state.player.gold,
  });

  return { ok: true, option: opt, check, outcome };
}
