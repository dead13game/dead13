// 单机章节表 — 3 章节点链（9 / 9 / 8 节点）
// 战斗节点引用 SOLO_ENEMIES 的具名敌人 key；事件节点不带 eventId，
// 进入时由 soloEvents#rollEventForChapter 按章抽池（旧档里的 eventId 仍兼容）。

import { CHAPTER_SCALE } from "./soloEnemies.js";
import type {
  SoloChapterDef,
  SoloChapterScale,
  SoloMapNode,
} from "./types.js";

// ---- 章节节点表（节点数 9 / 9 / 8）----
const CHAPTER_1_NODES: SoloMapNode[] = [
  { type: "battle", enemy: "jie_toushou" },
  { type: "event" },
  { type: "battle", enemy: "du_fang" },
  { type: "shop" },
  { type: "battle", enemy: "jie_toushou" },
  { type: "camp" },
  { type: "battle", enemy: "bangpai" },
  { type: "event" },
  { type: "battle", enemy: "huijin" },
];

const CHAPTER_2_NODES: SoloMapNode[] = [
  { type: "battle", enemy: "mengmian" },
  { type: "event" },
  { type: "battle", enemy: "fengdutu" },
  { type: "shop" },
  { type: "battle", enemy: "shuangdao" },
  { type: "battle", enemy: "mengmian" },
  { type: "camp" },
  { type: "event" },
  { type: "battle", enemy: "tufu" },
];

const CHAPTER_3_NODES: SoloMapNode[] = [
  { type: "battle", enemy: "weibing" },
  { type: "shop" },
  { type: "battle", enemy: "chuxing" },
  { type: "battle", enemy: "wumian" },
  { type: "battle", enemy: "weibing" },
  { type: "camp" },
  { type: "event" },
  { type: "battle", enemy: "zhuzai" },
];

/** 三章定义（章节号 1 起，索引 = chapter - 1） */
export const SOLO_CHAPTERS: SoloChapterDef[] = [
  {
    id: 1,
    title: "第 1 章",
    nodes: CHAPTER_1_NODES,
    scale: CHAPTER_SCALE[0],
  },
  {
    id: 2,
    title: "第 2 章",
    nodes: CHAPTER_2_NODES,
    scale: CHAPTER_SCALE[1],
  },
  {
    id: 3,
    title: "第 3 章",
    nodes: CHAPTER_3_NODES,
    scale: CHAPTER_SCALE[2],
  },
];

/** 取章节定义（越界回落到第 1 章，读档脏数据也安全） */
export function getChapterDef(chapter: number): SoloChapterDef {
  return SOLO_CHAPTERS[chapter - 1] ?? SOLO_CHAPTERS[0];
}

/** 取章节缩放（hpMul / dmgBonus） */
export function getChapterScale(chapter: number): SoloChapterScale {
  return getChapterDef(chapter).scale;
}

/** 拷贝一章的节点表（建局/换章用，避免 UI 改动共享数组） */
export function cloneChapterNodes(chapter: number): SoloMapNode[] {
  return getChapterDef(chapter).nodes.map((n) => ({ ...n }));
}
