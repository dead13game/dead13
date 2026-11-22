import { describe, it, expect } from "vitest";
import { createSoloState, deserializeSolo, serializeSolo } from "./solo.js";
import {
  SOLO_EVENTS,
  EVENT_POOL,
  applyEventOption,
  checkHint,
  checkSuccessRate,
  rollEventForChapter,
} from "./soloEvents.js";
import { CARD_RARITY, SOLO_CARDS } from "./soloConstants.js";
import { SOLO_CHAPTERS } from "./soloChapters.js";
import { useSoloController } from "../useSoloController.js";
import type { SoloEventCheckOption, SoloEventDef, SoloState } from "./types.js";

/** 12 个事件 id（3 章 × 4） */
const ALL_EVENT_IDS = [
  "hunter",
  "merchant",
  "duzhuo",
  "wuqi",
  "quanshi",
  "midi",
  "shangbing",
  "dangpu",
  "shoumen",
  "paimai",
  "choujia",
  "jiu",
];

/** 构造一个检定选项（只在测试里调 checkHint / checkSuccessRate，不参与结算） */
function checkOpt(
  attr: "str" | "mag" | "def",
  dc: number,
): SoloEventCheckOption {
  return { text: "测试检定", type: "check", attr, dc, success: {}, fail: {} };
}

/** 按 need = dc - 属性 反推 dc（need 落在 1-13 之外也照算） */
function optWithNeed(state: SoloState, need: number): SoloEventCheckOption {
  return checkOpt("str", state.player.attrs.str + need);
}

describe("solo 事件池（12 个，按章 4 个）", () => {
  it("共 12 个事件，id 与定义一一对应", () => {
    expect(Object.keys(SOLO_EVENTS)).toHaveLength(12);
    expect(Object.keys(SOLO_EVENTS).sort()).toEqual([...ALL_EVENT_IDS].sort());
    for (const id of ALL_EVENT_IDS) {
      expect(SOLO_EVENTS[id].id).toBe(id);
    }
  });

  it("每章 4 个事件，EVENT_POOL 与事件的 chapter 字段互相吻合", () => {
    for (const chapter of [1, 2, 3] as const) {
      const pool = EVENT_POOL[chapter];
      expect(pool).toHaveLength(4);
      for (const id of pool) {
        expect(SOLO_EVENTS[id], id).toBeDefined();
        expect(SOLO_EVENTS[id].chapter).toBe(chapter);
      }
      const inChapter = Object.values(SOLO_EVENTS).filter(
        (ev) => ev.chapter === chapter,
      );
      expect(inChapter.map((ev) => ev.id).sort()).toEqual([...pool].sort());
    }
    // 池子覆盖全部 12 个事件，无重复、无遗漏
    const pooled = [1, 2, 3].flatMap((c) => EVENT_POOL[c as 1 | 2 | 3]);
    expect(pooled).toHaveLength(12);
    expect([...pooled].sort()).toEqual([...ALL_EVENT_IDS].sort());
  });

  it("每个事件 ≥3 个选项，且至少 1 个检定选项（含 attr / dc / success / fail）", () => {
    for (const id of ALL_EVENT_IDS) {
      const ev = SOLO_EVENTS[id];
      expect(ev.options.length, id).toBeGreaterThanOrEqual(3);
      const checks = ev.options.filter((opt) => opt.type === "check");
      expect(checks.length, id).toBeGreaterThanOrEqual(1);
      for (const opt of checks) {
        expect(["str", "mag", "def"], `${id}/${opt.text}`).toContain(opt.attr);
        expect(opt.dc, `${id}/${opt.text}`).toBeGreaterThan(0);
        expect(opt.success, `${id}/${opt.text}`).toBeDefined();
        expect(opt.fail, `${id}/${opt.text}`).toBeDefined();
      }
      // 标题 / 描述 / 选项文案都不显示 DC
      expect(ev.title).not.toContain("DC");
      expect(ev.desc).not.toContain("DC");
      for (const opt of ev.options) expect(opt.text).not.toContain("DC");
    }
  });

  it("章节节点表里的事件节点不带 eventId（进节点时按章抽池）", () => {
    const eventNodes = SOLO_CHAPTERS.flatMap((c) => c.nodes).filter(
      (n) => n.type === "event",
    );
    expect(eventNodes.length).toBe(5); // 9 / 9 / 8 节点表里共 5 个事件节点
    for (const node of eventNodes) expect(node.eventId).toBeUndefined();
  });
});

