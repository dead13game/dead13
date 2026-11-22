// 加成管道 — 顺序即规则
//
// 为什么必须是「有序列表」而不是「一个函数里写一堆 if」:
//   - 加法之间可交换,但乘法/除法/取整不可交换
//   - 旧实现的顺序是:加法群 → 陷阱判定 → 角斗士 ×1.5(ceil) → 围攻 ÷2(ceil) → 联盟平摊(-2 后 /3,floor)
//   - 顺序一变,同样的攻击可能差 1 点血
//
// 因此这里的 priority 是规则的一部分,改动必须同步改差分基线。

import { CAT } from "../core/log.js";
import { applyArtifactBoost } from "./artifacts.js";
import type { Ctx, Player } from "../types.js";

export const PRIORITY = {
  // 团战劣势补偿:人数差带来的加法加成,排在联赛卡牌之前(纯加法,顺序不影响结果)
  DISADVANTAGE: 5,
  LEAGUE: 10,
  WEATHER: 20,
  MOON: 30,
  SPIRIT: 40,
  LINIYA: 50,
  ALLIANCE: 60,
  BETRAYAL: 70,
  ARTIFACT: 80,
  BESIEGE: 90,
};

/**
 * 管道 env。
 * source 恒为「加成归属者」；target 在防御管道里可能为空
 * （旧实现防御加成不读 target，这里保留可空以免调用方伪造一个假目标）。
 */
export interface ModifierEnv {
  kind?: string;
  source: Player;
  target: Player | null;
  trapTriggered?: boolean;
  besieged?: boolean;
}

/** 攻击管道：target 必然存在（攻击/调查/无人机都有明确目标） */
export interface AttackModifierEnv extends ModifierEnv {
  target: Player;
}

/** 一步加成 */
export interface RulesModifier<E extends ModifierEnv = ModifierEnv> {
  id: string;
  priority: number;
  apply(ctx: Ctx, env: E, value: number): number;
}

/** reduceModifiers 的轨迹一步 */
export interface ModifierStep {
  id: string;
  before: number;
  after: number;
}

/** reduceModifiers 返回值 */
export interface ModifierResult {
  total: number;
  steps: ModifierStep[];
}

/** 联赛卡牌加成表的一行 */
interface TeamCardBonus {
  attackBonus?: number;
  defenseBonus?: number;
}

/** 联赛卡牌加成(优先取模式配置,兼容旧的 state.leagueContext) */
export function teamCardBonus(ctx: Ctx, teamId: number): TeamCardBonus | null {
  // mode.cardBonus 已是数据表；leagueContext.cardBonus 在共享类型里仍是 unknown，
  // 这里按「对象 + 收窄」读取，运行时形状与旧实现完全一致。
  const raw: unknown = ctx.mode?.cardBonus ?? ctx.state.leagueContext?.cardBonus;
  if (!raw || typeof raw !== "object") return null;
  const cb = raw as Record<string, unknown>;
  const entry = cb[String(teamId)];
  if (entry && typeof entry === "object") return entry as TeamCardBonus;
  if (teamId === 0 && typeof cb.attackBonus === "number") {
    return cb as TeamCardBonus;
  }
  return null;
}

/** 联盟加成前置条件:有盟友、盟约未到期、自己不在背刺惩罚中 */
function hasActiveAlliance(p: Player): boolean {
  return (
    p.relations.allyUid !== null &&
    p.relations.allianceTurns > 0 &&
    p.relations.betrayalPenalty <= 0
  );
}

// ── 攻击:加法群(顺序与旧 executeAttack 完全一致)──

