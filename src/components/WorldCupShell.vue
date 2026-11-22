<template>
  <div class="wc-shell">
    <!-- 比赛进行中：显示游戏 + 记分牌 -->
    <template v-if="uiMode === 'match' || uiMode === 'substitution'">
      <div @click="onScoreboardClick">
        <WorldCupScoreboard
          :player-name="currentPlayerName"
          :opponent-name="currentOpponentName"
          :score="matchState?.score || [0, 0]"
          :match-round="matchState?.matchRound || 1"
          :max-rounds="matchState?.maxRounds || 90"
          :is-group-stage="matchState?.isGroupStage || false"
          :is-extra-time="matchState?.isExtraTime || false"
          :subs-left="matchState?.substitutionsLeft ?? 0"
          :opponent-subs-left="matchState?.opponentSubstitutionsLeft ?? 0"
          :can-sub="subsAvailable"
          :stage-label="stageLabel"
          :penalty="matchState?.penalty || null"
          @substitute="uiMode = 'substitution'"
        />
      </div>

      <!-- 保存并退出按钮（世界杯模式独立按钮） -->
      <button class="wc-save-btn" @click="onWCSaveAndQuit" title="保存并退出">
        💾
      </button>

      <!-- 游戏主界面 -->
      <GameShell
        ref="gameShellRef"
        :state="gameState"
        :world-cup-mode="true"
        @restart="resetWorldCup"
        @saveAndQuit="handleWCSave"
      />

      <!-- 换人面板（覆盖在游戏上方） -->
      <div v-if="uiMode === 'substitution'" class="wc-shell__overlay">
        <WorldCupSubstitution
          :current-char-id="
            opponentSubPending
              ? matchState?.opponentCharId || ''
              : matchState?.playerCharId || ''
          "
          :current-char-name="
            opponentSubPending ? opponentCharName : currentCharName
          "
          :opponent-char-id="
            opponentSubPending
              ? matchState?.playerCharId || ''
              : matchState?.opponentCharId || ''
          "
          :subs-left="
            opponentSubPending
              ? matchState?.opponentSubstitutionsLeft ?? 0
              : matchState?.substitutionsLeft ?? 0
          "
          :sub-title="opponentSubPending ? '对手换人' : '玩家换人'"
          @confirm="onSubConfirm"
          @skip="onSubSkip"
        />
      </div>
    </template>

    <!-- 点球大战 -->
    <template v-else-if="uiMode === 'penalty'">
      <WorldCupScoreboard
        :player-name="currentPlayerName"
        :opponent-name="currentOpponentName"
        :score="matchState?.score || [0, 0]"
        :match-round="120"
        :max-rounds="120"
        :is-extra-time="true"
        :subs-left="0"
        :can-sub="false"
        stage-label="点球大战"
        :penalty="matchState?.penalty || null"
      />
      <div class="wc-penalty">
        <h2>⚽ 点球大战</h2>
        <p class="wc-penalty__score">
          {{ matchState?.penalty?.playerScore || 0 }}
          :
          {{ matchState?.penalty?.opponentScore || 0 }}
          （先得5分者胜）
        </p>
        <div v-if="penaltyRound" class="wc-penalty__round">
          <div class="wc-penalty__cards">
            <div>
              <p>你的牌：</p>
              <span
                v-for="(c, i) in penaltyRound.playerCards"
                :key="'p' + i"
                class="wc-penalty__card"
              >
                {{ c.rank }}{{ c.suit }}
              </span>
              <p class="wc-penalty__sum">合计：{{ penaltyRound.playerSum }}</p>
            </div>
            <div class="wc-penalty__vs">VS</div>
            <div>
              <p>对手的牌：</p>
              <span
                v-for="(c, i) in penaltyRound.opponentCards"
                :key="'o' + i"
                class="wc-penalty__card"
              >
                {{ c.rank }}{{ c.suit }}
              </span>
              <p class="wc-penalty__sum">
                合计：{{ penaltyRound.opponentSum }}
              </p>
            </div>
          </div>
          <p
            class="wc-penalty__result"
            :class="{
              'wc-penalty__result--win': penaltyRound.winner === 0,
              'wc-penalty__result--lose': penaltyRound.winner === 1,
            }"
          >
            {{
              penaltyRound.winner === 0
                ? "本轮你赢了！"
                : penaltyRound.winner === 1
                  ? "本轮对手赢了！"
                  : "本轮平手"
            }}
          </p>
        </div>
        <button v-if="!penaltyDone" class="wc-btn" @click="onPenaltyRound">
          抽牌比点
        </button>
        <button v-else class="wc-btn wc-btn--next" @click="onFinishPenalty">
          查看结果
        </button>
      </div>
    </template>

    <!-- 比赛结果 -->
    <template v-else-if="uiMode === 'matchResult'">
      <div class="wc-result">
        <h2 class="wc-result__title">
          {{ matchResult?.stage || "比赛" }} 结束
        </h2>
        <p class="wc-result__score">
          {{ currentPlayerName }}
          <strong>{{ matchResult?.score?.[0] || 0 }}</strong>
          :
          <strong>{{ matchResult?.score?.[1] || 0 }}</strong>
          {{ currentOpponentName }}
        </p>
        <p
          class="wc-result__verdict"
          :class="{
            'wc-result__verdict--win': matchResult?.winner === 0,
            'wc-result__verdict--lose': matchResult?.winner === 1,
            'wc-result__verdict--draw': matchResult?.winner === null,
          }"
        >
          {{
            matchResult?.winner === 0
              ? matchResult?.isChampion
                ? "🏆 恭喜夺冠！"
                : "🎉 获胜！"
              : matchResult?.winner === 1
                ? "😞 失利"
                : "🤝 平局"
          }}
        </p>
        <p v-if="matchResult?.decidedByPenalty" class="wc-result__penalty">
          ⚽ 点球大战决胜
        </p>
        <p v-if="matchResult?.eliminated" class="wc-result__eliminated">
          世界杯之旅到此结束
        </p>
        <button class="wc-btn" @click="onContinueAfterResult">
          {{
            matchResult?.isChampion || matchResult?.eliminated
              ? "查看总结"
              : matchResult?.hasNext
                ? "继续"
                : "查看积分榜"
          }}
        </button>
      </div>
    </template>

    <!-- 积分榜 -->
    <template v-else-if="uiMode === 'standings'">
      <WorldCupStandings
        :group-name="wcState.groupName"
        :standings="wcState.groupStandings || []"
        :player-rank="wcState._playerRank || 1"
        @continue="onContinueFromStandings"
      />
    </template>

    <!-- 淘汰赛介绍 -->
    <template v-else-if="uiMode === 'knockoutIntro'">
      <div class="wc-knockout-intro">
        <h2>⚔️ {{ knockoutIntro?.roundName }}</h2>
        <div class="wc-knockout-intro__matchup">
          <span>⭐ {{ currentPlayerName }}</span>
          <span class="wc-knockout-intro__vs">VS</span>
          <span
            >{{ knockoutIntro?.opponent?.emoji }}
            {{ knockoutIntro?.opponent?.name }}</span
          >
        </div>
        <p class="wc-knockout-intro__info">
          90回合制 · 每队常规 {{ MATCH_CONFIG.maxSubstitutions }} 次换人（进加时 +1）
        </p>
        <button class="wc-btn" @click="onStartKnockout">开始比赛</button>
      </div>
    </template>

    <!-- 整届总结（淘汰 / 小组未出线 / 夺冠） -->
    <template v-else-if="uiMode === 'tournamentSummary'">
      <div class="wc-summary">
        <h2 class="wc-summary__title">
          {{
            wcState.phase === "champion"
              ? "🏆 世界杯冠军！"
              : "🌍 世界杯之旅结束"
          }}
        </h2>
        <p class="wc-summary__sub">
          {{ currentPlayerName }} ·
          {{
            wcState.phase === "champion"
              ? "全部比赛结束"
              : wcState._playerRank
                ? `小组赛第 ${wcState._playerRank} 名`
                : "淘汰赛出局"
          }}
        </p>

        <div class="wc-summary__list">
          <div
            v-for="(m, idx) in matchHistory"
            :key="idx"
            class="wc-summary__row"
            :class="{ 'wc-summary__row--knockout': !m.isGroup }"
          >
            <span class="wc-summary__stage">{{ m.stage }}</span>
            <span class="wc-summary__teams">
              {{ currentPlayerName }} {{ m.score?.[0] ?? 0 }} :
              {{ m.score?.[1] ?? 0 }}
              {{ m.opponentEmoji || "" }}{{ m.opponent }}
            </span>
            <span
              class="wc-summary__verdict"
              :class="{
                'wc-summary__verdict--win': m.winner === 0,
                'wc-summary__verdict--lose': m.winner === 1,
                'wc-summary__verdict--draw':
                  m.winner === null || m.winner === undefined,
              }"
            >
              {{ m.winner === 0 ? "胜" : m.winner === 1 ? "负" : "平"
              }}{{ m.decidedByPenalty ? "（点球）" : "" }}
            </span>
          </div>
          <p
            v-if="!wcState.matchHistory || wcState.matchHistory.length === 0"
            class="wc-summary__empty"
          >
            暂无战绩
          </p>
        </div>

        <button class="wc-btn" @click="$emit('restart')">返回主菜单</button>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, computed, watch } from "vue";
