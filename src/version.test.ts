import { describe, expect, it } from "vitest";

import pkg from "../package.json";
import { APP_VERSION } from "./version.js";

// 版本号是玩家可见的发布事实：package.json 与 src/version.ts 必须同时改，
// 只改一边（例如发版忘了同步常量）在这里立刻变红。
describe("版本号", () => {
  it("APP_VERSION 与 package.json 的 version 一致", () => {
    expect(APP_VERSION).toBe(pkg.version);
  });
});
