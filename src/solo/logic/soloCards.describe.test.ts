// 卡面描述 / 费用标签（纯逻辑）回归测试
// 覆盖：10 张代表性卡 + 全卡池兜底，断言不出现 undefined / NaN，死守费用标签为「全部」。

import { describe, it, expect } from "vitest";
import { SOLO_CARDS, describeSoloCard, soloCardCostLabel } from "./soloCards.js";
import type { SoloCard } from "./types.js";

/** 必测的 10 张卡：物理 / 连击 / 治疗 / 无视护盾 / 死守 / 放电 / 盾击 / 回旋刃 / 过载 / 雷铠 */
const COVERED_IDS = [
  "mengji",
  "lianji",
  "zhiyu",
  "leiji",
  "sishou",
  "fangdian",
  "dunji",
  "huixuanren",
  "guozai",
  "leikai",
] as const;

describe("describeSoloCard 卡面效果描述", () => {
  it.each(COVERED_IDS)("%s 描述非空且不含 undefined / NaN", (id) => {
    const text = describeSoloCard(SOLO_CARDS[id]);
    expect(text.length).toBeGreaterThan(0);
    expect(text).not.toContain("undefined");
    expect(text).not.toContain("NaN");
  });

  it("全卡池 38 张描述都不含 undefined / NaN", () => {
    for (const [id, card] of Object.entries(SOLO_CARDS)) {
      const text = describeSoloCard(card);
      expect(text, id).not.toContain("undefined");
      expect(text, id).not.toContain("NaN");
    }
  });

  it("按卡牌类型拼基础数值（物理 / 法术 / 防御）", () => {
    expect(describeSoloCard(SOLO_CARDS.mengji)).toBe("3+力量 伤害");
    expect(describeSoloCard(SOLO_CARDS.aoshu)).toBe("2+法力");
    expect(describeSoloCard(SOLO_CARDS.gedang)).toBe("获得 4+防御 护盾");
  });

  it("连击段数 / 治疗 / 无视护盾", () => {
    expect(describeSoloCard(SOLO_CARDS.lianji)).toBe("3+力量 伤害，2 段");
    expect(describeSoloCard(SOLO_CARDS.zhiyu)).toBe("回复 4+法力 HP");
    expect(describeSoloCard(SOLO_CARDS.leiji)).toBe("4+法力，无视护盾");
  });

  it("死守：费用标签「全部」，描述含消耗全部行动力与护盾换算", () => {
    const card = SOLO_CARDS.sishou;
    expect(soloCardCostLabel(card)).toBe("全部");
    expect(describeSoloCard(card)).toBe("消耗全部行动力，每点行动力换 1.5 护盾");
  });

  it("放电 / 盾击：无 base 的纯效果卡不再出现 undefined+…", () => {
    expect(describeSoloCard(SOLO_CARDS.fangdian)).toBe("结算感电 ×2 并清空");
    expect(describeSoloCard(SOLO_CARDS.dunji)).toBe("造成当前护盾 50% 的伤害");
  });

  it("回旋刃 / 过载 / 雷铠：组合效果按固定顺序拼接", () => {
    expect(describeSoloCard(SOLO_CARDS.huixuanren)).toBe(
      "2+力量 伤害，回到手牌，每次回手费用 +2",
    );
    expect(describeSoloCard(SOLO_CARDS.guozai)).toBe("行动力 +6，自伤 4");
    expect(describeSoloCard(SOLO_CARDS.leikai)).toBe(
      "获得 5+防御 护盾，受击时感电 +1",
    );
  });

  it("费用标签：普通卡显示数值，死守显示「全部」", () => {
    expect(soloCardCostLabel(SOLO_CARDS.mengji)).toBe("5");
    expect(soloCardCostLabel(SOLO_CARDS.sishou)).toBe("全部");
  });

  it("没有任何效果字段的卡兜底为「特殊效果」", () => {
    const empty: SoloCard = {
      id: "empty",
      name: "空卡",
      type: "utility",
      cost: 0,
    };
    expect(describeSoloCard(empty)).toBe("特殊效果");
  });
});
