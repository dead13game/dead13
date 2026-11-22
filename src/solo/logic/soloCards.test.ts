// 单机卡池（37 张）与卡牌效果字段 / 感电系统结算测试
// 覆盖：卡池结构、感电叠层与衰减、放电、ignoreShield、giveEnemyShield、荆棘、蓄力、磨刀、
//      死守、盾击、回旋刃、追击、过载、决意、雷铠、exclusive 投放过滤、新钩子。

import { describe, it, expect } from "vitest";
import { CARD_RARITY, SOLO_CARDS, SOLO_CHARACTERS } from "./soloConstants.js";
import {
  createSoloState,
  deserializeSolo,
  rollCardCandidates,
  rollCardCandidatesFor,
  serializeSolo,
  shopCatalog,
} from "./solo.js";
import {
  endTurn,
  enemyAnnounce,
  enemyResolve,
  pickPoker,
  playCard,
  previewPokerPick,
  startCombat,
  startEnemyTurn,
} from "./soloCombat.js";
import type { SoloCharDef } from "./soloCharacters/types.js";
import type { SoloPileCard, SoloState } from "./types.js";

/** 造一场「已进入出牌阶段」的战斗（扑克随机，这里只关心出牌结算） */
function battle(): SoloState {
  const s = createSoloState(6);
  s.player.deck = { mengji: 30, gedang: 10 };
  startCombat(s, "jie_toushou");
  pickPoker(s, 0, 1, 2);
  const c = s.combat!;
  c.playerHand = {};
  c.actionPoints = 30;
  return s;
}

/** 结束玩家回合，并让敌方「无牌可出」直接结束敌方回合（含感电结算） */
function enemyPass(s: SoloState): void {
  const c = s.combat!;
  startEnemyTurn(s);
  c.enemyActionPoints = 0;
  c.enemyHand = {};
  enemyAnnounce(s); // 无可出牌 → finishEnemyTurn
}

/** 完整一回合：选扑克 → 敌方空过 */
function fullRound(s: SoloState): void {
  if (s.combat!.phase === "pick-poker") pickPoker(s, 0, 1, 2);
  enemyPass(s);
}

describe("solo 卡池 37 张", () => {
  it("卡池共 38 条（37 在池 + 旧卡狂怒），稀有度 18/14/5", () => {
    const ids = Object.keys(SOLO_CARDS);
    expect(ids).toHaveLength(38);
    const poolIds = ids.filter((id) => id !== "kuangnu");
    expect(poolIds).toHaveLength(37);

    const byRarity: Record<string, number> = {};
    for (const id of poolIds) {
      const rarity = CARD_RARITY[id];
      byRarity[rarity] = (byRarity[rarity] || 0) + 1;
    }
    expect(byRarity.common).toBe(18);
    expect(byRarity.rare).toBe(14);
    expect(byRarity.legend).toBe(5);
    // 狂怒：common 但不在池
    expect(CARD_RARITY.kuangnu).toBe("common");
    expect(SOLO_CARDS.kuangnu.exclusive).toBe(6);
  });

  it("旧 13 张 id 保持不变，且卡定义 id 与键一致", () => {
    const legacy = [
      "mengji",
      "zhongji",
      "lianji",
      "pojia",
      "aoshu",
      "bingzhui",
      "zhiyu",
      "huogiu",
      "gedang",
      "huiqi",
      "tiebi",
      "kuangnu",
      "zhuanzhu",
    ];
    for (const id of legacy) expect(SOLO_CARDS[id]).toBeDefined();
    for (const [key, card] of Object.entries(SOLO_CARDS)) {
      expect(card.id).toBe(key);
      expect(CARD_RARITY[key]).toBeDefined();
    }
  });

  it("新效果字段写入卡定义（抽查）", () => {
    expect(SOLO_CARDS.leiji.ignoreShield).toBe(true);
    expect(SOLO_CARDS.zhudun.giveEnemyShield).toBe(5);
    expect(SOLO_CARDS.zhuiji.comboDiscount).toBe(3);
    expect(SOLO_CARDS.huixuanren.returnToHand).toBe(true);
    expect(SOLO_CARDS.huixuanren.costGrowth).toBe(2);
    expect(SOLO_CARDS.fanji.thorns).toBe(3);
    expect(SOLO_CARDS.dunji.shieldToDamage).toBe(0.5);
    expect(SOLO_CARDS.sishou.spendAllAp).toBe(true);
    expect(SOLO_CARDS.sishou.shieldFromAp).toBe(1.5);
    expect(SOLO_CARDS.gandian.shock).toBe(2);
    expect(SOLO_CARDS.fangdian.detonate).toBe(2);
    expect(SOLO_CARDS.leikai.shockOnHit).toBe(1);
    expect(SOLO_CARDS.xuli.nextAttackMul).toBe(1.5);
    expect(SOLO_CARDS.yaoping.healFlat).toBe(8);
    expect(SOLO_CARDS.modao.atkBonus).toBe(1);
    expect(SOLO_CARDS.guozai.apGain).toBe(6);
    expect(SOLO_CARDS.guozai.selfDamage).toBe(4);
    expect(SOLO_CARDS.jueyi.lowHpShield).toBe(8);
    expect(SOLO_CARDS.jueyi.lowHpAp).toBe(4);
  });
});