import GameShell from "./GameShell.vue";
import WorldCupScoreboard from "./WorldCupScoreboard.vue";
import WorldCupSubstitution from "./WorldCupSubstitution.vue";
import WorldCupStandings from "./WorldCupStandings.vue";
import { useWorldCupController } from "../composables/useWorldCupController.js";
import { MATCH_CONFIG } from "../game/worldCupConstants.js";
import { CHARACTERS } from "../game/characters/index.js";
import { getKnockoutRoundName } from "../game/worldCup.js";
import { CAT } from "../game/gameLogger.js";
import { dispatch, save as saveGame } from "../game/api.js";
import { buildView } from "../game/view.js";
import {
  isAiPlayer,
  decideTopAction,
  decideTarget,
  decideGamblePick,
  decideNahidaOrder,
  decideLiniyaChoice,
  decideCaiyueangChoice,
} from "../game/ai/index.js";
import type { AiTargetContext } from "../game/ai/index.js";
import type { Command } from "../game/api.js";
import type { PenaltyRoundResult } from "../game/modes/match.js";
import type { WorldCupState } from "../game/worldCup.js";

interface Props {
  useAI?: boolean;
  useWeather?: boolean;
  difficulty?: string;
}

const props = withDefaults(defineProps<Props>(), {
  useAI: true,
  useWeather: false,
  difficulty: "easy",
});

