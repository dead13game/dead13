// 单机战斗状态条（soloStatus）测试
// 纯逻辑：双方标签的出现条件 / 文案 / tone 与角色机制说明都由这里保证，UI 只渲染。

import { describe, it, expect } from "vitest";
import { createSoloState } from "./solo.js";
import { startCombat } from "./soloCombat.js";
import { buildSoloMechanicDetail, buildSoloStatusView } from "./soloStatus.js";
import type { SoloStatusView } from "./soloStatus.js";
import type { SoloState } from "./types.js";

/** 造一份带战斗的局（charId 决定 charState 的 schema 字段） */
function combatState(charId: number): SoloState {
  const s = createSoloState(charId);
  startCombat(s, "jie_toushou");
  return s;
}

/** 按 id 取标签（不存在返回 undefined） */
function chip(view: SoloStatusView, side: "player" | "enemy", id: string) {
  return view[side].find((item) => item.id === id);
}

describe("buildSoloStatusView 基础", () => {
  it("无战斗时返回空视图", () => {
    const s = createSoloState(6);
    expect(s.combat).toBeNull();
    expect(buildSoloStatusView(s)).toEqual({ player: [], enemy: [] });
  });

  it("战斗刚开始且无任何状态时双方都为空数组", () => {
    const s = combatState(6);
    const view = buildSoloStatusView(s);
    expect(view.player).toEqual([]);
    expect(view.enemy).toEqual([]);
  });
});

describe("敌方状态标签", () => {
  it("护盾 / 感电 / 迟滞 / 破盾：条件与 label", () => {
    const s = combatState(6);
    const c = s.combat!;
    c.enemyShield = 7;
    c.enemyShock = 2;
    c.enemyNextActionDrain = 3;
    c.enemyNextShieldPen = 4;

    const view = buildSoloStatusView(s);
    expect(view.enemy.map((item) => item.id)).toEqual([
      "enemy-shield",
      "enemy-shock",
      "enemy-drain",
      "enemy-shield-pen",
    ]);
    expect(chip(view, "enemy", "enemy-shield")?.label).toBe("🛡 护盾 7");
    expect(chip(view, "enemy", "enemy-shock")?.label).toBe("⚡ 感电 2");
    expect(chip(view, "enemy", "enemy-drain")?.label).toBe("🌀 迟滞 3");
    expect(chip(view, "enemy", "enemy-shield-pen")?.label).toBe("💔 破盾 4");
  });

  it("斗志：spirit 类 BUFF 存在即输出（层数可为 0）", () => {
    const s = combatState(6);
    const c = s.combat!;
    c.enemyBuff = { kind: "spirit" };
    c.enemySpirit = 5;
    expect(chip(buildSoloStatusView(s), "enemy", "enemy-spirit")?.label).toBe("🔥 斗志 5");

    c.enemySpirit = 0;
    expect(chip(buildSoloStatusView(s), "enemy", "enemy-spirit")?.label).toBe("🔥 斗志 0");
  });

  it("荆棘：label 带数值", () => {
    const s = combatState(6);
    s.combat!.enemyBuff = { kind: "thorns", value: 3 };
    expect(chip(buildSoloStatusView(s), "enemy", "enemy-thorns")?.label).toBe("🌵 荆棘 3");
  });

  it("开局护盾：label 带数值", () => {
    const s = combatState(6);
    s.combat!.enemyBuff = { kind: "shieldUp", value: 6 };
    expect(chip(buildSoloStatusView(s), "enemy", "enemy-shieldup")?.label).toBe(
      "🏰 开局护盾 6",
    );
  });

  it("狂暴：HP 过半不带已激活，低于一半切换为已激活", () => {
    const s = combatState(6);
    const c = s.combat!;
    c.enemyBuff = { kind: "enrage", value: 4 };
    c.enemyHp = c.enemyMaxHp; // 24 / 24
    expect(chip(buildSoloStatusView(s), "enemy", "enemy-enrage")?.label).toBe("😡 狂暴 4");

    c.enemyHp = Math.floor(c.enemyMaxHp / 2) - 1; // 11 / 24，严格低于一半
    expect(chip(buildSoloStatusView(s), "enemy", "enemy-enrage")?.label).toBe(
      "😡 狂暴 4（已激活）",
    );
  });
});