describe("感电系统", () => {
  it("感电叠层：每次 +N 层，伤害照常结算", () => {
    const s = battle();
    const c = s.combat!;
    c.enemyHp = 100;
    c.enemyShield = 0;
    c.playerHand = { gandian: 2 };
    playCard(s, "gandian", 1); // 2+法力2 = 4 伤害，感电 +2
    playCard(s, "gandian", 1); // 再 +2
    expect(c.enemyShock).toBe(4);
    expect(c.enemyHp).toBe(92);
  });

  it("敌方回合结束结算：扣等量 HP（不吃盾），层数 -1", () => {
    const s = battle();
    const c = s.combat!;
    c.enemyHp = 100;
    c.enemyShield = 0;
    c.playerHand = { gandian: 2 };
    playCard(s, "gandian", 1);
    playCard(s, "gandian", 1);
    const hpBefore = c.enemyHp; // 92
    const shieldBefore = c.enemyShield;

    fullRound(s); // 4 层 → -4 HP，剩 3 层
    expect(c.enemyHp).toBe(hpBefore - 4);
    expect(c.enemyShock).toBe(3);
    expect(c.enemyShield).toBe(shieldBefore); // 结算不吃盾

    fullRound(s); // 3 层 → -3 HP，剩 2 层
    expect(c.enemyHp).toBe(hpBefore - 7);
    expect(c.enemyShock).toBe(2);
  });

  it("感电层数为 0 时回合结束不结算", () => {
    const s = battle();
    const c = s.combat!;
    c.enemyHp = 100;
    c.enemyShock = 0;
    fullRound(s);
    expect(c.enemyHp).toBe(100);
    expect(c.enemyShock).toBe(0);
  });

  it("放电：立即造成 层数×N 伤害并清空层数（不吃盾）", () => {
    const s = battle();
    const c = s.combat!;
    c.enemyHp = 100;
    c.enemyShield = 10;
    c.enemyShock = 4;
    c.playerHand = { fangdian: 1 };
    const r = playCard(s, "fangdian", 1);
    expect(r.ok).toBe(true);
    expect(c.enemyHp).toBe(92); // 4 × 2
    expect(c.enemyShield).toBe(10); // 不吃盾
    expect(c.enemyShock).toBe(0); // 清空
  });

  it("放电在层数为 0 时只清空、不造成伤害", () => {
    const s = battle();
    const c = s.combat!;
    c.enemyHp = 100;
    c.enemyShock = 0;
    c.playerHand = { fangdian: 1 };
    playCard(s, "fangdian", 1);
    expect(c.enemyHp).toBe(100);
    expect(c.enemyShock).toBe(0);
  });
});