const emit = defineEmits<{ (e: "restart"): void }>();

/** 控制器返回形状（useWorldCupController 没有导出具名接口，这里用 ReturnType 固定契约） */
type WorldCupController = ReturnType<typeof useWorldCupController>;

const controller: WorldCupController = useWorldCupController();
const {
  wcState,
  matchState,
  gameState,
  uiMode,
  matchResult,
  knockoutIntro,
  currentPlayerName,
  currentOpponentName,
  currentCharName,
  opponentSubPending,
  initWorldCup,
  handleSubstitution,
  handleSkipSubstitution,
  handlePlayerSubstitution,
  handleOpponentSubstitution,
  handleOpponentSkipSubstitution,
  continueAfterMatchResult,
  continueFromStandings,
  enterKnockoutStage,
  startKnockoutMatch,
  doPenaltyRound,
  finishPenalty,
  resetWorldCup,
  rebuildMatchContext,
  restoreWorldCup,
  markAIPlayer,
  setArtifacts,
  applyPlayerArtifact,
} = controller;

/** 控制器里的比赛状态类型（控制器没有导出具名接口，用推断结果） */
type WorldCupMatchState = NonNullable<typeof matchState.value>;

/** 整届战绩的一行（控制器 recordHistory 是唯一写入方） */
interface MatchHistoryRow {
  stage: string;
  opponent: string;
  opponentEmoji?: string;
  score?: [number, number];
  winner?: number | null;
  isGroup: boolean;
  decidedByPenalty?: boolean;
}

/** 存档里的比赛状态：_killedCharId 是控制器专用簿记，旧实现不入档 */
type SavedMatchState = Omit<WorldCupMatchState, "_killedCharId">;

/** 存档里的世界杯设置（App.vue 读回设置面板用） */
interface WcSetupSave {
  teamName: string;
  selectedChar: number | undefined;
  opponentNames: string[];
  useWeather: boolean;
  difficulty: string;
  useAI: boolean;
  artifactId: number | null;
  opponentArtifactId: number | null;
}

