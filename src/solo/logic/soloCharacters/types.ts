// 单机角色插件类型 — 角色定义 / 钩子 / 钩子上下文
// 纯类型文件：编译后全部擦除（import 路径仍保留 .js 后缀）。
//
// 设计原则：战斗流程只认识钩子，不认识具体角色；角色专属状态放 `combat.charState`
// （由 SoloCharDef.schema 声明默认值），通用状态仍放 player / combat。

import type {
  CardAgg,
  SoloCard,
  SoloCombatState,
  SoloPlayer,
  SoloState,
} from "../types.js";

/** 钩子上下文：至少含战斗、玩家、整局状态（按现有逻辑层实际需要给最小形状） */
export interface SoloCharCtx {
  combat: SoloCombatState;
  player: SoloPlayer;
  state: SoloState;
}

/** onPokerPicked 的返回值：允许钩子改行动力 / 抽牌数（返回 void 表示不改） */
export interface SoloPokerPickedPatch {
  actionPoints?: number;
  drawCount?: number;
}

/**
 * 角色钩子（全部可选，未实现 = 该角色没有对应机制）。
 * 钩子只读写 ctx 里的状态，不返回值的地方由战斗流程继续原逻辑。
 */
export interface SoloCharHooks {
  /** 战斗开始（charState 已按 schema 重置，章节缩放已应用） */
  onCombatStart?: (ctx: SoloCharCtx) => void;
  /** 玩家回合开始（扑克已抽到手，等待选牌） */
  onTurnStart?: (ctx: SoloCharCtx) => void;
  /** 选完扑克、算出行动力/抽牌数后触发；返回值可覆盖二者 */
  onPokerPicked?: (
    ctx: SoloCharCtx,
    ap: number,
    draw: number,
  ) => SoloPokerPickedPatch | void;
  /** 出牌结算前触发；返回新卡定义则按新费用/数值结算，返回 void 则不改 */
  modifyCardEffect?: (ctx: SoloCharCtx, card: SoloCard) => SoloCard | void;
  /**
   * 玩家获得护盾时触发（格挡 / 铁壁 / 死守 / 决意 …）。
   * 返回修正后的护盾值；返回 void / 非数字则按原值。向下取整由战斗流程统一处理。
   */
  modifyShieldGain?: (ctx: SoloCharCtx, amount: number) => number | void;
  /** 一张牌结算完成后触发（count = 本次打出张数，paidCost = 实际支付的行动力） */
  onCardPlayed?: (
    ctx: SoloCharCtx,
    card: SoloCard,
    count: number,
    paidCost: number,
  ) => void;
  /** 打掉敌方护盾后触发（amount = 实际打掉的护盾量） */
  onShieldBroken?: (ctx: SoloCharCtx, amount: number) => void;
  /** 感电结算时触发（敌方回合结束时，layers = 结算前的层数；供角色「麻痹」用） */
  onShockTick?: (ctx: SoloCharCtx, layers: number) => void;
  /** 玩家回合结束时触发（在切敌方回合之前） */
  onTurnEnd?: (ctx: SoloCharCtx) => void;
  /** 玩家将受到致死伤害时询问；返回 true 表示免死（跳过这次扣血） */
  onPlayerLethal?: (ctx: SoloCharCtx) => boolean;
  /** 战斗结束（won = 是否胜利） */
  onCombatEnd?: (ctx: SoloCharCtx, won: boolean) => void;
}

/** 一个可选角色的完整定义（注册进 SOLO_CHARACTERS） */
export interface SoloCharDef {
  id: number;
  name: string;
  title: string;
  /** 初始牌库聚合 `{cardId: count}` */
  startDeck: CardAgg;
  /** 最大 HP 修正（叠加在 calcMaxHp 之上，缺省 0） */
  maxHpMod?: number;
  /** 角色专属战斗状态默认值（战斗中放在 combat.charState） */
  schema: Record<string, number>;
  hooks: SoloCharHooks;
}