describe("玩家状态标签", () => {
  it("6 种标签：条件与 label", () => {
    const s = combatState(6);
    const c = s.combat!;
    c.playerShield = 5;
    c.playerThorns = 3;
    c.nextAttackMul = 1.5;
    c.atkBonus = 2;
    c.shockOnHit = 1;
    c.nextTurnApBonus = 6;

    const view = buildSoloStatusView(s);
    expect(view.player.map((item) => item.id)).toEqual([
      "player-shield",
      "player-thorns",
      "player-charge",
      "player-atk",
      "player-shock-on-hit",
      "player-next-ap",
    ]);
    expect(chip(view, "player", "player-shield")?.label).toBe("🛡 护盾 5");
    expect(chip(view, "player", "player-thorns")?.label).toBe("🌵 荆棘 3");
    expect(chip(view, "player", "player-charge")?.label).toBe("💥 蓄力 ×1.5");
    expect(chip(view, "player", "player-atk")?.label).toBe("🗡 磨刀 +2");
    expect(chip(view, "player", "player-shock-on-hit")?.label).toBe("⚡ 雷铠 1");
    expect(chip(view, "player", "player-next-ap")?.label).toBe("⏭ 下回合 +6 行动力");
  });

  it("蓄力倍率 = 1 时不输出", () => {
    const s = combatState(6);
    s.combat!.nextAttackMul = 1;
    expect(chip(buildSoloStatusView(s), "player", "player-charge")).toBeUndefined();
  });

  it("状态归零后标签消失", () => {
    const s = combatState(6);
    const c = s.combat!;
    c.playerShield = 4;
    expect(chip(buildSoloStatusView(s), "player", "player-shield")).toBeDefined();
    c.playerShield = 0;
    expect(chip(buildSoloStatusView(s), "player", "player-shield")).toBeUndefined();
    expect(buildSoloStatusView(s).player).toEqual([]);
  });

  it("charState 缺失不影响通用标签（不抛错）", () => {
    const s = combatState(16);
    s.combat!.charState = {};
    expect(buildSoloStatusView(s).player).toEqual([]);
  });
});

describe("tone 对持有者的语义", () => {
  it("敌方感电 = debuff，敌方斗志 = buff，玩家荆棘 = buff", () => {
    const s = combatState(6);
    const c = s.combat!;
    c.enemyShock = 1;
    c.playerThorns = 2;
    const view = buildSoloStatusView(s);
    expect(chip(view, "enemy", "enemy-shock")?.tone).toBe("debuff");
    expect(chip(view, "player", "player-thorns")?.tone).toBe("buff");

    c.enemyBuff = { kind: "spirit" };
    c.enemySpirit = 1;
    expect(chip(buildSoloStatusView(s), "enemy", "enemy-spirit")?.tone).toBe("buff");
  });

  it("敌方迟滞 / 破盾 = debuff", () => {
    const s = combatState(6);
    s.combat!.enemyNextActionDrain = 2;
    s.combat!.enemyNextShieldPen = 1;
    const view = buildSoloStatusView(s);
    expect(chip(view, "enemy", "enemy-drain")?.tone).toBe("debuff");
    expect(chip(view, "enemy", "enemy-shield-pen")?.tone).toBe("debuff");
  });
});

describe("buildSoloMechanicDetail 角色机制说明", () => {
  it("没有战斗时返回 null", () => {
    expect(buildSoloMechanicDetail(createSoloState(6))).toBeNull();
  });

  it("玛薇卡（6）：斗志", () => {
    const detail = buildSoloMechanicDetail(combatState(6));
    expect(detail?.label).toBe("斗志");
    expect(detail?.detail).toBe(
      "对敌方护盾造成伤害时积累等量斗志；每 5 层使本回合行动力 +1（向下取整）。",
    );
  });

  it("薇斯纳（16）：连击", () => {
    const detail = buildSoloMechanicDetail(combatState(16));
    expect(detail?.label).toBe("连击");
    expect(detail?.detail).toBe(
      "同回合连续打出攻击卡：第 3 张 ×1.5、第 4 张 ×2、第 5 张及以后 ×3；打出非攻击卡会清零。",
    );
  });

  it("钟离（2）：护盾结转", () => {
    const detail = buildSoloMechanicDetail(combatState(2));
    expect(detail?.label).toBe("护盾结转");
    expect(detail?.detail).toBe(
      "每次获得护盾按 1.5 倍结算，不足 1 点的余数会结转，下次获得护盾时补上（例：连续两次 1 点护盾实际得到 1 + 2 = 3 点）。",
    );
  });

  it("雷电将军（3）：麻痹", () => {
    const detail = buildSoloMechanicDetail(combatState(3));
    expect(detail?.label).toBe("麻痹");
    expect(detail?.detail).toBe(
      "每次感电伤害结算时，敌方下回合行动力 −2（可减为负，抽牌后仍为负则归 0）。",
    );
  });

  it("纳西妲（4）：奇偶", () => {
    const detail = buildSoloMechanicDetail(combatState(4));
    expect(detail?.label).toBe("奇偶");
    expect(detail?.detail).toBe(
      "单回合内按出牌顺序，连续「奇数费 → 偶数费」算一组；每打出一组，下回合行动力 +6（无上限）。",
    );
  });

  it("角色无机制时返回 null", () => {
    const s = combatState(6);
    s.player.charId = 999; // 未登记角色
    expect(buildSoloMechanicDetail(s)).toBeNull();
  });
});