/** 存档里的锦标赛状态（仅可序列化字段，旧实现如此逐字段列出） */
type WcStateSave = Pick<
  WorldCupState,
  | "phase"
  | "playerTeamName"
  | "groupName"
  | "groupTeams"
  | "groupMatches"
  | "groupStandings"
  | "knockoutRound"
  | "knockoutOpponent"
  | "substitutionsLeft"
  | "matchHistory"
  | "_usedOpponents"
> & {
  _lastPlayerChar: number | undefined;
  _groupOpponentChars: number[] | undefined;
  _groupFinished: boolean | undefined;
  _playerRank: number | undefined;
  _advanced: boolean | undefined;
};

/** GameShell 的 saveAndQuit 载荷 + 世界杯附加字段 */
interface WorldCupSaveData {
  gameState: ReturnType<typeof saveGame>;
  gameMode: string;
  wcSetup?: WcSetupSave;
  wcState?: WcStateSave;
  matchState?: SavedMatchState;
}

/** 只读视图:AI 与子组件都读它 */
const view = reactive(buildView(gameState));
watch(
  () => gameState,
  () => Object.assign(view, buildView(gameState)),
  { deep: true },
);

/** view 的 index → 内核 uid */
const uidAt = (index: number): number | null =>
  gameState.players.find((p) => p.index === index)?.uid ?? null;
const cast = (cmd: Command): boolean => dispatch(gameState, cmd);

// 世界杯模式下点击"保存并退出"按钮
function onWCSaveAndQuit(): void {
  const gameData = saveGame(gameState);
  const saveData: WorldCupSaveData = {
    gameState: gameData,
    gameMode: "worldcup",
  };
  handleWCSave(saveData);
}

// 世界杯存档：保存并退出
function handleWCSave(saveData: WorldCupSaveData): void {
  // 附加世界杯设置信息
  saveData.wcSetup = {
    teamName: wcState.playerTeamName,
    selectedChar: wcState._lastPlayerChar,
    opponentNames:
      wcState.groupTeams?.filter((t) => !t.isPlayer).map((t) => t.name) || [],
    useWeather: props.useWeather,
    difficulty: props.difficulty,
    useAI: props.useAI,
    artifactId:
      gameState.players.find(
        (p) => p.characterId === matchState?.value?.playerCharId,
      )?.artifact.id ?? null,
    opponentArtifactId:
      gameState.players.find(
        (p) => p.characterId === matchState?.value?.opponentCharId,
      )?.artifact.id ?? null,
  };

  // 序列化锦标赛状态（仅可序列化字段，去除回调引用）
  saveData.wcState = {
    phase: wcState.phase,
    playerTeamName: wcState.playerTeamName,
    groupName: wcState.groupName,
    groupTeams: wcState.groupTeams,
    groupMatches: wcState.groupMatches,
    groupStandings: wcState.groupStandings,
    knockoutRound: wcState.knockoutRound,
    knockoutOpponent: wcState.knockoutOpponent,
    // 兼容字段：换人名额已按场记在 match 上，读档仍保留这个槽位
    substitutionsLeft:
      matchState.value?.substitutionsLeft ?? wcState.substitutionsLeft,
    _lastPlayerChar: wcState._lastPlayerChar,
    _groupOpponentChars: wcState._groupOpponentChars,
    _groupFinished: wcState._groupFinished,
    _playerRank: wcState._playerRank,
    _advanced: wcState._advanced,
    matchHistory: wcState.matchHistory || [],
    _usedOpponents: wcState._usedOpponents || [],
  };

  // 序列化比赛状态
  if (matchState.value) {
    const { _killedCharId, ...rest } = matchState.value;
    saveData.matchState = rest;
  }

  localStorage.setItem("dead13_save", JSON.stringify(saveData));
  emit("restart");
}

/** 外部存档（JSON ⇒ unknown）的收窄：非数组普通对象 */
function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

// 世界杯存档：从存档恢复
function restoreFromSave(saveData: unknown): void {
  if (!isRecord(saveData)) return;
  if (!saveData.wcState || !saveData.matchState) return;
  restoreWorldCup(saveData);
}

// 暴露给父组件
defineExpose({ initWorldCup, wcState, uiMode, restoreFromSave });

// GameShell ref（用于 DevLogPanel 5 连击 + 对手换人）
const gameShellRef = ref<InstanceType<typeof GameShell> | null>(null);

