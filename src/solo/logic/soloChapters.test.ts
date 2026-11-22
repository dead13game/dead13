import { describe, it, expect } from "vitest";
import {
  advanceNode,
  awardBattleReward,
  createSoloState,
  deserializeSolo,
  serializeSolo,
} from "./solo.js";
import { startCombat } from "./soloCombat.js";
import { SOLO_CHAPTERS } from "./soloChapters.js";
import { DEFAULT_CHAR_ID, SOLO_CHARACTERS } from "./soloConstants.js";
import { useSoloController } from "../useSoloController.js";
import type { SoloState } from "./types.js";

/** 用当前状态造一份 v1 旧档 JSON（无 v / subMode / chapter，combat 里是 fightingSpirit） */
function legacySnapshot(source: SoloState): Record<string, unknown> {
  const raw = JSON.parse(JSON.stringify(source)) as Record<string, unknown>;
  delete raw.v;
  delete raw.subMode;
  delete raw.chapter;
  const combat = raw.combat;
  if (combat && typeof combat === "object") {
    const c = combat as Record<string, unknown>;
    delete c.charState;
    c.fightingSpirit = 7;
  }
  return raw;
}

describe("solo 章节推进", () => {
  it("打完第 1 章末节点 → 进入第 2 章且 HP 回满", () => {
    const s = createSoloState();
    expect(s.chapter).toBe(1);
    expect(s.mapNodes).toHaveLength(9); // 第 1 章 9 节点

    // 站到第 1 章最后一个节点并残血
    s.nodeIndex = s.mapNodes.length - 1;
    s.player.hp = 1;
    advanceNode(s);

    expect(s.chapter).toBe(2);
    expect(s.nodeIndex).toBe(0); // 新章从第一个节点开始
    expect(s.mapNodes).toEqual(SOLO_CHAPTERS[1].nodes); // 换成第 2 章节点表
    expect(s.player.hp).toBe(s.player.maxHp); // 换章回满
    expect(s.victory).toBe(false);
  });

  it("打完第 3 章 → victory", () => {
    const s = createSoloState();
    s.chapter = 3;
    s.chapterTitle = SOLO_CHAPTERS[2].title;
    s.mapNodes = SOLO_CHAPTERS[2].nodes.map((n) => ({ ...n }));
    s.nodeIndex = s.mapNodes.length - 1; // 第 3 章最后一个节点

    advanceNode(s);

    expect(s.victory).toBe(true);
    expect(s.nodeIndex).toBe(s.mapNodes.length); // 之后没有更多节点
  });
});

describe("solo 存档 v2", () => {
  it("serializeSolo 输出 v=2 且保留 charState", () => {
    const s = createSoloState();
    startCombat(s, "jie_toushou");
    s.combat!.charState.spirit = 3;
    const data = serializeSolo(s);
    expect(data.v).toBe(2);
    const combat = data.combat as Record<string, unknown>;
    expect((combat.charState as Record<string, number>).spirit).toBe(3);
  });

  it("旧档（无 v、有 fightingSpirit）读档后 subMode=pure 且斗志迁移到 charState.spirit", () => {
    const source = createSoloState();
    startCombat(source, "jie_toushou"); // 造一份带 combat 的存档
    const legacy = legacySnapshot(source);

    const restored = createSoloState();
    expect(deserializeSolo(restored, legacy)).toBe(true);

    expect(restored.subMode).toBe("pure");
    expect(restored.chapter).toBe(1);
    expect(restored.combat?.charState.spirit).toBe(7); // fightingSpirit → charState.spirit
    expect("v" in restored).toBe(false); // 版本号不写进运行时状态
  });

  it("旧档（占位敌人 key / 字符串 BUFF）读档后迁移到具名敌人与判别联合", () => {
    const source = createSoloState();
    startCombat(source, "jie_toushou");
    const legacy = legacySnapshot(source);
    const combat = legacy.combat as Record<string, unknown>;
    combat.enemyKey = "boss";
    combat.enemyBuff = "spirit";
    const nodes = legacy.mapNodes as Record<string, unknown>[];
    nodes[0].enemy = "normal";

    const restored = createSoloState();
    expect(deserializeSolo(restored, legacy)).toBe(true);

    expect(restored.combat?.enemyKey).toBe("huijin");
    expect(restored.combat?.enemyBuff).toEqual({ kind: "spirit" });
    expect(restored.mapNodes[0].enemy).toBe("jie_toushou");
    // 未知敌人也不能让奖励结算炸掉（按普通档兜底）
    expect(awardBattleReward(restored, "不存在的敌人")).not.toBeNull();
  });
});

describe("控制器按 charId 建局 / 入口阶段", () => {
  it("initSolo(charId) 用该角色的初始卡组并直接进入对局", () => {
    const solo = useSoloController();
    solo.initSolo(16); // 薇斯纳
    expect(solo.soloState.player.charId).toBe(16);
    expect(solo.soloState.player.deck).toEqual(SOLO_CHARACTERS[16].startDeck);
    expect(solo.entryStage.value).toBe("none");
    expect(solo.uiMode.value).toBe("map");
  });

  it("initSolo() 无参仍用默认角色（6），并停在入口子模式选择", () => {
    const solo = useSoloController();
    solo.initSolo(2); // 先换成钟离
    solo.initSolo(); // 无参 → 回落默认角色
    expect(DEFAULT_CHAR_ID).toBe(6);
    expect(solo.soloState.player.charId).toBe(DEFAULT_CHAR_ID);
    expect(solo.entryStage.value).toBe("mode");
  });

  it("入口：mode → chars → 开始（按 charId 开局）", () => {
    const solo = useSoloController();
    solo.initSolo();
    expect(solo.entryStage.value).toBe("mode");
    solo.showCharacterSelect();
    expect(solo.entryStage.value).toBe("chars");
    solo.backToEntry();
    expect(solo.entryStage.value).toBe("mode");
    solo.showCharacterSelect();
    solo.initSolo(4); // 纳西妲
    expect(solo.soloState.player.charId).toBe(4);
    expect(solo.entryStage.value).toBe("none");
  });
});
