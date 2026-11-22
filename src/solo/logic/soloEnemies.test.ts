// 单机敌人表（12 具名敌人）/ 敌方 BUFF 结算 / 章节缩放 / 章节节点表 / 战斗奖励稀有度
// 覆盖：敌人结构与 deck 引用、hp 基数、thorns（含连击每段）、shieldUp、enrage、
//      spirit 敌方斗志、CHAPTER_SCALE 的 hpMul/dmgBonus、boss 奖励 legend。

import { describe, it, expect } from "vitest";
import {
  BATTLE_REWARD,
  CARD_RARITY,
  CHAPTER_SCALE,
  SOLO_CARDS,
  SOLO_ENEMIES,
} from "./soloConstants.js";
import { SOLO_CHAPTERS } from "./soloChapters.js";
import {
  awardBattleReward,
  createSoloState,
  rollCardCandidatesFor,
} from "./solo.js";
import {
  enemyAnnounce,
  enemyResolve,
  pickPoker,
  playCard,
  startCombat,
  startEnemyTurn,
} from "./soloCombat.js";
import type { SoloEnemy, SoloMapNode, SoloState } from "./types.js";

/** 12 个敌人的期望数据（key / 名 / kind / hp 基数 / deck / buff 全表） */
const ENEMY_TABLE: Record<string, SoloEnemy> = {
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

/** 造一场指定敌人 / 章节、已进入出牌阶段的战斗（扑克随机，测试只关心结算） */
function battle(enemyKey: string, chapter = 1): SoloState {
  const s = createSoloState(6);
  s.chapter = chapter;
  s.player.deck = { mengji: 30, gedang: 10 };
  startCombat(s, enemyKey);
  pickPoker(s, 0, 1, 2);
  const c = s.combat!;
  c.playerHand = {};
  c.actionPoints = 30;
  return s;
}

/** 让敌方按指定的牌结算（跳过 AI 随机出牌） */
function enemyPlays(s: SoloState, cardId: string, count = 1): void {
  const c = s.combat!;
  c.enemyPendingPlay = {
    cardId,
    count,
    cost: (SOLO_CARDS[cardId].cost || 0) * count,
  };
  c.phase = "enemy-resolve";
  enemyResolve(s);
}

/** 玩家撑到打不死（伤害断言只看差值） */
function makePlayerTanky(s: SoloState): void {
  s.player.hp = 100;
  s.player.maxHp = 100;
  s.combat!.playerShield = 0;
}

describe("敌人表：12 个具名敌人", () => {
  it("键集合与结构（名 / kind / hp 基数 / deck / buff）完全匹配", () => {
    expect(Object.keys(SOLO_ENEMIES)).toHaveLength(12);
    expect(Object.keys(SOLO_ENEMIES).sort()).toEqual(Object.keys(ENEMY_TABLE).sort());
    for (const [key, expected] of Object.entries(ENEMY_TABLE)) {
      expect(SOLO_ENEMIES[key], `敌人 ${key}`).toEqual(expected);
    }
  });

  it("deck 引用的卡 id 全部存在于 SOLO_CARDS、数量为正、且都有 base", () => {
    for (const [key, enemy] of Object.entries(SOLO_ENEMIES)) {
      for (const [cardId, count] of Object.entries(enemy.deck)) {
        expect(SOLO_CARDS[cardId], `${key} 引用了不存在的卡 ${cardId}`).toBeDefined();
        expect(count, `${key} 的 ${cardId} 数量`).toBeGreaterThan(0);
        // 敌方 AI 不出纯效果卡（放电 / 死守等）：牌组里每张卡都必须有 base
        expect(
          SOLO_CARDS[cardId].base,
          `${key} 的 ${cardId} 必须有 base`,
        ).toBeDefined();
      }
      expect(Object.keys(enemy.deck).length, `${key} 的 deck 不能为空`).toBeGreaterThan(0);
    }
  });

  it("无 base 的纯效果卡（放电 / 死守）敌方 AI 不出，兜底结算不产生 NaN", () => {
    const s = battle("zhuzai");
    const c = s.combat!;
    const hpBefore = s.player.hp;
    const shieldBefore = c.enemyShield;

    // 1. AI 过滤：手里只有无 base 的卡 → 直接结束敌方回合
    c.enemyHand = { fangdian: 1, sishou: 1 };
    c.enemyActionPoints = 30;
    c.phase = "enemy-announce";
    expect(enemyAnnounce(s)).toEqual({ playing: false });
    expect(Number.isNaN(s.player.hp)).toBe(false);
    expect(Number.isNaN(c.enemyShield)).toBe(false);
    expect(s.player.hp).toBe(hpBefore);
    expect(c.enemyShield).toBe(shieldBefore);

    // 2. 即使被外部硬塞进 pendingPlay，结算也有 base ?? 0 兜底
    c.phase = "enemy-resolve";
    c.enemyPendingPlay = { cardId: "fangdian", count: 1, cost: 12 };
    enemyResolve(s);
    expect(Number.isNaN(s.player.hp)).toBe(false);
    expect(s.player.hp).toBe(hpBefore); // 放电对敌方结算为 0 伤

    c.phase = "enemy-resolve";
    c.enemyPendingPlay = { cardId: "sishou", count: 1, cost: 0 };
    enemyResolve(s);
    expect(Number.isNaN(c.enemyShield)).toBe(false);
    expect(c.enemyShield).toBe(shieldBefore); // 死守对敌方结算为 0 盾
  });

  it("hp 只写基数：普通 24 / 精英 36 / 首领 54", () => {
    const BASE_HP: Record<string, number> = { normal: 24, elite: 36, boss: 54 };
    for (const [key, enemy] of Object.entries(SOLO_ENEMIES)) {
      expect(enemy.hp, `${key} 的 hp 基数`).toBe(BASE_HP[enemy.kind]);
    }
    // 每档至少 3 个（3 章各一个首领）
    for (const kind of Object.keys(BASE_HP)) {
      expect(
        Object.values(SOLO_ENEMIES).filter((e) => e.kind === kind).length,
        `${kind} 数量`,
      ).toBeGreaterThanOrEqual(3);
    }
  });

  it("四种 BUFF 都落到指定敌人上", () => {
    const byKind = (kind: string): string[] =>
      Object.entries(SOLO_ENEMIES)
        .filter(([, e]) => e.buff?.kind === kind)
        .map(([key]) => key)
        .sort();
    expect(byKind("spirit")).toEqual(["huijin", "wumian"]);
    expect(byKind("thorns")).toEqual(["bangpai", "shuangdao"]);
    expect(byKind("shieldUp")).toEqual(["weibing"]);
    expect(byKind("enrage")).toEqual(["tufu", "zhuzai"]);
    expect(SOLO_ENEMIES.bangpai.buff).toEqual({ kind: "thorns", value: 2 });
    expect(SOLO_ENEMIES.shuangdao.buff).toEqual({ kind: "thorns", value: 3 });
    expect(SOLO_ENEMIES.weibing.buff).toEqual({ kind: "shieldUp", value: 8 });
  });

  it("normal / elite / boss 三个占位 key 已删除", () => {
    expect(SOLO_ENEMIES.normal).toBeUndefined();
    expect(SOLO_ENEMIES.elite).toBeUndefined();
    expect(SOLO_ENEMIES.boss).toBeUndefined();
  });
});

describe("敌方 BUFF：thorns 反弹", () => {
  it("普通攻击后玩家直接扣 HP（不吃护盾、不触发玩家荆棘）", () => {
    const s = battle("bangpai");
    const c = s.combat!;
    s.player.hp = 20;
    c.playerShield = 10;
    c.playerThorns = 5; // 玩家自己的荆棘只反敌方攻击
    c.playerHand = { mengji: 1 };

    playCard(s, "mengji", 1); // 3 + 力量 2 = 5 伤，反弹 2

    expect(c.enemyHp).toBe(31); // 36 - 5
    expect(s.player.hp).toBe(18); // 反弹 2 直接扣 HP
    expect(c.playerShield).toBe(10); // 护盾不吸收反弹
    expect(c.playerThorns).toBe(5); // 未被反弹触发
  });

  it("连击多段：每段都反弹一次", () => {
    const s = battle("bangpai");
    const c = s.combat!;
    s.player.hp = 20;
    c.playerShield = 10;
    c.playerHand = { lianji: 1 };

    playCard(s, "lianji", 1); // 连击 2 段 × 5 伤 → 反弹 2 × 2

    expect(c.enemyHp).toBe(26); // 36 - 10
    expect(s.player.hp).toBe(16); // 20 - 4
    expect(c.playerShield).toBe(10);
  });

  it("armorPen 攻击同样按段反弹", () => {
    const s = battle("shuangdao"); // thorns 3
    const c = s.combat!;
    s.player.hp = 20;
    c.playerHand = { pojia: 1 };

    playCard(s, "pojia", 1); // 4 + 力量 2 = 6 伤（armorPen 2），反弹 3

    expect(c.enemyHp).toBe(30); // 36 - 6
    expect(s.player.hp).toBe(17);
  });

  it("盾击 / 放电不算攻击，不触发 thorns", () => {
    const s = battle("bangpai");
    const c = s.combat!;
    s.player.hp = 20;
    c.playerShield = 10;
    c.playerHand = { dunji: 1, fangdian: 1 };

    playCard(s, "dunji", 1); // floor(10 × 0.5) = 5 伤，不触发
    expect(c.enemyHp).toBe(31);
    expect(s.player.hp).toBe(20);
    expect(c.playerShield).toBe(10); // 盾击不消耗护盾

    c.enemyShock = 3;
    playCard(s, "fangdian", 1); // 3 × 2 = 6 伤，不触发
    expect(c.enemyHp).toBe(25);
    expect(s.player.hp).toBe(20);
    expect(c.enemyShock).toBe(0);
  });
});

describe("敌方 BUFF：shieldUp 开局护盾", () => {
  it("高塔卫兵开局 8 点护盾，其他敌人 0", () => {
    const s = battle("weibing");
    expect(s.combat!.enemyShield).toBe(8);
    expect(s.combat!.enemyHp).toBe(s.combat!.enemyMaxHp); // HP 不受影响

    const plain = battle("jie_toushou");
    expect(plain.combat!.enemyShield).toBe(0);
  });

  it("章节缩放只放大 HP，不放大开局护盾", () => {
    const s = battle("weibing", 3);
    expect(s.combat!.enemyMaxHp).toBe(38); // round(24 × 1.6)
    expect(s.combat!.enemyShield).toBe(8);
  });
});

describe("敌方 BUFF：enrage 半血加伤", () => {
  it("HP 低于一半后每段 +2；恰好一半不触发", () => {
    const s = battle("tufu"); // 54 HP，enrage 2
    const c = s.combat!;
    makePlayerTanky(s);

    c.enemyHp = c.enemyMaxHp; // 满血
    enemyPlays(s, "zhongji"); // 重击 base 6
    expect(s.player.hp).toBe(94);

    c.enemyHp = Math.floor(c.enemyMaxHp / 2); // 27 = 一半（不满足「低于」）
    enemyPlays(s, "zhongji");
    expect(s.player.hp).toBe(88); // 仍 6

    c.enemyHp = Math.floor(c.enemyMaxHp / 2) - 1; // 26 < 27
    enemyPlays(s, "zhongji");
    expect(s.player.hp).toBe(80); // 6 + 2
  });

  it("与章节 dmgBonus 叠加（第 3 章：6 + 2 章节 + 2 狂怒）", () => {
    const s = battle("zhuzai", 3); // 54 × 1.6 = 86 HP
    const c = s.combat!;
    makePlayerTanky(s);

    c.enemyHp = c.enemyMaxHp;
    enemyPlays(s, "zhongji");
    expect(s.player.hp).toBe(92); // 6 + 2

    c.enemyHp = Math.floor(c.enemyMaxHp / 2) - 1; // 42 < 43
    enemyPlays(s, "zhongji");
    expect(s.player.hp).toBe(82); // 6 + 2 + 2
  });
});

describe("敌方 BUFF：spirit 敌方斗志", () => {
  it("破玩家护盾攒等量敌方斗志", () => {
    const s = battle("huijin");
    const c = s.combat!;
    makePlayerTanky(s);
    c.playerShield = 10;

    enemyPlays(s, "zhongji"); // 6 伤全被护盾吸收

    expect(c.playerShield).toBe(4);
    expect(c.enemySpirit).toBe(6);
  });

  it("每 5 层敌方斗志 → 敌方回合行动力 +1", () => {
    const s = battle("huijin");
    const c = s.combat!;
    // 固定扑克：行动力 = 5 + 4 = 9，抽牌数 = 3
    c.pokerDeck = [
      { id: "p5", value: 5, faceUp: true },
      { id: "p4", value: 4, faceUp: true },
      { id: "p3", value: 3, faceUp: true },
    ];
    c.enemySpirit = 5;
    startEnemyTurn(s);
    expect(c.enemyActionPoints).toBe(10); // 9 + 1

    // 斗志 4（不足 5 层）→ 无加成
    const s2 = battle("huijin");
    const c2 = s2.combat!;
    c2.pokerDeck = [
      { id: "p5", value: 5, faceUp: true },
      { id: "p4", value: 4, faceUp: true },
      { id: "p3", value: 3, faceUp: true },
    ];
    c2.enemySpirit = 4;
    startEnemyTurn(s2);
    expect(c2.enemyActionPoints).toBe(9);
  });
});

describe("章节缩放", () => {
  it("CHAPTER_SCALE = 1/0 · 1.3/1 · 1.6/2", () => {
    expect(CHAPTER_SCALE).toEqual([
      { hpMul: 1, dmgBonus: 0 },
      { hpMul: 1.3, dmgBonus: 1 },
      { hpMul: 1.6, dmgBonus: 2 },
    ]);
    expect(SOLO_CHAPTERS.map((c) => c.scale)).toEqual(CHAPTER_SCALE);
  });

  it("hpMul 乘到敌人 HP 基数上（四舍五入）", () => {
    expect(battle("jie_toushou", 1).combat!.enemyMaxHp).toBe(24);
    expect(battle("jie_toushou", 2).combat!.enemyMaxHp).toBe(31); // 31.2
    expect(battle("jie_toushou", 3).combat!.enemyMaxHp).toBe(38); // 38.4
    expect(battle("bangpai", 2).combat!.enemyMaxHp).toBe(47); // 46.8
    expect(battle("tufu", 3).combat!.enemyMaxHp).toBe(86); // 86.4
  });

  it("dmgBonus 加到敌方每段伤害上", () => {
    const s1 = battle("mengmian", 1);
    makePlayerTanky(s1);
    enemyPlays(s1, "zhongji");
    expect(s1.player.hp).toBe(94); // 6

    const s2 = battle("mengmian", 2);
    makePlayerTanky(s2);
    enemyPlays(s2, "zhongji");
    expect(s2.player.hp).toBe(93); // 6 + 1

    const s3 = battle("mengmian", 3);
    makePlayerTanky(s3);
    enemyPlays(s3, "zhongji");
    expect(s3.player.hp).toBe(92); // 6 + 2
  });
});

describe("章节节点表", () => {
  /** 每章节点布局（battle 带 enemy；event 不带 eventId，进节点时按章抽池） */
  const EXPECTED_NODES: SoloMapNode[][] = [
    [
      { type: "battle", enemy: "jie_toushou" },
      { type: "event" },
      { type: "battle", enemy: "du_fang" },
      { type: "shop" },
      { type: "battle", enemy: "jie_toushou" },
      { type: "camp" },
      { type: "battle", enemy: "bangpai" },
      { type: "event" },
      { type: "battle", enemy: "huijin" },
    ],
    [
      { type: "battle", enemy: "mengmian" },
      { type: "event" },
      { type: "battle", enemy: "fengdutu" },
      { type: "shop" },
      { type: "battle", enemy: "shuangdao" },
      { type: "battle", enemy: "mengmian" },
      { type: "camp" },
      { type: "event" },
      { type: "battle", enemy: "tufu" },
    ],
    [
      { type: "battle", enemy: "weibing" },
      { type: "shop" },
      { type: "battle", enemy: "chuxing" },
      { type: "battle", enemy: "wumian" },
      { type: "battle", enemy: "weibing" },
      { type: "camp" },
      { type: "event" },
      { type: "battle", enemy: "zhuzai" },
    ],
  ];

  it("3 章节点数 9 / 9 / 8，布局与敌人 key 完全匹配", () => {
    expect(SOLO_CHAPTERS.map((c) => c.nodes.length)).toEqual([9, 9, 8]);
    SOLO_CHAPTERS.forEach((chapter, i) => {
      expect(chapter.id).toBe(i + 1);
      expect(chapter.nodes).toEqual(EXPECTED_NODES[i]);
    });
  });

  it("战斗节点引用的敌人 key 全部存在", () => {
    for (const chapter of SOLO_CHAPTERS) {
      for (const node of chapter.nodes) {
        if (node.type !== "battle") continue;
        expect(SOLO_ENEMIES[node.enemy ?? ""], `第 ${chapter.id} 章 ${node.enemy}`).toBeDefined();
      }
    }
  });
});

describe("战斗奖励稀有度", () => {
  it("BATTLE_REWARD：normal=common / elite=mix / boss=legend", () => {
    expect(BATTLE_REWARD.normal.rarity).toBe("common");
    expect(BATTLE_REWARD.elite.rarity).toBe("mix");
    expect(BATTLE_REWARD.boss.rarity).toBe("legend");
  });

  it("awardBattleReward 按敌人 kind 给出对应稀有度", () => {
    const rarityOf = (enemyKey: string): string | undefined => {
      const s = createSoloState(6);
      return awardBattleReward(s, enemyKey)?.rarity;
    };
    expect(rarityOf("jie_toushou")).toBe("common"); // normal
    expect(rarityOf("bangpai")).toBe("mix"); // elite
    expect(rarityOf("huijin")).toBe("legend"); // boss
    expect(rarityOf("tufu")).toBe("legend");
    expect(rarityOf("zhuzai")).toBe("legend");
  });

  it("rollCardCandidatesFor 支持 legend，且继续排除 exclusive 卡", () => {
    const s = createSoloState(6);
    const seen = new Set<string>();
    for (let i = 0; i < 100; i++) {
      const candidates = rollCardCandidatesFor(s, "legend");
      expect(candidates.length).toBeGreaterThan(0);
      for (const id of candidates) {
        seen.add(id);
        expect(CARD_RARITY[id]).toBe("legend");
        expect(SOLO_CARDS[id].exclusive).toBeUndefined();
      }
    }
    expect(seen.size).toBeGreaterThan(1); // 传说池不是单卡
  });
});