// 计分板 5 连击 → 打开 DevLogPanel
let sbClickCount = 0;
let sbClickTimer: ReturnType<typeof setTimeout> | null = null;

function onScoreboardClick(): void {
  sbClickCount++;
  if (sbClickTimer) clearTimeout(sbClickTimer);
  if (sbClickCount >= 5) {
    gameShellRef.value?.toggleDevLog();
    sbClickCount = 0;
  } else {
    sbClickTimer = setTimeout(() => {
      sbClickCount = 0;
    }, 1500);
  }
}

// 点球状态
const penaltyRound = ref<PenaltyRoundResult | null>(null);
const penaltyDone = ref<boolean>(false);

// 比赛阶段标签
const stageLabel = computed<string>(() => {
  if (matchState.value?.isGroupStage) {
    const played = wcState.groupMatches.filter(
      (m) => m.isPlayerMatch && m.played,
    ).length;
    return `小组赛 第${played + 1}/3场`;
  }
  if (wcState.knockoutRound) {
    return getKnockoutRoundName(wcState.knockoutRound);
  }
  return "";
});

// 对手角色名（用于换人 UI）
const opponentCharName = computed<string>(() => {
  const charId = matchState.value?.opponentCharId;
  const charData = charId === undefined ? undefined : CHARACTERS[charId];
  return charData?.name || "";
});

// 是否可以换人
const subsAvailable = computed<boolean>(() => {
  if (!matchState.value) return false;
  // 换人名额每队独立计入 match（小组赛也开放，不再按 isGroupStage 禁用）
  return (
    matchState.value.substitutionPending &&
    matchState.value.substitutionsLeft > 0
  );
});

/**
 * 整届战绩行（模板 v-for 读）。
 * `WorldCupState.matchHistory` 按存档口径声明为 `unknown[]`，
 * 唯一写入方是控制器的 recordHistory，形状即 MatchHistoryRow，这里收窄一次。
 */
const matchHistory = computed(
  () => (wcState.matchHistory || []) as MatchHistoryRow[],
);

// 换人确认
function onSubConfirm(charId: number | string): void {
  // WorldCupSubstitution 的事件类型是 CharId（string | number，沿用旧运行时声明）；
  // 实际取值来自 CHARACTERS 的 meta.id（数字），这里取回数字再交给控制器。
  const newCharId = typeof charId === "number" ? charId : Number(charId);
  if (props.useAI) {
    handleSubstitution(newCharId);
  } else if (opponentSubPending.value) {
    handleOpponentSubstitution(newCharId);
  } else {
    handlePlayerSubstitution(newCharId);
  }
}

function onSubSkip(): void {
  if (props.useAI) {
    handleSkipSubstitution();
  } else if (opponentSubPending.value) {
    handleOpponentSkipSubstitution();
  } else {
    // 玩家跳过，轮到对手换人
    opponentSubPending.value = true;
  }
}

// 点球
function onPenaltyRound(): void {
  if (penaltyDone.value) return;
  const result = doPenaltyRound();
  if (result) {
    penaltyRound.value = result;
    if (result.winner !== null && result.winner !== undefined) {
      penaltyDone.value = true;
    }
  }
}

/** 点球结束后跳转到比赛结果 */
function onFinishPenalty(): void {
  finishPenalty();
}

// 继续
function onContinueAfterResult(): void {
  continueAfterMatchResult();
}

function onContinueFromStandings(): void {
  continueFromStandings();
}

function onStartKnockout(): void {
  startKnockoutMatch();
}

// ---- AI 自动操作 ----
let aiTimer: ReturnType<typeof setTimeout> | null = null;

function isAITurn(): boolean {
  if (!matchState.value) return false;
  const p = view.players[view.currentPlayerIndex];
  return !!p?.alive && !!p.isAI;
}

// ── 调度入口 ──

function scheduleAI(): void {
  if (aiTimer) clearTimeout(aiTimer);
  if (!props.useAI) return;
  // 不在比赛模式、游戏已结束、有人阵亡等待处理 → 都不触发
  if (uiMode.value !== "match" || view.gameOver) return;
  if (view.players.filter((p) => !p.alive).length > 0) return;
  if (view.step !== "pickAction" || !isAITurn()) return;
  aiTimer = setTimeout(aiAct, 600 + Math.random() * 600);
}

