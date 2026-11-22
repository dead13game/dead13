import { describe, it, expect } from "vitest";

import {
  createWorldCupState,
  initGroupMatches,
  initKnockoutOpponent,
  advanceKnockoutRound,
  getKnockoutRoundName,
  calculateGroupStandings,
  checkGroupAdvancement,
  recordGroupMatchResult,
  getPlayerMatchOrdinal,
  getNextPlayerGroupMatch,
} from "./worldCup.js";
import { KNOCKOUT_OPPONENT_POOLS } from "./worldCupConstants.js";
import type { GroupMatchOutcome, WorldCupState } from "./worldCup.js";

function newState(): WorldCupState {
  const state = createWorldCupState("我的队", ["甲队", "乙队", "丙队"]);
  initGroupMatches(state);
  return state;
}

describe("世界杯 v3.5 对手名单", () => {
  it("createWorldCupState 记录整届战绩容器与已交手球队", () => {
    const state = newState();
    expect(state.matchHistory).toEqual([]);
    expect(state._usedOpponents).toEqual(["甲队", "乙队", "丙队"]);
  });

  it("R16/QF/SF/Final 各自从对应名单抽取", () => {
    for (const round of ["R16", "QF", "SF", "Final"] as const) {
      const state = newState();
      state.knockoutRound = round;
      // 把名单里其他球队都标记为本届已交手，只留一支
      const pool = KNOCKOUT_OPPONENT_POOLS[round];
      state._usedOpponents = pool.slice(1);
      const opponent = initKnockoutOpponent(state);
      expect(opponent.name).toBe(pool[0]);
      expect(opponent.emoji).toBeTruthy();
      expect(opponent.charId).not.toBe(12);
    }
  });

  it("名单抽空后仍能开出对手（退回整份名单）", () => {
    const state = newState();
    state.knockoutRound = "QF";
    state._usedOpponents = [...KNOCKOUT_OPPONENT_POOLS.QF];
    const opponent = initKnockoutOpponent(state);
    expect(KNOCKOUT_OPPONENT_POOLS.QF).toContain(opponent.name);
  });

  it("淘汰赛中文名使用八分之一决赛", () => {
    expect(getKnockoutRoundName("R16")).toBe("八分之一决赛");
    expect(getKnockoutRoundName("QF")).toBe("四分之一决赛");
  });

  it("advanceKnockoutRound 进入 R16 并生成 R16 名单内的对手", () => {
    const state = newState();
    advanceKnockoutRound(state);
    expect(state.knockoutRound).toBe("R16");
    expect(KNOCKOUT_OPPONENT_POOLS.R16).toContain(state.knockoutOpponent!.name);
    expect(state._usedOpponents).toContain(state.knockoutOpponent!.name);

    advanceKnockoutRound(state);
    expect(state.knockoutRound).toBe("QF");
    expect(KNOCKOUT_OPPONENT_POOLS.QF).toContain(state.knockoutOpponent!.name);
  });
});

describe("世界杯小组赛积分", () => {
  it("三场小组赛结束后计算积分榜与出线判定", () => {
    const state = newState();
    // 玩家赢下三场
    recordGroupMatchResult(state, 0, "home");
    recordGroupMatchResult(state, 1, "home");
    recordGroupMatchResult(state, 2, "home");
    // 其余比赛补上结果
    state.groupMatches.slice(3).forEach((m) => {
      m.result = "draw";
      m.played = true;
    });
    const standings = calculateGroupStandings(state);
    expect(standings).toHaveLength(4);
    expect(standings[0].isPlayer).toBe(true);
    const { advanced, rank } = checkGroupAdvancement(state);
    expect(advanced).toBe(true);
    expect(rank).toBe(1);
  });
});

describe("世界杯玩家场次序号", () => {
  it("不依赖 groupMatches 下标：非玩家场次排到前面也能取对对手角色序号", () => {
    const state = newState();
    const aiMatch = state.groupMatches.pop();
    if (!aiMatch) throw new Error("测试局面缺少小组赛");
    state.groupMatches.unshift(aiMatch);

    const firstPlayerIdx = getNextPlayerGroupMatch(state);
    expect(firstPlayerIdx).toBe(1);
    expect(getPlayerMatchOrdinal(state, firstPlayerIdx)).toBe(0);

    state.groupMatches[firstPlayerIdx].played = true;
    const secondPlayerIdx = getNextPlayerGroupMatch(state);
    expect(secondPlayerIdx).toBe(2);
    expect(getPlayerMatchOrdinal(state, secondPlayerIdx)).toBe(1);
  });
});

