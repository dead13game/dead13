// 单机角色插件测试 — 注册表 + 5 角色（玛薇卡回归 / 薇斯纳 / 钟离 / 雷电将军 / 纳西妲）
// 覆盖：注册表完整性、初始牌组与 charState 初值、连击倍率、护盾半点累计、麻痹注入、奇偶奖励。

import { describe, it, expect } from "vitest";
import {
  DEFAULT_CHAR_ID,
  SOLO_CARDS,
  SOLO_CHARACTERS,
  SOLO_CHAR_IDS,
  getSoloChar,
  getSoloCharOrDefault,
} from "./soloConstants.js";
import { createSoloState, applyAttrPoints, deserializeSolo, gainExp, serializeSolo } from "./solo.js";
import {
  endTurn,
  enemyAnnounce,
  pickPoker,
  playCard,
  startCombat,
  startEnemyTurn,
} from "./soloCombat.js";
import type { Card } from "../../game/types.js";
import type { SoloCharCtx, SoloCharDef } from "./soloCharacters/types.js";
import type { CardAgg, SoloState } from "./types.js";

const ENEMY = "jie_toushou";

/** 造一场「已进入出牌阶段」的战斗：干净手牌 / 充足行动力 / 敌方 100 HP 无盾 */
function battleFor(charId: number): SoloState {
  const s = createSoloState(charId);
  s.player.deck = { mengji: 30, gedang: 10 };
  startCombat(s, ENEMY);
  pickPoker(s, 0, 1, 2);
  const c = s.combat!;
  c.playerHand = {};
  c.playerGrave = {};
  c.actionPoints = 30;
  c.enemyHp = 100;
  c.enemyMaxHp = 100;
  c.enemyShield = 0;
  return s;
}

/** 角色钩子上下文（直接调钩子的用例用） */
function ctxOf(s: SoloState): SoloCharCtx {
  return { combat: s.combat!, player: s.player, state: s };
}

/** 结束玩家回合，并让敌方「无牌可出」直接结束敌方回合（含感电结算） */
function enemyPass(s: SoloState): void {
  const c = s.combat!;
  startEnemyTurn(s);
  c.enemyActionPoints = 0;
  c.enemyHand = {};
  enemyAnnounce(s);
}

/** 完整一回合：选扑克（若在选牌阶段）→ 敌方空过 */
function fullRound(s: SoloState): void {
  if (s.combat!.phase === "pick-poker") pickPoker(s, 0, 1, 2);
  enemyPass(s);
}

/** 已知点数的扑克牌（用于精确断言敌方行动力） */
function pokerCard(value: number): Card {
  return { id: "poker", value, faceUp: true };
}

describe("单机角色注册表", () => {
  it("SOLO_CHAR_IDS 顺序为 [6, 16, 2, 3, 4]，注册表 5 人且 id 可反查", () => {
    expect(SOLO_CHAR_IDS).toEqual([6, 16, 2, 3, 4]);
    expect(Object.keys(SOLO_CHARACTERS).map(Number).sort((a, b) => a - b)).toEqual([
      2, 3, 4, 6, 16,
    ]);
    for (const id of SOLO_CHAR_IDS) {
      const def = getSoloChar(id);
      expect(def).toBeDefined();
      expect(def!.id).toBe(id);
    }
  });

  it("默认角色为玛薇卡（6）；未注册 id 回落到默认，getSoloChar 返回 undefined", () => {
    expect(DEFAULT_CHAR_ID).toBe(6);
    expect(getSoloCharOrDefault(DEFAULT_CHAR_ID).id).toBe(6);
    expect(getSoloCharOrDefault(16).id).toBe(16);
    expect(getSoloCharOrDefault(999).id).toBe(6);
    expect(getSoloChar(999)).toBeUndefined();
  });

  it("每个角色的 name / title 正确", () => {
    const meta: Record<number, [string, string]> = {
      6: ["玛薇卡", "火神"],
      16: ["薇斯纳", "连击"],
      2: ["钟离", "岩神"],
      3: ["雷电将军", "雷神"],
      4: ["纳西妲", "草神"],
    };
    for (const [id, [name, title]] of Object.entries(meta)) {
      const def = getSoloChar(Number(id))!;
      expect(def.name).toBe(name);
      expect(def.title).toBe(title);
    }
  });

  it("每个角色 startDeck 里的卡 id 都在卡池里，张数为正", () => {
    for (const id of SOLO_CHAR_IDS) {
      const deck = getSoloChar(id)!.startDeck;
      const kinds = Object.keys(deck);
      expect(kinds.length).toBeGreaterThan(0);
      for (const cardId of kinds) {
        expect(SOLO_CARDS[cardId]).toBeDefined();
        expect(deck[cardId]).toBeGreaterThan(0);
      }
    }
  });
});