watch(() => view.currentPlayerIndex, scheduleAI, { immediate: true });
watch(() => view.step, scheduleAI, { immediate: true });

// ── 主决策 ──

function aiAct(): void {
  // 双保险：手动模式下已调度的 timer 也直接退出（防止读档时序问题）
  if (!props.useAI) return;
  if (view.step === "pickAction") {
    const decision = decideTopAction(view);
    gameState.devLog?.debug(
      CAT.AI,
      `AI决策: ${decision.action} (${decision.reason})`,
      {
        player: view.players[view.currentPlayerIndex]?.name,
        decision,
      },
    );
    executeTopAction(decision);
  } else {
    executeMiddleStep();
  }

  // 300ms 保底回退定时器
  aiTimer = setTimeout(() => {
    if (view.step !== "pickAction") return;
    if (!isAITurn() || view.gameOver) return;
    if (view.players.some((p) => !p.alive)) return;
    cast({ type: "defense" });
  }, 300);
}

// ── 顶层行动分发 ──

function executeTopAction(
  decision: ReturnType<typeof decideTopAction>,
): void {
  if (!props.useAI) return; // 手动模式中止链式调度
  switch (decision.action) {
    case "attack": {
      cast({ type: "attack" });
      aiTimer = setTimeout(() => {
        if (view.step === "attackShowCard") {
          const t = decideTarget(view, { action: "attack" });
          const uid = uidAt(t.targetIndex);
          if (uid != null) cast({ type: "attackTarget", targetUid: uid });
        }
      }, 500);
      break;
    }
    case "defense":
      cast({ type: "defense" });
      break;
    case "gamble": {
      const lb = gameState.messageLog.length;
      cast({ type: "gamble" });
      aiSuppressLog(lb, "对手 执行赌命");
      aiTimer = setTimeout(() => {
        if (view.step === "gamblePick" && view.pendingGamble) {
          const g = decideGamblePick(view, view.pendingGamble.drawnCards ?? []);
          const lb2 = gameState.messageLog.length;
          cast({ type: "gambleSubmit", trapIdx: g.trapIdx, baitIdx: g.baitIdx });
          aiSuppressLog(lb2);
        }
      }, 400);
      break;
    }
    case "skill": {
      // 技能被内核拒绝(回合门槛/次数)时不要空转,直接转防御(KB-3)
      if (!view.players[view.currentPlayerIndex]?.canUseSkill) {
        cast({ type: "defense" });
        break;
      }
      cast({ type: "skill" });
      aiTimer = setTimeout(() => executeMiddleStep(), 400);
      break;
    }
  }
}

/** pending.purpose → 旧 AI 认识的技能标签 */
function skillTagOf(purpose: string): string {
  if (purpose === "skill:furina") return "furina";
  if (purpose === "skill:aimiliya.freeze") return "aimiliya";
  if (purpose === "skill:fenjin") return "fenjin";
  return "raiden";
}

// ── 中间步骤自动完成 ──

function executeMiddleStep(): void {
  if (!props.useAI) return; // 手动模式中止链式调度
  const s = view.step;
  if (s === "pickAction") return;

  if (s === "attackShowCard") {
    const t = decideTarget(view, { action: "attack" });
    const uid = uidAt(t.targetIndex);
    if (uid != null) cast({ type: "attackTarget", targetUid: uid });
  } else if (s === "gamblePick") {
    if (view.pendingGamble) {
      const g = decideGamblePick(view, view.pendingGamble.drawnCards ?? []);
      cast({ type: "gambleSubmit", trapIdx: g.trapIdx, baitIdx: g.baitIdx });
    }
  } else if (s === "skillPickTarget") {
    if (view.pending?.purpose === "investigate:guess") {
      cast({ type: "skillAnswer", answer: 1 + Math.floor(Math.random() * 13) });
      return;
    }
    const kind = skillTagOf(view.pending?.purpose ?? "");
    // 历史错位（P6a 起）：旧实现把「技能标签字符串」塞进 AI 的 characterId，
    // 而 AI 的 mapContext 按数字比对，于是恒落默认分支 "attack"。
    // 这是既有行为，迁移不改语义 —— AiTargetContext.characterId 已放宽为 number | string 如实承载它。
    const aiContext: AiTargetContext = {
      action: "skill",
      characterId: kind,
    };
    const t = decideTarget(view, aiContext);
    cast({ type: "skillAnswer", answer: uidAt(t.targetIndex) });
  } else if (s === "skillNahida") {
    const order = decideNahidaOrder(view, view.scryCards ?? []);
    cast({ type: "skillAnswer", answer: order });
  } else if (s === "liniyaPick") {
    const d = decideLiniyaChoice(view);
    cast({
      type: "skillAnswer",
      answer: { targetUid: uidAt(d.targetIndex), subSkill: d.subSkill },
    });
  } else if (s === "caiyueangPick") {
    const d = decideCaiyueangChoice(view);
    cast({ type: "skillAnswer", answer: { choice: d.choice } });
  } else if (s === "allyPick") {
    const t = decideTarget(view, { action: "ally" });
    const uid = uidAt(t.targetIndex);
    if (uid != null) cast({ type: "allyTarget", targetUid: uid });
  } else {
    // 未知步骤保底
    cast({ type: "cancel" });
    cast({ type: "defense" });
  }
}