describe("破盾爆发 / 护盾反击", () => {
  it("雷击 ignoreShield：直接扣 HP，不减盾也不触发破盾钩子", () => {
    const s = battle();
    const c = s.combat!;
    c.enemyHp = 100;
    c.enemyShield = 10;
    c.playerHand = { leiji: 1 };
    playCard(s, "leiji", 1); // 4 + 法力2 = 6
    expect(c.enemyHp).toBe(94);
    expect(c.enemyShield).toBe(10);
    expect(c.charState.spirit ?? 0).toBe(0); // 没有破盾 → 玛薇卡不涨斗志
  });

  it("铸盾术 giveEnemyShield：先给敌方 5 盾，随后伤害被自己给的盾吸收", () => {
    const s = battle();
    const c = s.combat!;
    c.enemyHp = 100;
    c.enemyShield = 0;
    c.playerHand = { zhudun: 1 };
    playCard(s, "zhudun", 1); // 8 + 法力2 = 10 伤害，先给敌 5 盾
    expect(c.enemyHp).toBe(95); // 5 盾吸收 5，余 5 伤
    expect(c.enemyShield).toBe(0); // 盾被打空
  });

  it("破甲 armorPen：先穿透 N 点护盾，其余吃盾", () => {
    const s = battle();
    const c = s.combat!;
    c.enemyHp = 100;
    c.enemyShield = 4;
    c.playerHand = { suigu: 1 }; // base5 + 力量2 = 7，穿盾 3
    playCard(s, "suigu", 1);
    expect(c.enemyHp).toBe(97); // 3 点穿透直接伤 HP
    expect(c.enemyShield).toBe(0); // 余 4 伤吃光 4 盾
  });

  it("反击 thorns：多张叠加，玩家受击后反弹给敌方（不吃敌方盾）", () => {
    const s = battle();
    const c = s.combat!;
    c.enemyHp = 100;
    c.enemyShield = 4;
    c.playerHand = { fanji: 2 };
    playCard(s, "fanji", 1); // 盾 3+防御2 = 5，荆棘 3
    playCard(s, "fanji", 1); // 盾 +5，荆棘 3（叠加 → 6）
    expect(c.playerThorns).toBe(6);
    expect(c.playerShield).toBe(10);

    c.phase = "enemy-resolve";
    c.enemyPendingPlay = { cardId: "mengji", count: 1, cost: 5 };
    enemyResolve(s); // 敌方 3 伤：护盾吸收，荆棘反弹 6
    expect(c.playerShield).toBe(7);
    expect(c.enemyHp).toBe(94);
    expect(c.enemyShield).toBe(4); // 荆棘不吃敌方护盾
  });

  it("盾击 shieldToDamage：按当前护盾转伤，不消耗护盾、不吃敌方护盾", () => {
    const s = battle();
    const c = s.combat!;
    c.playerShield = 13;
    c.enemyHp = 100;
    c.enemyShield = 5;
    c.playerHand = { dunji: 1 };
    const apBefore = c.actionPoints;
    playCard(s, "dunji", 1);
    expect(c.enemyHp).toBe(94); // floor(13 × 0.5) = 6
    expect(c.playerShield).toBe(13); // 护盾不清空
    expect(c.enemyShield).toBe(5); // 不吃敌方护盾
    expect(c.actionPoints).toBe(apBefore - 8);
  });

  it("死守 spendAllAp：费用 = 全部行动力，护盾 = floor(AP×1.5) + 防御", () => {
    const s = battle();
    const c = s.combat!;
    c.playerHand = { sishou: 1 };
    c.actionPoints = 10;
    c.playerShield = 0;
    const r = playCard(s, "sishou", 1);
    expect(r.ok).toBe(true);
    expect(c.actionPoints).toBe(0); // 全部行动力被吃掉
    expect(c.playerShield).toBe(17); // floor(10 × 1.5) + 防御2
  });

  it("死守 spendAllAp：行动力为 0 时不可打出", () => {
    const s = battle();
    const c = s.combat!;
    c.playerHand = { sishou: 1 };
    c.actionPoints = 0;
    const r = playCard(s, "sishou", 1);
    expect(r.ok).toBe(false);
    expect(r.reason).toBe("行动力不足");
  });
});