describe("新建局的角色初始化", () => {
  const expected: Record<number, { deck: CardAgg; schema: Record<string, number> }> = {
    6: { deck: { mengji: 2, zhongji: 1, gedang: 1 }, schema: { spirit: 0 } },
    16: { deck: { mengji: 2, lianji: 1, pojia: 1 }, schema: { combo: 0 } },
    2: { deck: { gedang: 2, tiebi: 1, mengji: 1 }, schema: { defCarry: 0 } },
    3: { deck: { aoshu: 2, gandian: 1, gedang: 1 }, schema: { paralysis: 0 } },
    4: { deck: { mengji: 1, aoshu: 1, gedang: 1, jici: 1 }, schema: { lastParity: -1 } },
  };

  it("player.charId / 初始卡组 / charState 初值都正确", () => {
    for (const [rawId, want] of Object.entries(expected)) {
      const id = Number(rawId);
      const s = createSoloState(id);
      expect(s.player.charId).toBe(id);
      expect(s.player.deck).toEqual(want.deck);
      startCombat(s, ENEMY);
      expect(s.combat!.charState).toEqual(want.schema);
    }
  });

  it("charState 随存档保存（薇斯纳连击 / 钟离结转）", () => {
    const s = battleFor(16);
    s.combat!.charState.combo = 3;
    const raw = serializeSolo(s);

    const s2 = createSoloState(16);
    expect(deserializeSolo(s2, raw)).toBe(true);
    expect(s2.player.charId).toBe(16);
    expect(s2.combat!.charState.combo).toBe(3);
  });
});

describe("薇斯纳 · 连击", () => {
  it("同回合第 3 / 4 / 5 张攻击卡分别 ×1.5 / ×2 / ×3（猛击基础 5 伤）", () => {
    const s = battleFor(16);
    const c = s.combat!;
    c.playerHand = { mengji: 6 };
    c.actionPoints = 100;

    // n=1、2：×1 → 5 伤
    expect(playCard(s, "mengji", 1).ok).toBe(true);
    expect(c.enemyHp).toBe(95);
    expect(c.charState.combo).toBe(1);
    expect(playCard(s, "mengji", 1).ok).toBe(true);
    expect(c.enemyHp).toBe(90);
    expect(c.charState.combo).toBe(2);

    // n=3：floor(5 × 1.5) = 7
    expect(playCard(s, "mengji", 1).ok).toBe(true);
    expect(c.enemyHp).toBe(83);
    expect(c.charState.combo).toBe(3);

    // n=4：5 × 2 = 10
    expect(playCard(s, "mengji", 1).ok).toBe(true);
    expect(c.enemyHp).toBe(73);
    expect(c.charState.combo).toBe(4);

    // n=5、6：5 × 3 = 15
    expect(playCard(s, "mengji", 1).ok).toBe(true);
    expect(c.enemyHp).toBe(58);
    expect(c.charState.combo).toBe(5);
    expect(playCard(s, "mengji", 1).ok).toBe(true);
    expect(c.enemyHp).toBe(43);
    expect(c.charState.combo).toBe(6);
  });

  it("打一张防御卡后连击清零，下一张攻击卡回到 ×1", () => {
    const s = battleFor(16);
    const c = s.combat!;
    c.playerHand = { mengji: 3, gedang: 1 };
    c.actionPoints = 100;

    playCard(s, "mengji", 1);
    playCard(s, "mengji", 1);
    expect(c.charState.combo).toBe(2);
    expect(c.enemyHp).toBe(90);

    playCard(s, "gedang", 1); // 防御卡 → combo = 0
    expect(c.charState.combo).toBe(0);
    expect(c.playerShield).toBe(6); // 4 + 防御 2

    playCard(s, "mengji", 1); // n=1 → 不乘倍率
    expect(c.enemyHp).toBe(85);
    expect(c.charState.combo).toBe(1);
  });

  it("同名牌一次打 N 张只算 1 次连击", () => {
    const s = battleFor(16);
    const c = s.combat!;
    c.playerHand = { mengji: 3 };
    c.actionPoints = 100;
    playCard(s, "mengji", 2); // 2 张 = 1 次出牌，各 5 伤
    expect(c.enemyHp).toBe(90);
    expect(c.charState.combo).toBe(1);
  });

  it("modifyCardEffect 只在 n>1 时返回 dmgMul", () => {
    const s = battleFor(16);
    const c = s.combat!;
    const ctx = ctxOf(s);
    const hook = getSoloChar(16)!.hooks.modifyCardEffect!;
    c.charState.combo = 0;
    expect(hook(ctx, SOLO_CARDS.mengji)).toBeUndefined();
    c.charState.combo = 2; // 下一张是第 3 张
    const modified = hook(ctx, SOLO_CARDS.mengji);
    expect(modified?.dmgMul).toBe(1.5);
    c.charState.combo = 4;
    expect(hook(ctx, SOLO_CARDS.mengji)?.dmgMul).toBe(3);
  });

  it("新回合开始连击清零", () => {
    const s = battleFor(16);
    const c = s.combat!;
    c.playerHand = { mengji: 2 };
    c.actionPoints = 100;
    playCard(s, "mengji", 1);
    playCard(s, "mengji", 1);
    expect(c.charState.combo).toBe(2);
    fullRound(s);
    expect(c.charState.combo).toBe(0);
  });
});

