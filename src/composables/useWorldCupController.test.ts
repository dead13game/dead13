import { describe, it, expect } from "vitest";

import { useWorldCupController } from "./useWorldCupController.js";
import { getCtx, save } from "../game/api.js";
import {
  checkGroupAdvancement,
  recordGroupMatchResult,
} from "../game/worldCup.js";

/**
 * VB-20 回归：世界杯击杀对手后必须离开比赛桌进换人界面。
 *
 * 之前 `createMatchMode` 没把 onAfterCheck 挂到 adapter 上，控制器的
 * `routeAfterCheck` 永不触发，`uiMode` 停在 `match`，界面卡死。
 */
function startGroupMatch() {
  const c = useWorldCupController();
  c.initWorldCup("测试队", 1, ["西班牙", "德国", "巴西"], false);
  return c;
}

/** 在真实局面里把对手打死，并按内核路径跑结束判定 */
function killOpponent(c: ReturnType<typeof useWorldCupController>) {
  const ms = c.matchState.value;
  if (!ms) throw new Error("测试局面没有比赛状态");
  const ctx = getCtx(c.gameState);
  if (!ctx) throw new Error("测试局面没有 ctx");
  const opponent = c.gameState.players.find(
    (p) => p.uid === ms.opponentUid,
  );
  if (!opponent) throw new Error("测试局面缺少对手");
  opponent.alive = false;
  opponent.hp = 0;
  ctx.mode?.checkGameOver?.(ctx);
  return ms;
}

describe("useWorldCupController — 换人名额(T-7)", () => {
  /** 从角色池里挑一个不在排除列表里的 id */
  function pickChar(excluded: number[]): number {
    const id = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 14, 15, 16].find(
      (c) => !excluded.includes(c),
    );
    if (id === undefined) throw new Error("角色池不够用");
    return id;
  }

  it("小组赛也能换人：玩家次数 -1，对手次数不变", () => {
    const c = startGroupMatch();
    const ms = killOpponent(c);
    expect(ms.substitutionsLeft).toBe(3);
    expect(ms.opponentSubstitutionsLeft).toBe(3);

    const newCharId = pickChar([ms.playerCharId, ms.opponentCharId]);
    c.handleSubstitution(newCharId);

    const after = c.matchState.value;
    if (!after) throw new Error("换人后应仍有比赛状态");
    expect(after.playerCharId).toBe(newCharId);
    expect(after.substitutionsLeft).toBe(2);
    expect(after.opponentSubstitutionsLeft).toBe(3);
    expect(after.substitutionPending).toBe(false);
    expect(c.uiMode.value).toBe("match");
    const player = c.gameState.players.find(
      (p) => p.uid === after.playerUid,
    );
    expect(player?.characterId).toBe(newCharId);
  });

  it("手动双步换人：双方各扣一次，互不影响", () => {
    const c = startGroupMatch();
    const ms = killOpponent(c);
    const playerPick = pickChar([ms.playerCharId, ms.opponentCharId]);
    c.handlePlayerSubstitution(playerPick);
    expect(ms.substitutionsLeft).toBe(2);
    expect(c.opponentSubPending.value).toBe(true);

    const oppPick = pickChar([playerPick, ms.opponentCharId]);
    c.handleOpponentSubstitution(oppPick);

    const after = c.matchState.value;
    if (!after) throw new Error("换人后应仍有比赛状态");
    expect(after.substitutionsLeft).toBe(2);
    expect(after.opponentSubstitutionsLeft).toBe(2);
    expect(after.opponentCharId).toBe(oppPick);
    expect(c.opponentSubPending.value).toBe(false);
    expect(c.uiMode.value).toBe("match");
    const opponent = c.gameState.players.find(
      (p) => p.uid === after.opponentUid,
    );
    expect(opponent?.characterId).toBe(oppPick);
  });
});