describe("solo 事件抽取（rollEventForChapter）", () => {
  it("同章连续抽两次不重复，并写进 usedEvents", () => {
    const s = createSoloState();
    s.chapter = 1;
    const first = rollEventForChapter(s);
    const second = rollEventForChapter(s);
    expect(first.chapter).toBe(1);
    expect(second.chapter).toBe(1);
    expect(first.id).not.toBe(second.id);
    expect(s.usedEvents).toEqual([first.id, second.id]);
  });

  it("每章都能抽出本章事件（不串池）", () => {
    for (const chapter of [1, 2, 3] as const) {
      const s = createSoloState();
      s.chapter = chapter;
      const ev = rollEventForChapter(s);
      expect(EVENT_POOL[chapter]).toContain(ev.id);
      expect(ev.chapter).toBe(chapter);
    }
  });

  it("章节号越界（脏存档）回落到第 1 章池且不崩", () => {
    const s = createSoloState();
    s.chapter = 99;
    const ev = rollEventForChapter(s);
    expect(EVENT_POOL[1]).toContain(ev.id);
  });

  it("池抽空后仍返回事件（保底首个事件）且不重复记入 usedEvents", () => {
    const s = createSoloState();
    s.chapter = 2;
    const drawn = new Set<string>();
    for (let i = 0; i < 4; i++) drawn.add(rollEventForChapter(s).id);
    expect(drawn.size).toBe(4);
    expect(s.usedEvents).toHaveLength(4);
    const fallback = rollEventForChapter(s); // 第 5 抽：池已空
    expect(fallback.id).toBe(EVENT_POOL[2][0]);
    expect(s.usedEvents).toHaveLength(4); // 保底不再写入
  });

  it("建局 usedEvents 为空；旧档缺失时读档补 []", () => {
    const s = createSoloState();
    expect(s.usedEvents).toEqual([]);
    const raw = serializeSolo(s) as Record<string, unknown>;
    delete raw.usedEvents;
    const restored = createSoloState();
    deserializeSolo(restored, raw);
    expect(restored.usedEvents).toEqual([]);
    expect(() => rollEventForChapter(restored)).not.toThrow();
  });
});

