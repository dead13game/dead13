// 新内核 × 旧基线:命令回放对拍
//
// 为什么不重新跑 AI 决策:
//   AI 读的是旧 state 结构(skillUses / statusEffects / relations.allyIndex …),
//   而且决策本身消耗随机数。命令回放把「决策」整个拿掉,只验证内核在
//   同一串命令、同一随机序列位置下是否走出同一状态 —— 这正是重构要保证的东西。
//
// 时间轴:基线记录每条命令执行前后的随机数游标(rngBefore / rngAfter),
//   回放时把游标拨到 rngBefore,于是洗牌/暴击等内部随机结果与旧实现逐位一致。

import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

import { createGameState, initGame } from "../flow/setup.js";
import { createClassicMode } from "../modes/classic.js";
import { createContext } from "../flow/context.js";
import { attachTurnEngine } from "../flow/turn.js";
import {
  attack,
  attackTarget,
  defense,
  gamble,
  gambleSubmit,
  skill,
  skillAnswer,
  ally,
  allyTarget,
  betray,
  holyWord,
  cancel,
} from "../flow/commands.js";
import { installReplayRandom } from "./seededRandom.js";
import { projectNext } from "./projection-next.js";
import { firstDiff } from "./compare.js";
import { buildScriptedCases, nextScenarioApi } from "./scenarios.js";
import type { Ctx } from "../types.js";

// ── 回放基线(fixtures/classic-v1.json.gz)的形状 ──────────────
// 基线是旧适配器录制的 JSON:外部输入,先声明形状再逐字段读。

/** 一条命令的参数(基线里出现过这些键,值都是标量/数组) */
interface FixtureArgs {
  targetIndex?: number;
  kind?: string;
  trapIdx?: number;
  baitIdx?: number;
  subSkill?: number;
  order?: number[];
  choice?: string;
}

interface FixtureStep {
  cmd: string;
  type: string;
  args: FixtureArgs;
  /** 该步执行后的投影(projectLegacy 产物) */
  snap: unknown;
  logs: string[];
  sounds: string[];
  rngBefore: number;
  rngAfter: number;
}

interface FixtureConfig {
  id: string;
  seed: number;
  count: number;
  weather: boolean;
  difficulty?: string;
  chars: number[];
  /** 记录时使用的起始回合(可缺省,回放按 1 处理) */
  startRound?: number;
}

interface FixtureTrace {
  id: string;
  config: FixtureConfig;
  initial: unknown;
  steps: FixtureStep[];
  notes: unknown;
  final: unknown;
  finished: boolean;
  truncated: boolean;
  stepCount: number;
  logCount: number;
  /** 录制的随机数序列(回放时逐位取用) */
  rng: number[];
}

interface FixtureCase {
  id: string;
  config: FixtureConfig;
  trace: FixtureTrace;
}

interface Fixture {
  version: number;
  adapter: string;
  recordedAt: string;
  cases: FixtureCase[];
}

/** 回放失败点 */
interface ReplayFailure {
  stepIndex: number;
  cmd: string;
  reason: string;
  path: string;
  base: unknown;
  next: unknown;
}

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.join(HERE, "fixtures", "classic-v1.json.gz");
// 2026-11（VB-21）：天气由固定轮换改为每回合完全随机后，9 条 weather 用例的
// 状态快照按新规则重录（命令序列与 rng 游标保持旧基线；21 条无天气用例逐位一致）。
// 2026-11（T-1）：经典/联赛和平期改为按阶段判定后，16 条「第 4 回合攻击」用例
// （10 条自动 classic + 6 条 script-*）按新规则以 startRound=5 重录 initial /
// 每步 snap·logs·sounds / final（命令序列、args 与 rng 游标保持旧基线；
// 其余 14 条用例逐位一致）。
// 2026-11（牌张守恒修复）：ensure(n) 改为「牌库剩余+墓地」合并洗牌、攻击待决
// cancel/拦截时抽出的牌回牌库后，2 条用例（classic-4p-easy-nw-s2 第 48 步、
// classic-6p-easy-nw-s15 第 62 步，均为攻击被拦截 → 牌回牌库重新洗牌）按新行为
// 重录 initial / 每步 snap·logs·sounds / final（命令序列、args、rng 数组与
// rngBefore/rngAfter 保持旧基线；其余 28 条用例逐位一致）。
// 其余用例仍是旧适配器录制的原始快照。

// 不变量:基线文件由 tests/record 脚本产出,结构见上方 Fixture 声明
const fixture = JSON.parse(
  zlib.gunzipSync(fs.readFileSync(FIXTURE)).toString("utf8"),
) as Fixture;
const scenarioById = new Map(buildScriptedCases().map((c) => [c.id, c]));