export const ATTACK_MODIFIERS: RulesModifier<AttackModifierEnv>[] = [
  {
    // 团战劣势补偿:人数差 X → 劣势方每个存活英雄普攻 +2X(每回合开始重算)
    id: "brawl.disadvantage",
    priority: PRIORITY.DISADVANTAGE,
    apply(ctx, env, value) {
      // 只给英雄：无人机等召唤物借用主人的 ATTACK_MODIFIERS，必须显式排除
      if (env.kind === "drone") return value;
      const bonus = env.source.effects.brawlBonus || 0;
      if (bonus <= 0) return value;
      ctx.log(`劣势方攻击+${bonus}`);
      ctx.devDebug(CAT.ATTACK, `团战劣势补偿攻击 +${bonus} → ${value + bonus}`);
      return value + bonus;
    },
  },
  {
    id: "league.attack",
    priority: PRIORITY.LEAGUE,
    apply(ctx, env, value) {
      const bonus = teamCardBonus(ctx, env.source.teamId)?.attackBonus || 0;
      if (bonus <= 0) return value;
      ctx.log(`联赛攻击加成+${bonus}`);
      ctx.devDebug(CAT.ATTACK, `联赛攻击加成 +${bonus} → ${value + bonus}`);
      return value + bonus;
    },
  },
  {
    id: "weather.sun",
    priority: PRIORITY.WEATHER,
    apply(ctx, env, value) {
      if (ctx.state.currentWeather !== "sun") return value;
      ctx.log("烈日当空");
      ctx.devDebug(CAT.WEATHER, `烈日当空 +2 → ${value + 2}`);
      return value + 2;
    },
  },
  {
    id: "moon.waxing",
    priority: PRIORITY.MOON,
    apply(ctx, env, value) {
      if (env.source.characterId !== 7 || env.source.char.moonPhase !== 0) return value;
      ctx.log("弦月加持");
      ctx.devDebug(CAT.SKILL, `弦月加持 +4 → ${value + 4}`);
      return value + 4;
    },
  },
  {
    id: "spirit",
    priority: PRIORITY.SPIRIT,
    apply(ctx, env, value) {
      const spirit = env.source.char.fightingSpirit || 0;
      if (env.source.characterId !== 6 || spirit <= 0) return value;
      ctx.log(`斗志 ${spirit}层`);
      ctx.devDebug(CAT.SKILL, `玛薇卡斗志 +${spirit} → ${value + spirit}`);
      return value + spirit;
    },
  },
  {
    id: "liniya.bonus",
    priority: PRIORITY.LINIYA,
    apply(ctx, env, value) {
      if (env.source.characterId !== 9) return value;
      const bonus = env.source.effects.damageBonus[env.target.uid] || 0;
      if (bonus <= 0) return value;
      ctx.log(`永久伤害+${bonus}`);
      ctx.devDebug(CAT.SKILL, `莉奈娅永久伤害 +${bonus} → ${value + bonus}`);
      return value + bonus;
    },
  },
  {
    id: "ally.attack",
    priority: PRIORITY.ALLIANCE,
    apply(ctx, env, value) {
      if (!hasActiveAlliance(env.source)) return value;
      ctx.log("联盟攻击+2");
      ctx.devDebug(CAT.ALLIANCE, `联盟攻击 +2 → ${value + 2}`);
      return value + 2;
    },
  },
  {
    id: "betrayal.penalty",
    priority: PRIORITY.BETRAYAL,
    apply(ctx, env, value) {
      if (env.target.uid === env.source.uid) return value;
      if (env.target.relations.betrayalPenalty <= 0) return value;
      ctx.log("惩罚背刺者+2");
      ctx.devDebug(CAT.ALLIANCE, `背刺惩罚 +2 → ${value + 2}`);
      return value + 2;
    },
  },
  {
    // v3.5：圣遗物倍数进入「陷阱判定前的总伤害」。
    // 规则：总伤害 =（抽牌 + 各加法加成）× 圣遗物倍数，再与陷阱点数比较。
    id: "artifact.boost",
    priority: PRIORITY.ARTIFACT,
    apply(ctx, env, value) {
      if (!env.source.artifact.active || !env.source.artifact.id) return value;
      return applyArtifactBoost(ctx, env.source, value).value;
    },
  },
];