// ── 工具 ──

/** 隐藏 AI 战报：删除从 logBefore 开始的新增条目，可选替换消息 */
function aiSuppressLog(logBefore: number, replacement?: string): void {
  const added = gameState.messageLog.length - logBefore;
  if (added > 0) gameState.messageLog.splice(logBefore, added);
  if (replacement) gameState.messageLog.push(replacement);
}
</script>

<style scoped>
.wc-shell {
  min-height: 100vh;
}

/* 保存并退出按钮（世界杯模式专用） */
.wc-save-btn {
  position: fixed;
  top: max(50px, calc(env(safe-area-inset-top) + 38px));
  right: 12px;
  z-index: 25;
  background: rgba(255, 215, 0, 0.12);
  border: 1px solid rgba(255, 215, 0, 0.25);
  color: rgba(255, 215, 0, 0.7);
  font-size: 16px;
  cursor: pointer;
  border-radius: 8px;
  padding: 6px 10px;
  min-width: 44px;
  min-height: 44px;
  transition: all 0.15s;
}
@media (hover: hover) {
  .wc-save-btn:hover {
    background: rgba(255, 215, 0, 0.25);
    color: #ffd700;
  }
}
.wc-shell__overlay {
  position: fixed;
  bottom: 0;
  left: 0;
  right: 0;
  z-index: 30;
  display: flex;
  justify-content: center;
  padding: 16px;
  padding-bottom: max(16px, env(safe-area-inset-bottom));
}