describe("solo 事件新效果", () => {
  it("attrPoint：待分配属性点 +N", () => {
    const s = createSoloState();
    s.player.hp = s.player.maxHp;
    const r = applyEventOption(s, "quanshi", 2); // 帮他把院子收拾了：hp -6, attrPoint 1
    expect(r.ok).toBe(true);
    expect(s.player.pendingAttrPoints).toBe(1);
    expect(s.player.hp).toBe(s.player.maxHp - 6);
  });

  it("addRandomCard：按稀有度发 2 张，gainedCard 用逗号拼接", () => {
    const s = createSoloState();
    s.player.gold = 100;
    const r = applyEventOption(s, "midi", 0); // 付 30 金，2 张 common
    expect(r.ok).toBe(true);
    expect(s.player.gold).toBe(70);
    const ids = (r.outcome?.gainedCard ?? "").split(",").filter((id) => id);
    expect(ids).toHaveLength(2);
    for (const id of ids) {
      expect(SOLO_CARDS[id]).toBeDefined();
      expect(CARD_RARITY[id]).toBe("common");
      expect(s.player.deck[id] ?? 0).toBeGreaterThanOrEqual(1);
    }
  });

  it("addCardByType：按卡类型发 1 张", () => {
    const s = createSoloState();
    s.player.gold = 100;
    const r = applyEventOption(s, "duzhuo", 2); // 买旧牌：gold -5, physical ×1
    expect(r.ok).toBe(true);
    expect(s.player.gold).toBe(95);
    const id = r.outcome?.gainedCard ?? "";
    expect(id).not.toBe("");
    expect(SOLO_CARDS[id].type).toBe("physical");
    expect(s.player.deck[id] ?? 0).toBeGreaterThanOrEqual(1);
  });

  it("healFull：HP 回满", () => {
    const s = createSoloState();
    s.player.gold = 100;
    s.player.hp = 5;
    const r = applyEventOption(s, "jiu", 0); // 花 25 金喝个痛快：gold -25, healFull
    expect(r.ok).toBe(true);
    expect(s.player.gold).toBe(75);
    expect(s.player.hp).toBe(s.player.maxHp);
    expect(r.outcome?.healFull).toBe(true);
  });

  it("addRandomCard 不会发到 exclusive 的非本角色卡", () => {
    const s = createSoloState(16); // 薇斯纳：exclusive 6 的卡（铸盾术 / 旧卡狂怒）不可发
    expect(s.player.charId).toBe(16);
    const exclusiveOfOther = (id: string): boolean => {
      const card = SOLO_CARDS[id];
      return card.exclusive !== undefined && card.exclusive !== s.player.charId;
    };
    for (let i = 0; i < 200; i++) {
      const r = applyEventOption(s, "midi", 0); // 2 张 common（common 池里含 exclusive 卡）
      expect(r.ok).toBe(true);
      for (const id of (r.outcome?.gainedCard ?? "").split(",").filter((x) => x)) {
        expect(exclusiveOfOther(id), id).toBe(false);
      }
    }
  });

  it("addCardByType 不会发到 exclusive 的非本角色卡", () => {
    const s = createSoloState(16);
    for (let i = 0; i < 100; i++) {
      const r = applyEventOption(s, "duzhuo", 2); // physical ×1
      const id = r.outcome?.gainedCard ?? "";
      const card = SOLO_CARDS[id];
      expect(card.exclusive !== undefined && card.exclusive !== s.player.charId).toBe(
        false,
      );
    }
  });

  it("事件扣血致死仍置 gameOver", () => {
    const s = createSoloState();
    s.player.hp = 3; // 护院拳师 C 项 hp -6
    const r = applyEventOption(s, "quanshi", 2);
    expect(r.ok).toBe(true);
    expect(s.player.hp).toBe(0);
    expect(s.gameOver).toBe(true);
    expect(r.outcome?.dead).toBe(true);
  });

  it("结算结果不写回事件定义（跨局 / 跨选项不串状态）", () => {
    const def = SOLO_EVENTS.quanshi.options[2];
    const s = createSoloState();
    s.player.hp = 3;
    applyEventOption(s, "quanshi", 2); // 触发 dead
    expect(def.dead).toBeUndefined();
    expect(def.removedCard).toBeUndefined();
    // 干净局面再结算同一选项：结果对象不应带着上一局的 dead
    const s2 = createSoloState();
    const r2 = applyEventOption(s2, "quanshi", 2);
    expect(r2.outcome?.dead).toBeUndefined();
    expect(s2.gameOver).toBe(false);
  });
});