// ── 攻击:陷阱判定之后 ──
// v3.5：圣遗物已移到陷阱前（见 ATTACK_MODIFIERS）；这里只剩围攻减半。
// 围攻减半对英雄与塔生效（补充说明：塔可以吃到围攻减半），主动技能伤害不在此列。

export const POST_TRAP_MODIFIERS: RulesModifier<AttackModifierEnv>[] = [
  {
    id: "besiege.halving",
    priority: PRIORITY.BESIEGE,
    apply(ctx, env, value) {
      if (!env.besieged) return value;
      const after = Math.max(1, Math.ceil(value / 2));
      ctx.log(`围攻减半：${value} → ${after} 点`);
      ctx.dev(
        CAT.ATTACK,
        `围攻惩罚减半: ${env.target.name} 受击伤害 ${value} → ${after}`,
        { targetIndex: env.target.index, before: value, after },
      );
      return after;
    },
  },
];

// ── 防御:顺序与旧 executeDefense 一致 ──

export const DEFENSE_MODIFIERS: RulesModifier<ModifierEnv>[] = [
  {
    // 团战劣势补偿:同一个 brawlBonus 也作用于每张防御牌点数
    // (与黑市/满月/联盟同口径:每个执行防御者的牌各加一次)
    id: "brawl.disadvantage",
    priority: PRIORITY.DISADVANTAGE,
    apply(ctx, env, value) {
      const bonus = env.source.effects.brawlBonus || 0;
      if (bonus <= 0) return value;
      ctx.devDebug(CAT.DEFENSE, `团战劣势补偿防御 +${bonus} → ${value + bonus}`);
      return value + bonus;
    },
  },
  {
    id: "weather.trade",
    priority: PRIORITY.WEATHER,
    apply(ctx, env, value) {
      if (ctx.state.currentWeather !== "trade") return value;
      ctx.devDebug(CAT.WEATHER, `黑市交易 +2 → ${value + 2}`);
      return value + 2;
    },
  },
  {
    id: "league.defense",
    priority: PRIORITY.LEAGUE,
    apply(ctx, env, value) {
      const bonus = teamCardBonus(ctx, env.source.teamId)?.defenseBonus || 0;
      if (bonus <= 0) return value;
      ctx.devDebug(CAT.ATTACK, `联赛防御加成 +${bonus} → ${value + bonus}`);
      return value + bonus;
    },
  },
  {
    id: "moon.full",
    priority: PRIORITY.MOON,
    apply(ctx, env, value) {
      if (env.source.characterId !== 7 || env.source.char.moonPhase !== 1) return value;
      ctx.devDebug(CAT.SKILL, `满月 +3 → ${value + 3}`);
      return value + 3;
    },
  },
  {
    id: "ally.defense",
    priority: PRIORITY.ALLIANCE,
    apply(ctx, env, value) {
      if (!hasActiveAlliance(env.source)) return value;
      ctx.log("联盟防御+2");
      ctx.devDebug(CAT.ALLIANCE, `联盟防御 +2 → ${value + 2}`);
      return value + 2;
    },
  },
];

/** 合并「基础管道 + 角色自定义管道」并按优先级排序(稳定排序) */
export function collectModifiers<E extends ModifierEnv>(
  base: readonly RulesModifier<E>[],
  extra: readonly RulesModifier<E>[] = [],
): RulesModifier<E>[] {
  return [...base, ...extra].sort((a, b) => a.priority - b.priority);
}

/**
 * 依次应用管道。
 * @returns {{ total: number, steps: Array<{id, before, after}> }}
 */
export function reduceModifiers<E extends ModifierEnv>(
  ctx: Ctx,
  value: number,
  mods: readonly RulesModifier<E>[],
  env: E,
): ModifierResult {
  let current = value;
  const steps: ModifierStep[] = [];
  for (const mod of mods) {
    const before = current;
    current = mod.apply(ctx, env, current);
    if (current !== before) steps.push({ id: mod.id, before, after: current });
  }
  return { total: current, steps };
}