describe("useWorldCupController — 击杀后换人(VB-20)", () => {
  it("小组赛击杀对手 → 进入换人界面，而不是卡在比赛桌", () => {
    const c = startGroupMatch();
    expect(c.uiMode.value).toBe("match");

    const ms = killOpponent(c);

    expect(ms.substitutionPending).toBe(true);
    expect(ms.score).toEqual([1, 0]);
    expect(c.uiMode.value).toBe("substitution");
  });

  it("跳过换人 → 新一命继续比赛（回合 +1，双方满血）", () => {
    const c = startGroupMatch();
    const ms = killOpponent(c);
    const before = ms.matchRound;

    c.handleSkipSubstitution();

    expect(c.uiMode.value).toBe("match");
    const after = c.matchState.value;
    if (!after) throw new Error("换人后应仍有比赛状态");
    expect(after.matchRound).toBe(before + 1);
    expect(after.substitutionPending).toBe(false);
    expect(c.gameState.players.every((p) => p.alive)).toBe(true);
    expect(c.gameState.players.every((p) => p.hp === p.maxHp)).toBe(true);
  });
});

describe("useWorldCupController — 同角色命名(KB-7)", () => {
  it("双方同角色时两队队名不互相覆盖（按 uid 命名）", () => {
    const c = startGroupMatch();
    // 强制对手与玩家同角色：重开第 1 场小组赛，对手角色指向玩家角色
    c.wcState._groupOpponentChars = [1, 1, 1];
    c.startNextGroupMatch(1);

    const ms = c.matchState.value;
    if (!ms) throw new Error("重开后应仍有比赛状态");
    expect(ms.opponentCharId).toBe(ms.playerCharId);

    const player = c.gameState.players.find((p) => p.uid === ms.playerUid);
    const opponent = c.gameState.players.find((p) => p.uid === ms.opponentUid);
    expect(player?.name).toBe("测试队");
    expect(opponent?.name).toBe("西班牙");
    expect(c.currentPlayerName.value).toBe("测试队");
    expect(c.currentOpponentName.value).toBe("西班牙");
    expect(c.currentPlayerName.value).not.toBe(c.currentOpponentName.value);
  });
});

describe("useWorldCupController — 小组赛同分不再加赛", () => {
  it("三场小组赛打完直接进积分榜，不带加赛状态", () => {
    const c = startGroupMatch();
    // 玩家三场全负 → 0 分必然垫底（三支 AI 各从玩家身上拿一胜）
    recordGroupMatchResult(c.wcState, 0, "away");
    recordGroupMatchResult(c.wcState, 1, "away");
    recordGroupMatchResult(c.wcState, 2, "away");

    // 没有下一场小组赛 → finishGroupStage
    c.startNextGroupMatch();

    expect(c.uiMode.value).toBe("standings");
    expect(c.wcState._groupFinished).toBe(true);
    expect(c.wcState.groupStandings).toHaveLength(4);

    const adv = checkGroupAdvancement(c.wcState);
    // 出线判定只暴露 advanced/rank，没有加赛标记
    expect(Object.keys(adv).sort()).toEqual(["advanced", "rank"]);
    expect(c.wcState._playerRank).toBe(adv.rank);
    expect(c.wcState._advanced).toBe(adv.advanced);
    expect(adv.rank).toBe(4);
    expect(adv.advanced).toBe(false);
  });
});

describe("useWorldCupController — 读档兼容", () => {
  it("读档 matchState 缺 isGroupStage：按 wcState.phase 判定，不得把小组赛当淘汰赛", () => {
    const c = startGroupMatch();
    const ms = c.matchState.value;
    if (!ms) throw new Error("测试局面没有比赛状态");

    // 模拟旧档：matchState 段没有 isGroupStage 字段
    const savedMatch = JSON.parse(JSON.stringify(ms)) as Record<string, unknown>;
    delete savedMatch.isGroupStage;
    const savedWcState = JSON.parse(
      JSON.stringify(c.wcState),
    ) as Record<string, unknown>;

    const restoredController = useWorldCupController();
    const ok = restoredController.restoreWorldCup({
      gameState: save(c.gameState),
      wcSetup: {},
      wcState: savedWcState,
      matchState: savedMatch,
    });

    expect(ok).toBe(true);
    expect(restoredController.wcState.phase).toBe("group");
    expect(restoredController.matchState.value?.isGroupStage).toBe(true);
  });
});