/* 点球 */
.wc-penalty {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 100px 20px 40px;
  color: #fff;
  text-align: center;
  min-height: 100vh;
  background: radial-gradient(ellipse at center, #1a1a2e, #0a0a15);
}
.wc-penalty h2 {
  font-size: 24px;
  margin-bottom: 8px;
}
.wc-penalty__score {
  font-size: 28px;
  font-weight: bold;
  margin-bottom: 20px;
}
.wc-penalty__round {
  background: rgba(255, 255, 255, 0.08);
  border-radius: 12px;
  padding: 16px;
  margin-bottom: 20px;
  max-width: 400px;
  width: 100%;
}
.wc-penalty__cards {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  margin-bottom: 12px;
}
.wc-penalty__card {
  display: inline-block;
  background: #fff;
  color: #333;
  padding: 4px 10px;
  border-radius: 4px;
  margin: 2px;
  font-weight: bold;
  font-size: 14px;
}
.wc-penalty__sum {
  font-size: 18px;
  font-weight: bold;
  margin-top: 4px;
  color: #ffd54f;
}
.wc-penalty__vs {
  font-size: 20px;
  font-weight: bold;
  color: rgba(255, 255, 255, 0.3);
}
.wc-penalty__result {
  font-size: 16px;
  font-weight: bold;
}
.wc-penalty__result--win {
  color: #4caf50;
}
.wc-penalty__result--lose {
  color: #ef5350;
}

/* 结果 */
.wc-result {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 80px 20px;
  color: #fff;
  text-align: center;
  min-height: 100vh;
  background: radial-gradient(ellipse at center, #1a1a2e, #0a0a15);
}
.wc-result__title {
  font-size: 20px;
  margin-bottom: 12px;
  color: rgba(255, 255, 255, 0.8);
}
.wc-result__score {
  font-size: 24px;
  margin-bottom: 12px;
}
.wc-result__score strong {
  font-size: 36px;
  margin: 0 8px;
}
.wc-result__verdict {
  font-size: 22px;
  font-weight: bold;
  margin-bottom: 8px;
}
.wc-result__verdict--win {
  color: #ffd54f;
}
.wc-result__verdict--lose {
  color: #ef5350;
}
.wc-result__verdict--draw {
  color: #ff9800;
}
.wc-result__eliminated {
  font-size: 14px;
  color: rgba(255, 255, 255, 0.5);
  margin-bottom: 20px;
}
.wc-result__penalty {
  font-size: 14px;
  color: #ffd54f;
  margin-bottom: 8px;
  font-weight: bold;
}

/* 淘汰赛介绍 */
.wc-knockout-intro {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 80px 20px;
  color: #fff;
  text-align: center;
  min-height: 100vh;
  background: radial-gradient(ellipse at center, #1a1a2e, #0a0a15);
}
.wc-knockout-intro h2 {
  font-size: 26px;
  margin-bottom: 16px;
}
.wc-knockout-intro__matchup {
  display: flex;
  align-items: center;
  gap: 16px;
  font-size: 18px;
  margin-bottom: 8px;
}
.wc-knockout-intro__vs {
  font-size: 28px;
  font-weight: bold;
  color: #e53935;
}
.wc-knockout-intro__info {
  font-size: 13px;
  color: rgba(255, 255, 255, 0.5);
  margin-bottom: 24px;
}

/* 结束 */
.wc-end {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 80px 20px;
  color: #fff;
  text-align: center;
  min-height: 100vh;
  background: radial-gradient(ellipse at center, #1a1a2e, #0a0a15);
}
.wc-end h2 {
  font-size: 24px;
  margin-bottom: 12px;
}
.wc-end__champion {
  font-size: 18px;
  margin-bottom: 20px;
  color: #ffd54f;
}

/* 整届总结 */
.wc-summary {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 70px 20px 40px;
  color: #fff;
  text-align: center;
  min-height: 100vh;
  background: radial-gradient(ellipse at center, #1a1a2e, #0a0a15);
}
.wc-summary__title {
  font-size: 26px;
  margin-bottom: 6px;
}
.wc-summary__sub {
  font-size: 14px;
  color: rgba(255, 255, 255, 0.6);
  margin-bottom: 18px;
}
.wc-summary__list {
  width: 100%;
  max-width: 520px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-bottom: 22px;
}
.wc-summary__row {
  display: grid;
  grid-template-columns: 1fr 2fr auto;
  gap: 8px;
  align-items: center;
  padding: 10px 12px;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.05);
  font-size: 13px;
}
.wc-summary__row--knockout {
  background: rgba(255, 215, 0, 0.08);
  border: 1px solid rgba(255, 215, 0, 0.18);
}
.wc-summary__stage {
  color: rgba(255, 255, 255, 0.65);
  text-align: left;
}
.wc-summary__teams {
  color: #fff;
  text-align: center;
  font-weight: 600;
}
.wc-summary__verdict {
  font-weight: 700;
  font-size: 12px;
}
.wc-summary__verdict--win {
  color: #4caf50;
}
.wc-summary__verdict--lose {
  color: #ef5350;
}
.wc-summary__verdict--draw {
  color: #ff9800;
}
.wc-summary__empty {
  color: rgba(255, 255, 255, 0.4);
  font-size: 13px;
}

/* 通用按钮 */
.wc-btn {
  padding: 14px 40px;
  background: linear-gradient(135deg, #ff8f00, #e53935);
  color: #fff;
  border: none;
  border-radius: 10px;
  font-size: 16px;
  font-weight: bold;
  cursor: pointer;
  transition: all 0.2s;
  margin-top: 20px;
}
.wc-btn:hover {
  transform: translateY(-2px);
  box-shadow: 0 4px 16px rgba(229, 57, 53, 0.4);
}
.wc-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
.wc-btn--next {
  background: linear-gradient(135deg, #2e7d32, #4caf50);
}
.wc-btn--next:hover {
  box-shadow: 0 4px 16px rgba(76, 175, 80, 0.4);
}
</style>