describe("连段快攻 / 工具卡", () => {
  it("蓄力 nextAttackMul：下一张攻击卡 ×1.5（向下取整），用掉即失效", () => {
    const s = battle();
    const c = s.combat!;
    c.enemyHp = 100;
    c.playerHand = { xuli: 1, mengji: 2 };
    playCard(s, "xuli", 1);
    expect(c.nextAttackMul).toBe(1.5);
    playCard(s, "mengji", 1); // floor((3+力量2) × 1.5) = 7
    expect(c.enemyHp).toBe(93);
    expect(c.nextAttackMul).toBe(0); // 用掉清零
    playCard(s, "mengji", 1); // 回到 5 伤
    expect(c.enemyHp).toBe(88);
  });

  it("磨刀 atkBonus：叠加，回合结束清零", () => {
    const s = battle();
    const c = s.combat!;
    c.enemyHp = 100;
    c.playerHand = { modao: 2, mengji: 1 };
    playCard(s, "modao", 1);
    playCard(s, "modao", 1);
    expect(c.atkBonus).toBe(2);
    playCard(s, "mengji", 1); // 3 + 力量2 + 2 = 7
    expect(c.enemyHp).toBe(93);
    fullRound(s); // 新回合开始清零
    expect(c.atkBonus).toBe(0);
  });

  it("回旋刃 returnToHand：回手、不进坟场，本回合费用递增、新回合重置", () => {
    const s = battle();
    const c = s.combat!;
    c.enemyHp = 100;
    c.playerHand = { huixuanren: 1 };
    c.actionPoints = 30;

    playCard(s, "huixuanren", 1); // 费 2
    expect(c.actionPoints).toBe(28);
    expect(c.playerHand.huixuanren).toBe(1); // 回到手牌
    expect(c.playerGrave.huixuanren).toBeUndefined(); // 不进坟场
    expect(c.costGrowth.huixuanren).toBe(2);

    playCard(s, "huixuanren", 1); // 费 2+2 = 4
    expect(c.actionPoints).toBe(24);
    expect(c.costGrowth.huixuanren).toBe(4);

    playCard(s, "huixuanren", 1); // 费 2+4 = 6
    expect(c.actionPoints).toBe(18);
    expect(c.costGrowth.huixuanren).toBe(6);

    fullRound(s); // 回合结束清空递增
    expect(c.costGrowth).toEqual({});
  });

  it("追击 comboDiscount：本回合已出过攻击卡则减费（最低 0）", () => {
    const s = battle();
    const c = s.combat!;
    c.enemyHp = 100;
    c.playerHand = { zhuiji: 2 };
    c.actionPoints = 30;

    playCard(s, "zhuiji", 1); // 队列里没有攻击卡 → 全额 6
    expect(c.actionPoints).toBe(24);
    playCard(s, "zhuiji", 1); // 本回合已出过 physical → 6-3 = 3
    expect(c.actionPoints).toBe(21);
    expect(c.enemyHp).toBe(88); // 两张共 6+6 伤害
  });

  it("过载：立即 +6 行动力，自伤 4 但不致死（最低留 1 HP）", () => {
    const s = battle();
    const c = s.combat!;
    s.player.hp = 3;
    c.playerHand = { guozai: 1 };
    c.actionPoints = 30;
    const r = playCard(s, "guozai", 1);
    expect(r.ok).toBe(true);
    expect(c.actionPoints).toBe(34); // -2 费 +6
    expect(s.player.hp).toBe(1); // 4 伤打在 3 HP 上，留 1
    expect(s.gameOver).toBe(false);
  });

  it("决意：HP 低于半血生效（护盾 + 行动力），否则只吃费用", () => {
    const s = battle();
    const c = s.combat!;
    // 触发：maxHp 24 → HP 11 < 12
    s.player.hp = 11;
    c.playerShield = 0;
    c.playerHand = { jueyi: 1 };
    c.actionPoints = 20;
    expect(playCard(s, "jueyi", 1).ok).toBe(true);
    expect(c.playerShield).toBe(8);
    expect(c.actionPoints).toBe(19); // -5 +4

    // 不触发：HP 12 = 恰好一半（不低于）
    s.player.hp = 12;
    c.playerShield = 0;
    c.playerHand = { jueyi: 1 };
    c.actionPoints = 20;
    expect(playCard(s, "jueyi", 1).ok).toBe(true);
    expect(c.playerShield).toBe(0);
    expect(c.actionPoints).toBe(15); // 只吃 5 费
  });

  it("雷铠 shockOnHit：本回合每次受击敌方 +1 层感电", () => {
    const s = battle();
    const c = s.combat!;
    c.enemyHp = 100;
    c.enemyShield = 0;
    c.playerShield = 0;
    s.player.hp = 24;
    c.playerHand = { leikai: 1 };
    playCard(s, "leikai", 1); // 盾 5+防御2 = 7，shockOnHit 1
    expect(c.playerShield).toBe(7);
    expect(c.shockOnHit).toBe(1);

    c.phase = "enemy-resolve";
    c.enemyPendingPlay = { cardId: "mengji", count: 1, cost: 5 };
    enemyResolve(s);
    expect(c.enemyShock).toBe(1);
    c.phase = "enemy-resolve";
    c.enemyPendingPlay = { cardId: "mengji", count: 1, cost: 5 };
    enemyResolve(s);
    expect(c.enemyShock).toBe(2);

    // 结束敌方回合 → 感电结算 2 点 → 敌方 -2 HP，剩 1 层
    c.enemyActionPoints = 0;
    c.enemyHand = {};
    enemyAnnounce(s);
    expect(c.enemyHp).toBe(98);
    expect(c.enemyShock).toBe(1);
  });

  it("斩击 drawBonus：物理卡也补抽（不再只对 utility 生效）", () => {
    const s = battle();
    const c = s.combat!;
    c.enemyHp = 100;
    c.playerHand = { zhanji: 1 };
    c.playerPile = [{ ...SOLO_CARDS.mengji } as SoloPileCard];
    c.playerGrave = {};
    playCard(s, "zhanji", 1);
    expect(c.playerHand.mengji).toBe(1);
    expect(c.playerPile).toHaveLength(0);
  });

  it("疾风 actionRefund 返还行动力；药瓶 healFlat 固定回血", () => {
    const s = battle();
    const c = s.combat!;
    c.playerHand = { jifeng: 1, yaoping: 1 };
    c.actionPoints = 30;
    playCard(s, "jifeng", 1); // -5 +4
    expect(c.actionPoints).toBe(29);
    s.player.hp = 5;
    playCard(s, "yaoping", 1); // -3，+8 HP
    expect(c.actionPoints).toBe(26);
    expect(s.player.hp).toBe(13);
  });

  it("nextTurnApBonus：选完扑克加到行动力并清零", () => {
    const s = createSoloState(6);
    s.player.deck = { mengji: 30 };
    startCombat(s, "jie_toushou");
    const c = s.combat!;
    c.nextTurnApBonus = 3;
    const poker = c.pendingPoker!;
    const r = pickPoker(s, 0, 1, 2);
    expect(r.ok).toBe(true);
    expect(c.actionPoints).toBe(poker[0].value + poker[1].value + 3);
    expect(c.nextTurnApBonus).toBe(0);
  });
});