describe("钟离 · 岩之护佑（护盾半点累计）", () => {
  it("单次 1 盾 → 1（结转 1）；连续两次 1 盾 → 1 + 2 = 3", () => {
    const s = battleFor(2);
    const c = s.combat!;
    const hook = getSoloChar(2)!.hooks.modifyShieldGain!;
    const ctx = ctxOf(s);

    c.charState.defCarry = 0;
    expect(hook(ctx, 1)).toBe(1);
    expect(c.charState.defCarry).toBe(1); // 3 % 2
    expect(hook(ctx, 1)).toBe(2); // (3 + 1) / 2 = 2
    expect(c.charState.defCarry).toBe(0);
  });

  it("单次 2 盾 → 3；单次 3 盾 → 4（结转 1）", () => {
    const s = battleFor(2);
    const c = s.combat!;
    const hook = getSoloChar(2)!.hooks.modifyShieldGain!;
    const ctx = ctxOf(s);

    c.charState.defCarry = 0;
    expect(hook(ctx, 2)).toBe(3); // 6 / 2
    expect(c.charState.defCarry).toBe(0);
    expect(hook(ctx, 3)).toBe(4); // 9 / 2 = 4，余 1
    expect(c.charState.defCarry).toBe(1);
  });

  it("defCarry 跨回合保留：反击（5 盾 → +7，结转 1）→ 下回合格挡（6 盾 → +9）", () => {
    const s = battleFor(2);
    const c = s.combat!;
    c.playerHand = { fanji: 1, gedang: 1 };
    c.actionPoints = 30;

    // 反击：护盾 3 + 防御 2 = 5 → floor(5×3 / 2) = 7，结转 1
    expect(playCard(s, "fanji", 1).ok).toBe(true);
    expect(c.playerShield).toBe(7);
    expect(c.charState.defCarry).toBe(1);

    fullRound(s); // 跨回合：charState 不随回合重置
    expect(c.charState.defCarry).toBe(1);
    pickPoker(s, 0, 1, 2); // 回到出牌阶段
    c.actionPoints = 30;

    // 格挡：护盾 4 + 防御 2 = 6 → floor((6×3 + 1) / 2) = 9
    expect(playCard(s, "gedang", 1).ok).toBe(true);
    expect(c.playerShield).toBe(16);
    expect(c.charState.defCarry).toBe(1);
  });
});

describe("雷电将军 · 麻痹", () => {
  it("每次感电结算 paralysis +2（层数不放大）", () => {
    const s = battleFor(3);
    const c = s.combat!;
    const hook = getSoloChar(3)!.hooks.onShockTick!;
    const ctx = ctxOf(s);
    c.charState.paralysis = 0;
    hook(ctx, 7);
    expect(c.charState.paralysis).toBe(2);
    hook(ctx, 2);
    expect(c.charState.paralysis).toBe(4);
  });

  it("感电结算后到下个玩家回合注入 enemyNextActionDrain，并清零 paralysis", () => {
    const s = battleFor(3);
    const c = s.combat!;
    c.enemyShock = 3;
    c.charState.paralysis = 0;

    fullRound(s); // 敌方回合末：感电 3 层 → 3 伤 + 麻痹 2 → 玩家回合开始注入

    expect(c.enemyHp).toBe(97); // 3 层感电伤害
    expect(c.charState.paralysis).toBe(0); // 已注入并清零
    expect(c.enemyNextActionDrain).toBe(2); // 下次敌方行动力 -2
    expect(c.charState.paralysis).toBe(0);
  });

  it("下个敌方回合行动力真的 -2（已知扑克：10 → 8）", () => {
    const s = battleFor(3);
    const c = s.combat!;
    c.enemyShock = 3;
    fullRound(s); // 注入 drain = 2，回到玩家选牌阶段

    pickPoker(s, 0, 1, 2);
    c.pokerDeck = [pokerCard(5), pokerCard(5), pokerCard(5)];
    endTurn(s); // 敌方回合开始：ap = 5 + 5 - 2
    expect(c.enemyActionPoints).toBe(8);
  });

  it("多回合累积：每回合各注入一次 2，不会把上回合的 drain 叠加到 4", () => {
    const s = battleFor(3);
    const c = s.combat!;
    c.enemyShock = 3;

    fullRound(s);
    expect(c.enemyNextActionDrain).toBe(2);
    expect(c.enemyShock).toBe(2); // 3 层结算后 -1

    // 走完第二回合（敌方空过 → 感电 2 层再结算 → 注入 2）
    pickPoker(s, 0, 1, 2);
    endTurn(s);
    c.enemyActionPoints = 0;
    c.enemyHand = {};
    enemyAnnounce(s);

    expect(c.enemyHp).toBe(95); // 3 + 2 层感电伤害
    expect(c.charState.paralysis).toBe(0);
    expect(c.enemyNextActionDrain).toBe(2); // 覆盖而不是 4
  });
});

