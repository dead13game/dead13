// 单机角色注册表 — 唯一入口
// 新增角色 = 新建 soloCharacters/<id>.ts + 在下方 import + 注册进 SOLO_CHARACTERS，
// 并把 id 加进 SOLO_CHAR_IDS（UI 选项顺序即该数组顺序）。
// 当前 5 角色：玛薇卡(6) / 薇斯纳(16) / 钟离(2) / 雷电将军(3) / 纳西妲(4)。

import { MAWEIKA } from "./maweika.js";
import { NAHIDA } from "./nahida.js";
import { RAIDEN } from "./raiden.js";
import { WEISINA } from "./weisina.js";
import { ZHONGLI } from "./zhongli.js";
import type { SoloCharDef } from "./types.js";

/** 角色注册表：id → 定义（id 与多人模式角色 id 对齐） */
export const SOLO_CHARACTERS: Record<number, SoloCharDef> = {
  [MAWEIKA.id]: MAWEIKA,
  [WEISINA.id]: WEISINA,
  [ZHONGLI.id]: ZHONGLI,
  [RAIDEN.id]: RAIDEN,
  [NAHIDA.id]: NAHIDA,
};

/** 可选角色 id 列表（UI 选项顺序即本数组顺序：玛薇卡 → 薇斯纳 → 钟离 → 雷电将军 → 纳西妲） */
export const SOLO_CHAR_IDS: number[] = [
  MAWEIKA.id,
  WEISINA.id,
  ZHONGLI.id,
  RAIDEN.id,
  NAHIDA.id,
];

/** 默认首发角色（玛薇卡） */
export const DEFAULT_CHAR_ID = MAWEIKA.id;

/** 按 id 取角色定义；未注册返回 undefined */
export function getSoloChar(id: number): SoloCharDef | undefined {
  return SOLO_CHARACTERS[id];
}

/** 按 id 取角色定义；未注册回落到默认角色（读档脏数据/旧档安全） */
export function getSoloCharOrDefault(id: number): SoloCharDef {
  const def = getSoloChar(id) ?? getSoloChar(DEFAULT_CHAR_ID);
  if (!def) throw new Error(`单机模式无可用角色：${id}`);
  return def;
}
