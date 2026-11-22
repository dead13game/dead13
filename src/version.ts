/**
 * 玩家可见版本号。
 * 必须与 package.json 的 "version" 保持一致 —— src/version.test.ts 会断言两者相等，
 * 只改一边会让测试变红（发布前先改 package.json，再同步这里的常量）。
 */
export const APP_VERSION = "3.6.0";