const uidByIndex = (ctx: Ctx, index: number | undefined): number | null =>
  ctx.state.players.find((p) => p.index === index)?.uid ?? null;

function runCommand(ctx: Ctx, step: FixtureStep): unknown {
  const a = step.args ?? {};
  // 基线不变量:录制时带 targetIndex 的命令一定有对应玩家、gambleSubmit 一定带齐
  // trapIdx/baitIdx;`!` 只擦类型,运行期仍是原值(与旧回放逐位一致)。
  switch (step.type) {
    case "attack":
      return attack(ctx);
    case "defense":
      return defense(ctx);
    case "gamble":
      return gamble(ctx);
    case "gambleSubmit":
      return gambleSubmit(ctx, a.trapIdx!, a.baitIdx!);
    case "attackTarget":
      return attackTarget(ctx, uidByIndex(ctx, a.targetIndex)!);
    case "skill":
      return skill(ctx);
    case "skillTarget":
      return skillAnswer(ctx, uidByIndex(ctx, a.targetIndex));
    case "nahidaOrder":
      return skillAnswer(ctx, a.order);
    case "liniya":
      return skillAnswer(ctx, {
        targetUid: uidByIndex(ctx, a.targetIndex),
        subSkill: a.subSkill,
      });
    case "caiyueang":
      return skillAnswer(ctx, { choice: a.choice });
    case "ally":
      return ally(ctx);
    case "allyTarget":
      return allyTarget(ctx, uidByIndex(ctx, a.targetIndex)!);
    case "betray":
      return betray(ctx);
    case "holyWord":
      return holyWord(ctx);
    case "resetStep":
    case "unknownStep":
      return cancel(ctx);
    default:
      throw new Error(`未支持的命令类型: ${step.type}`);
  }
}

function replayCase(entry: FixtureCase): ReplayFailure | null {
  const config = entry.config;
  const origin = scenarioById.get(entry.id);
  const rng = installReplayRandom(entry.trace.rng);

  try {
    const state = createGameState();
    const mode = createClassicMode();
    initGame(state, {
      chars: config.chars,
      weather: !!config.weather,
      startRound: config.startRound ?? 1,
      mode,
    });
    if (origin?.applyPlan) origin.applyPlan(nextScenarioApi(state));
    // 旧适配器在 create 时统一标记 AI(投影里含 ai 字段),回放要还原同一状态
    state.players.forEach((p) => {
      p.ai.enabled = true;
      p.ai.difficulty = config.difficulty ?? "easy";
    });

    const ctx = createContext(state);
    attachTurnEngine(ctx);

    let logCursor = 0;
    let soundCursor = 0;

    for (let i = 0; i < entry.trace.steps.length; i++) {
      const step = entry.trace.steps[i];
      rng.seek(step.rngBefore);
      runCommand(ctx, step);

      const snap = projectNext(state);
      const diff = firstDiff(step.snap, snap, "$.snap");
      if (diff) {
        return {
          stepIndex: i,
          cmd: step.cmd,
          reason: diff.reason,
          path: diff.path,
          base: diff.a,
          next: diff.b,
        };
      }

      const logs = state.messageLog.slice(logCursor).map(String);
      logCursor = state.messageLog.length;
      const logDiff = firstDiff(step.logs, logs, "$.logs");
      if (logDiff) {
        return {
          stepIndex: i,
          cmd: step.cmd,
          reason: "日志不同: " + logDiff.reason,
          path: logDiff.path,
          base: logDiff.a,
          next: logDiff.b,
        };
      }

      const queue = state.soundQueue || [];
      const sounds = queue.filter((e) => e.seq > soundCursor).map((e) => e.type);
      soundCursor = queue.length ? queue[queue.length - 1].seq : soundCursor;
      const soundDiff = firstDiff(step.sounds, sounds, "$.sounds");
      if (soundDiff) {
        return {
          stepIndex: i,
          cmd: step.cmd,
          reason: "音效不同: " + soundDiff.reason,
          path: soundDiff.path,
          base: soundDiff.a,
          next: soundDiff.b,
        };
      }
    }

    return null;
  } finally {
    rng.restore();
  }
}

describe("差分对拍:新内核回放旧命令序列", () => {
  for (const entry of fixture.cases) {
    it(entry.id, () => {
      const r = replayCase(entry);
      expect(
        r,
        r
          ? `第 ${r.stepIndex} 步 (${r.cmd}) ${r.reason} @ ${r.path} 旧=${JSON.stringify(r.base)} 新=${JSON.stringify(r.next)}`
          : "",
      ).toBeNull();
    }, 120000);
  }
});
