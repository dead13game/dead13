// 单机角色展示元信息（本命流派 / 机制一句话 / 战斗内机制状态条）测试
// 纯逻辑：角色选择卡与战斗状态条的文案都从这里取，UI 只负责渲染。

import { describe, it, expect } from "vitest";
import { SOLO_CHAR_IDS } from "./soloCharacters/index.js";
import {
  SOLO_CHAR_BLURB,
  SOLO_CHAR_META,
  SOLO_DEFAULT_SCHOOL,
  getSoloCharMeta,
  soloMechanicStatus,
} from "./soloCharMeta.js";
import { createSoloState } from "./solo.js";
import { startCombat } from "./soloCombat.js";
import type { SoloState } from "./types.js";

/** 造一份带战斗的局（charId 决定 charState 的 schema 字段） */
function combatState(charId: number): SoloState {
  const s = createSoloState(charId);
  startCombat(s, "jie_toushou");
  return s;
}

describe("SOLO_CHAR_META 角色选择展示", () => {
  it("5 个可选角色都有本命流派与机制一句话（非空）", () => {
    for (const id of SOLO_CHAR_IDS) {
      const meta = SOLO_CHAR_META[id];
      expect(meta, String(id)).toBeDefined();
      expect(meta.school.length).toBeGreaterThan(0);
      expect(meta.blurb.length).toBeGreaterThan(0);
      expect(meta.blurb).toBe(SOLO_CHAR_BLURB[id]);
    }
  });

  it("本命流派与需求一致", () => {
    expect(SOLO_CHAR_META[6].school).toBe("破盾爆发");
    expect(SOLO_CHAR_META[16].school).toBe("连段快攻");
    expect(SOLO_CHAR_META[2].school).toBe("护盾反击");
    expect(SOLO_CHAR_META[3].school).toBe("感电削弱");
    expect(SOLO_CHAR_META[4].school).toBe("通用（无本命）");
  });

  it("未登记角色回落到通用流派 + 角色 title", () => {
    const meta = getSoloCharMeta(999, "无名氏");
    expect(meta.school).toBe(SOLO_DEFAULT_SCHOOL);
    expect(meta.blurb).toBe("无名氏");
    expect(getSoloCharMeta(999, "无名氏").school).toBe("通用（无本命）");
  });
});

describe("soloMechanicStatus 战斗内机制状态条", () => {
  it("玛薇卡：斗志 + 每 5 层行动力加成", () => {
    const s = combatState(6);
    s.combat!.charState.spirit = 12;
    expect(soloMechanicStatus(6, s.combat!)).toBe("斗志 12（行动力 +2）");
    s.combat!.charState.spirit = 0;
    expect(soloMechanicStatus(6, s.combat!)).toBe("斗志 0（行动力 +0）");
  });

  it("薇斯纳：连击数", () => {
    const s = combatState(16);
    s.combat!.charState.combo = 3;
    expect(soloMechanicStatus(16, s.combat!)).toBe("连击 3");
  });

  it("钟离：护盾结转", () => {
    const s = combatState(2);
    s.combat!.charState.defCarry = 1;
    expect(soloMechanicStatus(2, s.combat!)).toBe("护盾结转 1");
  });

  it("雷电将军：麻痹待发", () => {
    const s = combatState(3);
    s.combat!.charState.paralysis = 4;
    expect(soloMechanicStatus(3, s.combat!)).toBe("麻痹待发 4");
  });

  it("纳西妲：奇偶组 + 下回合行动力", () => {
    const s = combatState(4);
    s.combat!.nextTurnApBonus = 6;
    expect(soloMechanicStatus(4, s.combat!)).toBe("奇偶组 1（下回合 +6 行动力）");
  });

  it("未登记角色无机制状态（返回 null，UI 不渲染）", () => {
    const s = combatState(6);
    expect(soloMechanicStatus(999, s.combat!)).toBeNull();
  });
});