describe("卡池投放过滤（exclusive）", () => {
  it("商店与通用奖励池排除 exclusive 卡", () => {
    const s = createSoloState(6);
    const shop = shopCatalog(s);
    expect(shop).toHaveLength(36); // 37 在池 - 铸盾术（专属）
    expect(shop).not.toContain("zhudun");
    expect(shop).not.toContain("kuangnu");
    expect(shop.some((id) => SOLO_CARDS[id].exclusive)).toBe(false);

    for (const rarity of ["common", "rare", "mix"] as const) {
      for (let i = 0; i < 60; i++) {
        for (const id of rollCardCandidates(rarity)) {
          expect(SOLO_CARDS[id].exclusive).toBeUndefined();
        }
      }
    }
  });

  it("rollCardCandidatesFor：按稀有度表筛，专属卡只投给对应角色", () => {
    // 玛薇卡（charId 6）：铸盾术可入池
    const s6 = createSoloState(6);
    const seen = new Set<string>();
    for (let i = 0; i < 300; i++) {
      for (const id of rollCardCandidatesFor(s6, "common")) seen.add(id);
    }
    expect(seen.has("zhudun")).toBe(true);
    for (const id of seen) expect(CARD_RARITY[id]).toBe("common");

    // legend 池只出 legend
    for (const id of rollCardCandidatesFor(s6, "legend")) {
      expect(CARD_RARITY[id]).toBe("legend");
    }

    // 其他角色（charId 999）：专属卡一律不投
    const other = createSoloState(6);
    other.player.charId = 999;
    for (let i = 0; i < 300; i++) {
      for (const id of rollCardCandidatesFor(other, "common")) {
        expect(id).not.toBe("zhudun");
        expect(id).not.toBe("kuangnu");
        expect(CARD_RARITY[id]).toBe("common");
      }
    }
  });
});

