import { describe, it, expect } from "vitest";

import { useWorldCupController } from "./useWorldCupController.js";
import { getCtx } from "../game/api.js";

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