describe("检定提示（界面不显示 DC）", () => {
  it("checkHint：必定成功 / 需 N 点以上 / 几乎不可能", () => {
    const s = createSoloState(); // attrs 2/2/2
    s.player.attrs.str = 20;
    expect(checkHint(s, optWithNeed(s, -18))).toBe("力量 · 必定成功");
    s.player.attrs.str = 2;
    expect(checkHint(s, optWithNeed(s, 1))).toBe("力量 · 必定成功");
    expect(checkHint(s, optWithNeed(s, 8))).toBe("力量 · 需 8 点以上");
    expect(checkHint(s, optWithNeed(s, 13))).toBe("力量 · 需 13 点以上");
    expect(checkHint(s, optWithNeed(s, 14))).toBe("力量 · 几乎不可能");
    expect(checkHint(s, optWithNeed(s, 28))).toBe("力量 · 几乎不可能");
    // 属性名前缀跟随 attr
    expect(checkHint(s, checkOpt("mag", s.player.attrs.mag + 5))).toBe(
      "法力 · 需 5 点以上",
    );
    expect(checkHint(s, checkOpt("def", s.player.attrs.def + 5))).toBe(
      "防御 · 需 5 点以上",
    );
  });

  it("checkHint：非检定选项返回空串", () => {
    const s = createSoloState();
    const fixed = SOLO_EVENTS.hunter.options[0];
    expect(checkHint(s, fixed)).toBe("");
    expect(checkSuccessRate(s, fixed)).toBe(0);
  });

  it("checkSuccessRate：need=1→1 / need=14→0 / need=8≈0.524", () => {
    const s = createSoloState();
    expect(checkSuccessRate(s, optWithNeed(s, 1))).toBe(1);
    expect(checkSuccessRate(s, optWithNeed(s, 0))).toBe(1);
    expect(checkSuccessRate(s, optWithNeed(s, -5))).toBe(1);
    expect(checkSuccessRate(s, optWithNeed(s, 14))).toBe(0);
    expect(checkSuccessRate(s, optWithNeed(s, 28))).toBe(0);
    // need=8：k=6 → 6/13 + 7/52 × 6/13 = 0.5237
    expect(checkSuccessRate(s, optWithNeed(s, 8))).toBeCloseTo(
      6 / 13 + (7 / 52) * (6 / 13),
      10,
    );
    expect(checkSuccessRate(s, optWithNeed(s, 8))).toBeCloseTo(0.524, 3);
  });

  it("checkSuccessRate：中间值随 need 单调递减", () => {
    const s = createSoloState();
    let prev = 1;
    for (let need = 2; need <= 13; need++) {
      const p = checkSuccessRate(s, optWithNeed(s, need));
      expect(p).toBeGreaterThan(0);
      expect(p).toBeLessThan(prev);
      prev = p;
    }
  });
});

describe("控制器接线（进入事件节点 / 结算 / 推进）", () => {
  it("进入事件节点自动抽池并写入 usedEvents，结算后推进到下一节点", () => {
    const solo = useSoloController();
    solo.initSolo(6);
    const state = solo.soloState;
    expect(state.mapNodes[1]).toEqual({ type: "event" }); // 第 1 章第 2 节点是事件
    state.nodeIndex = 1;
    solo.enterNode();
    expect(solo.uiMode.value).toBe("event");
    const ev = state.pendingEvent;
    if (!ev) throw new Error("进入事件节点后未锁定事件");
    expect(EVENT_POOL[1]).toContain(ev.id);
    expect(state.usedEvents).toEqual([ev.id]);
    // 重复进入同一节点不重复抽池
    solo.enterNode();
    expect(state.pendingEvent?.id).toBe(ev.id);
    expect(state.usedEvents).toEqual([ev.id]);
    // 首个选项必定可结算（第 1 章事件的 A 项都不会致死）
    const r = solo.resolveEventOption(0);
    expect(r.ok).toBe(true);
    expect(r.option?.text).toBe(ev.options[0].text);
    solo.goNext(); // 前往下一节点：清掉待展示事件并进入下一个战斗节点
    expect(state.nodeIndex).toBe(2);
    expect(state.pendingEvent).toBeNull();
    expect(solo.uiMode.value).toBe("battle");
  });

  it("旧档节点带 eventId 时沿用该事件（兼容）", () => {
    const solo = useSoloController();
    solo.initSolo(6);
    const state = solo.soloState;
    state.mapNodes[1] = { type: "event", eventId: "merchant" };
    state.nodeIndex = 1;
    solo.enterNode();
    expect(state.pendingEvent?.id).toBe("merchant");
    expect(state.usedEvents).toEqual([]); // 旧档路径不写事件池
  });
});

describe("事件定义合法（每个事件都能被结算）", () => {
  it("每个事件的每个选项都能结算且不抛错", () => {
    const defs: SoloEventDef[] = ALL_EVENT_IDS.map((id) => SOLO_EVENTS[id]);
    for (const ev of defs) {
      ev.options.forEach((opt, idx) => {
        const s = createSoloState();
        s.player.gold = 999;
        s.player.hp = s.player.maxHp;
        s.player.deck = { mengji: 3 }; // 保证 removeRandom 有卡可删
        expect(() => applyEventOption(s, ev.id, idx), `${ev.id}#${idx}`).not.toThrow();
      });
    }
  });
});