describe("纳西妲 · 奇偶", () => {
  it("3 费 → 4 费一组：下回合行动力 +6", () => {
    const s = battleFor(4);
    const c = s.combat!;
    c.playerHand = { jici: 1, gedang: 1 };
    playCard(s, "jici", 1); // 3 费
    expect(c.charState.lastParity).toBe(1);
    expect(c.nextTurnApBonus).toBe(0);
    playCard(s, "gedang", 1); // 4 费
    expect(c.charState.lastParity).toBe(0);
    expect(c.nextTurnApBonus).toBe(6);
  });

  it("3 → 4 → 5 → 6 为两组：+12", () => {
    const s = battleFor(4);
    const c = s.combat!;
    c.playerHand = { jici: 1, gedang: 1, aoshu: 1, zhanji: 1 };
    playCard(s, "jici", 1); // 3
    playCard(s, "gedang", 1); // 4 → 第一组 +6
    expect(c.nextTurnApBonus).toBe(6);
    playCard(s, "aoshu", 1); // 5（偶 → 奇，不触发）
    expect(c.nextTurnApBonus).toBe(6);
    playCard(s, "zhanji", 1); // 6 → 第二组 +6
    expect(c.nextTurnApBonus).toBe(12);
  });

  it("4 → 3 → 4：偶数先出不计，只在 3 → 4 触发一次 +6", () => {
    const s = battleFor(4);
    const c = s.combat!;
    c.playerHand = { gedang: 2, jici: 1 };
    playCard(s, "gedang", 1); // 4，先手偶数不触发
    expect(c.nextTurnApBonus).toBe(0);
    playCard(s, "jici", 1); // 3（偶 → 奇，不触发）
    expect(c.nextTurnApBonus).toBe(0);
    playCard(s, "gedang", 1); // 4（奇 → 偶，触发）
    expect(c.nextTurnApBonus).toBe(6);
  });

  it("下回合 pickPoker 真的拿到 +6 行动力，且 lastParity 重置为 -1", () => {
    const s = battleFor(4);
    const c = s.combat!;
    c.playerHand = { jici: 1, gedang: 1 };
    playCard(s, "jici", 1);
    playCard(s, "gedang", 1);
    expect(c.nextTurnApBonus).toBe(6);

    fullRound(s); // 敌方空过 → 新玩家回合
    expect(c.charState.lastParity).toBe(-1); // onTurnStart 重置

    const poker = c.pendingPoker!;
    const r = pickPoker(s, 0, 1, 2);
    expect(r.ok).toBe(true);
    expect(r.actionPoints).toBe(poker[0].value + poker[1].value + 6);
    expect(c.nextTurnApBonus).toBe(0);
  });
});

describe("maxHpMod 不被升级 / 加点抹掉（回归）", () => {
  it("带 maxHpMod 的角色，升级与分配属性点后修正仍生效", () => {
    const FAKE_ID = 9902;
    const fake: SoloCharDef = {
      id: FAKE_ID,
      name: "测试角色",
      title: "测试",
      startDeck: { mengji: 1 },
      maxHpMod: -4,
      schema: {},
      hooks: {},
    };
    SOLO_CHARACTERS[FAKE_ID] = fake;
    try {
      const s = createSoloState(FAKE_ID);
      // 基础 20 + 防御 2×2 = 24，再 -4
      expect(s.player.maxHp).toBe(20);
      expect(s.player.hp).toBe(20);

      gainExp(s, 10); // 升到 2 级
      expect(s.player.maxHp).toBe(20);

      s.player.pendingAttrPoints = 2;
      expect(applyAttrPoints(s, "def", 1)).toBe(true);
      // 防御 3 → 20 + 6 - 4 = 22
      expect(s.player.maxHp).toBe(22);
    } finally {
      delete SOLO_CHARACTERS[FAKE_ID];
    }
  });
});