describe("旧存档兼容", () => {
  it("旧档缺新增战斗字段时补默认值，读档后仍可正常出牌", () => {
    const s = createSoloState(6);
    s.player.deck = { mengji: 30 };
    startCombat(s, "jie_toushou");
    // 模拟旧档：删掉 13 → 37 张卡池新增的字段
    const raw = JSON.parse(JSON.stringify(serializeSolo(s))) as Record<string, unknown>;
    const combat = raw.combat as Record<string, unknown>;
    for (const key of [
      "enemyShock",
      "playerThorns",
      "nextAttackMul",
      "atkBonus",
      "shockOnHit",
      "nextTurnApBonus",
      "costGrowth",
    ]) {
      delete combat[key];
    }

    const s2 = createSoloState(6);
    expect(deserializeSolo(s2, raw)).toBe(true);
    const c = s2.combat!;
    expect(c.enemyShock).toBe(0);
    expect(c.playerThorns).toBe(0);
    expect(c.nextAttackMul).toBe(0);
    expect(c.atkBonus).toBe(0);
    expect(c.shockOnHit).toBe(0);
    expect(c.nextTurnApBonus).toBe(0);
    expect(c.costGrowth).toEqual({});

    // 补完默认值后读档状态能继续跑完出牌流程
    pickPoker(s2, 0, 1, 2);
    c.playerHand = { huixuanren: 1 };
    c.actionPoints = 10;
    expect(playCard(s2, "huixuanren", 1).ok).toBe(true);
    expect(c.costGrowth.huixuanren).toBe(2);
  });
});