describe("世界杯小组赛同分规则（确定性，不加赛）", () => {  /** 直接记一场已结束的小组赛（部分赛程用于拉开净胜球，见下面说明） */
  function play(
    state: WorldCupState,
    home: number,
    away: number,
    result: GroupMatchOutcome,
  ) {
    const match = state.groupMatches.find(
      (m) => m.home === home && m.away === away,
    );
    if (!match) throw new Error(`小组赛没有 ${home}-${away} 这场比赛`);
    match.result = result;
    match.played = true;
  }

  /*
   * 计分口径提醒：小组赛赢方固定 1-0、平局 0-0，所以打满 3 场的球队
   * 净胜球 = 胜场 - 负场、进球 = 胜场；同分球队在满轮数据里净胜球必然相同。
   * 为了单独验证「同分时玩家优先，其余看净胜球」这条比较规则，
   * 下面的用例用同一个小组的**部分赛程**（各队场次不等）来制造净胜球差。
   */
  it("玩家与 AI 同分：玩家排名优先（净胜球更低也晋级）", () => {
    const state = newState();
    // 甲队(1) 2 胜 6 分；玩家(0) 1 胜 1 负 3 分、净胜球 0；
    // 乙队(2) 1 胜 3 分、净胜球 +1；丙队(3) 全负 0 分。
    play(state, 0, 1, "away"); // 玩家负甲队
    play(state, 0, 3, "home"); // 玩家胜丙队
    play(state, 1, 3, "home"); // 甲队胜丙队
    play(state, 2, 3, "home"); // 乙队胜丙队

    const standings = calculateGroupStandings(state);
    const player = standings.find((t) => t.isPlayer);
    const second = standings.find((t) => t.index === 2);
    if (!player || !second) throw new Error("积分榜缺少球队");
    const gd = (t: { goalsFor: number; goalsAgainst: number }) =>
      t.goalsFor - t.goalsAgainst;

    expect(player.points).toBe(3);
    expect(second.points).toBe(3);
    // 乙队净胜球更高，旧规则会排在玩家前面
    expect(gd(second)).toBeGreaterThan(gd(player));
    // 同分 → 玩家优先
    expect(standings[1].isPlayer).toBe(true);
    expect(standings.indexOf(player)).toBeLessThan(standings.indexOf(second));

    const { advanced, rank } = checkGroupAdvancement(state);
    expect(rank).toBe(2);
    expect(advanced).toBe(true);
  });

  it("AI 与 AI 同分：按净胜球/进球排序；全同保持种子序", () => {
    // (a) 净胜球不同：乙队(2) 净胜球 +1 排在丙队(3) 净胜球 0 之前
    const state = newState();
    play(state, 0, 1, "home"); // 玩家胜甲队
    play(state, 0, 3, "home"); // 玩家胜丙队
    play(state, 1, 2, "away"); // 乙队胜甲队
    play(state, 1, 3, "away"); // 丙队胜甲队

    const standings = calculateGroupStandings(state);
    const second = standings.find((t) => t.index === 2);
    const third = standings.find((t) => t.index === 3);
    if (!second || !third) throw new Error("积分榜缺少球队");
    expect(second.points).toBe(3);
    expect(third.points).toBe(3);
    expect(second.goalsFor - second.goalsAgainst).toBeGreaterThan(
      third.goalsFor - third.goalsAgainst,
    );
    expect(standings.indexOf(second)).toBeLessThan(standings.indexOf(third));

    // (b) 全同（3 队同分且净胜球/进球一致）→ 保持 groupTeams 的种子序
    const full = newState();
    play(full, 0, 1, "home");
    play(full, 0, 2, "home");
    play(full, 0, 3, "home");
    play(full, 1, 2, "home"); // 甲胜乙
    play(full, 2, 3, "home"); // 乙胜丙
    play(full, 1, 3, "away"); // 丙胜甲
    const aiStandings = calculateGroupStandings(full);
    // 三支 AI 全为 3 分 / 净胜球 -1 / 进球 1，稳定排序保持种子序 1,2,3
    expect(aiStandings.map((r) => r.index)).toEqual([0, 1, 2, 3]);
  });

  it("3 队同分：玩家优先，其余按净胜球/进球", () => {
    const state = newState();
    // 玩家(0)、甲队(1)、乙队(2) 均 3 分；甲/乙净胜球 +1，玩家净胜球 0。
    // 旧规则玩家会掉到第 3 名（净胜球垫底），新规则玩家排第 1。
    play(state, 0, 1, "away"); // 玩家负甲队
    play(state, 0, 3, "home"); // 玩家胜丙队
    play(state, 2, 3, "home"); // 乙队胜丙队

    const standings = calculateGroupStandings(state);
    const tied = standings.filter((t) => t.points === 3);
    expect(tied).toHaveLength(3);
    expect(standings[0].isPlayer).toBe(true);
    // 甲、乙同分同净胜球同进球 → 保持种子序（甲 1 在乙 2 之前）
    expect(standings.map((t) => t.index).slice(0, 3)).toEqual([0, 1, 2]);

    const { advanced, rank } = checkGroupAdvancement(state);
    expect(rank).toBe(1);
    expect(advanced).toBe(true);
  });
});

describe("世界杯小组赛对手名单", () => {
  it("玩家队名与 AI 队重名时小组不出现两支同名队", () => {
    // 外部传入的对手名可能撞上玩家队名
    const state = createWorldCupState("我的队", ["我的队", "乙队", "丙队"]);
    const names = state.groupTeams.map((t) => t.name);

    expect(names).toHaveLength(4);
    expect(new Set(names).size).toBe(names.length);
    expect(names[0]).toBe("我的队");
    // 剔除重名后不足 3 支，用「对手N」补位
    expect(names.slice(1)).toEqual(["乙队", "丙队", "对手1"]);
    expect(state._usedOpponents).toEqual(["乙队", "丙队", "对手1"]);
  });
});
