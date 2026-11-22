// 单机角色展示元信息 — 本命流派 / 机制一句话 / 战斗内机制状态条
// 纯逻辑层，零依赖：只读角色 id 与战斗状态，不引用 Vue / PIXI / 浏览器 API。
// 角色数值与钩子仍由 soloCharacters/* 定义，这里只放「展示用」的派生文案，避免模板写死长文本。

import { SOLO_CONST } from "./soloConst.js";
import { MAWEIKA } from "./soloCharacters/maweika.js";
import { NAHIDA } from "./soloCharacters/nahida.js";
import { RAIDEN } from "./soloCharacters/raiden.js";
import { WEISINA } from "./soloCharacters/weisina.js";
import { ZHONGLI } from "./soloCharacters/zhongli.js";
import type { SoloCombatState } from "./types.js";

/** 角色选择卡上的展示字段 */
export interface SoloCharMeta {
  /** 本命流派（纳西妲为「通用（无本命）」） */
  school: string;
  /** 机制一句话（角色选择卡 + 无 meta 时回落到角色 title） */
  blurb: string;
}

/** 未登记角色的本命流派兜底 */
export const SOLO_DEFAULT_SCHOOL = "通用（无本命）";

/** 5 个可选角色的机制一句话（角色选择卡展示；本命流派在 SOLO_CHAR_META） */
export const SOLO_CHAR_BLURB: Record<number, string> = {
  [MAWEIKA.id]: "破盾攒斗志，每 5 层斗志行动力 +1",
  [WEISINA.id]: "同回合连续攻击叠连击，第 3 / 4 / 5 张起伤害 ×1.5 / ×2 / ×3",
  [ZHONGLI.id]: "获得护盾按半点累计结转，向下取整发放",
  [RAIDEN.id]: "感电每次结算积攒麻痹，压制敌方下回合行动力",
  [NAHIDA.id]: "奇费接偶费出牌，下回合行动力 +6",
};

/** 5 个可选角色的展示元信息（顺序由 SOLO_CHAR_IDS 决定，不在这里排序） */
export const SOLO_CHAR_META: Record<number, SoloCharMeta> = {
  [MAWEIKA.id]: { school: "破盾爆发", blurb: SOLO_CHAR_BLURB[MAWEIKA.id] },
  [WEISINA.id]: { school: "连段快攻", blurb: SOLO_CHAR_BLURB[WEISINA.id] },
  [ZHONGLI.id]: { school: "护盾反击", blurb: SOLO_CHAR_BLURB[ZHONGLI.id] },
  [RAIDEN.id]: { school: "感电削弱", blurb: SOLO_CHAR_BLURB[RAIDEN.id] },
  [NAHIDA.id]: { school: "通用（无本命）", blurb: SOLO_CHAR_BLURB[NAHIDA.id] },
};

/** 纳西妲奇偶一组的行动力奖励（与 nahida.ts 的 PARITY_AP_BONUS 对齐） */
const PARITY_AP_BONUS = 6;

/**
 * 取角色展示元信息；未登记角色回落到「通用（无本命）」+ 角色 title。
 * @param fallbackBlurb 角色 title（调用方从 SOLO_CHARACTERS 取，保证旧档/未来角色不空白）
 */
export function getSoloCharMeta(charId: number, fallbackBlurb: string): SoloCharMeta {
  return (
    SOLO_CHAR_META[charId] ?? {
      school: SOLO_DEFAULT_SCHOOL,
      blurb: fallbackBlurb,
    }
  );
}

/**
 * 战斗内角色机制状态条文案；无机制的角色返回 null（UI 不渲染）。
 * 全部字段按 `?? 0` 兜底，旧档缺 charState 字段时也不会出现 undefined / NaN。
 */
export function soloMechanicStatus(
  charId: number,
  combat: SoloCombatState,
): string | null {
  const charState = combat.charState ?? {};
  switch (charId) {
    case MAWEIKA.id: {
      const spirit = charState.spirit ?? 0;
      const apBonus = Math.floor(spirit / SOLO_CONST.SPIRIT_PER_ACTION);
      return `斗志 ${spirit}（行动力 +${apBonus}）`;
    }
    case WEISINA.id:
      return `连击 ${charState.combo ?? 0}`;
    case ZHONGLI.id:
      return `护盾结转 ${charState.defCarry ?? 0}`;
    case RAIDEN.id:
      return `麻痹待发 ${charState.paralysis ?? 0}`;
    case NAHIDA.id: {
      const bonus = combat.nextTurnApBonus ?? 0;
      const groups = Math.floor(bonus / PARITY_AP_BONUS);
      return `奇偶组 ${groups}（下回合 +${bonus} 行动力）`;
    }
    default:
      return null;
  }
}