describe("角色钩子接线（modifyShieldGain / onCardPlayed / onShockTick / onTurnEnd）", () => {
  it("四个钩子都在对应时机被调用", () => {
    const FAKE_ID = 999;
    const def: SoloCharDef = {
      id: FAKE_ID,
      name: "测试角色",
      title: "假人",
      startDeck: { gedang: 30 },
      schema: { ticks: 0 },
      hooks: {
        // 护盾倍率：×2
        modifyShieldGain(_ctx, amount) {
          return amount * 2;
        },
        // 收到实际支付的行动力
        onCardPlayed(ctx, card, count, paidCost) {
          ctx.combat.charState.paid =
            (ctx.combat.charState.paid ?? 0) + paidCost * count;
          ctx.combat.charState.playedCard = ctx.combat.charState.playedCard ?? 1;
          void card;
        },
        // 感电结算层数
        onShockTick(ctx, layers) {
          ctx.combat.charState.ticks = layers;
        },
        // 玩家回合结束
        onTurnEnd(ctx) {
          ctx.combat.charState.turnEnded = 1;
        },
      },
    };
    SOLO_CHARACTERS[FAKE_ID] = def;
    try {
      const s = createSoloState(FAKE_ID);
      expect(s.player.charId).toBe(FAKE_ID);
      s.player.deck = { gedang: 30 };
      startCombat(s, "jie_toushou");
      const c = s.combat!;
      pickPoker(s, 0, 1, 2);
      c.playerHand = { gedang: 1 };
      c.actionPoints = 20;

      playCard(s, "gedang", 1); // 盾 (4+防御2) × 2 = 12
      expect(c.playerShield).toBe(12);
      expect(c.charState.paid).toBe(4);

      c.enemyHp = 100;
      c.enemyShock = 3;
      endTurn(s); // onTurnEnd + 切敌方回合
      expect(c.charState.turnEnded).toBe(1);

      // 敌方无牌可出 → 结束敌方回合 → 感电结算
      c.enemyActionPoints = 0;
      c.enemyHand = {};
      enemyAnnounce(s);
      expect(c.charState.ticks).toBe(3);
      expect(c.enemyHp).toBe(97);
    } finally {
      delete SOLO_CHARACTERS[FAKE_ID];
    }
  });
});

describe("选牌预览与 pickPoker 同源（回归）", () => {
  it("预览包含奇偶累积与角色钩子加成，抽牌数取剩余那张，且不改状态", () => {
    const s = createSoloState(6); // 玛薇卡：每 5 层斗志 +1 行动力
    startCombat(s, "jie_toushou");
    const c = s.combat!;
    const poker = c.pendingPoker!;
    c.charState.spirit = 12; // → +2
    c.nextTurnApBonus = 6; // 奇偶累积

    const p = previewPokerPick(s, 0, 1);
    expect(p).not.toBeNull();
    expect(p!.base).toBe(poker[0].value + poker[1].value);
    expect(p!.carryBonus).toBe(6);
    expect(p!.hookBonus).toBe(2);
    expect(p!.actionPoints).toBe(p!.base + 6 + 2);
    expect(p!.drawCount).toBe(poker[2].value);

    // 预览必须是只读的
    expect(c.nextTurnApBonus).toBe(6);
    expect(c.charState.spirit).toBe(12);
    expect(c.pendingPoker).toBe(poker);
  });

  it("选牌阶段之外返回 null", () => {
    const s = createSoloState(6);
    expect(previewPokerPick(s, 0, 1)).toBeNull();
  });
});
describe("治愈 / 降行动力（回归）", () => {
  it("治愈：只回血，不对敌方造成伤害", () => {
    const s = battle();
    const c = s.combat!;
    c.enemyHp = 100;
    s.player.hp = 10;
    c.playerHand = { zhiyu: 1 };
    playCard(s, "zhiyu", 1); // 4 + 法力 2 = 6 回血
    expect(c.enemyHp).toBe(100);
    expect(s.player.hp).toBe(16);
  });

  it("冰锥 + 霜环：同回合降行动力叠加（不是覆盖）", () => {
    const s = battle();
    const c = s.combat!;
    c.playerHand = { bingzhui: 1, shuanghuan: 1 };
    playCard(s, "bingzhui", 1); // -4
    playCard(s, "shuanghuan", 1); // -6
    expect(c.enemyNextActionDrain).toBe(10);
  });
});
