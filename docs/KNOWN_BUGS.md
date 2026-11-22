# KNOWN_BUGS — 重构期间冻结、已逐条修复的问题

> 本次「经典模式重写」以**行为等价**为门禁,旧实现的 bug 在重构阶段先原样保留,
> 重构完成后再逐条修。下表是修复记录(2026-10 收尾)。

| ID | 现象 | 状态 | 修复方式 |
| --- | --- | --- | --- |
| KB-1 | 联赛和平期不稳:首场 4 回合、后续 0 回合 | ✅ 已修 | 每场固定 `peaceRounds: 4`(DC-1) |
| KB-2 | 取消技能后 `_fenjinHeal` 清理无效,目标选择被路由到风堇 | ✅ 已修 | 由 `pending.purpose` + `dispatch({type:"cancel"})` 取代 |
| KB-3 | `canUseSkill` 不检查回合门槛,AI 选中后被拒、空转 | ✅ 已修 | 拆成两个口径:`canUseSkill`(引擎,保持旧行为)/ `canUseSkillNow`(UI/AI,含回合与阶段门槛);三个 Shell 的 AI 在技能不可用时改防御 |
| KB-4 | 「高值卡低伤害」误报:防御牌吸收伤害时也报警 | ✅ 已修 | 仅在 `beforeDefense === 0` 时才判定异常 |
| KB-5 | `initGame` 与 `reset1v1Game` 两套初始化漂移 | ✅ 已修 | 统一走 `initGame` + `modes/match.startNextLife` |
| KB-6 | `onRoundLimit` 无存在性判断会 TypeError | ✅ 已修 | mode hook 可选链;联赛适配器始终提供 |
| KB-7 | 用 `characterId` 当身份判定进球/恢复名字 | ✅ 已修 | 比赛模式改用稳定 `uid`(`playerUid/opponentUid`),换人与同角色对局不再歧义 |
| KB-8 | 牌库+墓地同时为空时抽牌拿到 `undefined` 崩溃 | ✅ 已修 | `ctx.deck.ensure` 墓地也空时按开局副数重新生成牌库并记 anomaly;攻击/赌命补兜底 |
| KB-9 | 菜月昴 AI 死循环(存档无限且不结束回合) | ✅ 已修 | 同一回合只允许存一次档(`turn.savedBy`,UI/AI 口径);引擎口径保持旧行为以兼容差分基线 |
| KB-10 | 读档清空自己的存档点;且读档恢复计数导致「3 次」永不消耗 | ✅ 已修 | 读档后重新挂回存档点;`loadUses` 按读档前的剩余值 -1 |
| KB-11 | 换人后角色私有状态(斗志/月相)残留 | ✅ 已修 | 换人时 `player.char = structuredClone(characterStateOf(newId))` |
| KB-12 | 点球需要手动把 `matchOver` 改回 false 才能推进 | ✅ 已修 | `executePenaltyRound` 不再依赖 `matchOver` |
| KB-13 | 世界杯模式「保存并退出」失败（无反应/控制台 DataCloneError），其他模式正常 | ✅ 已修 | 世界杯控制器用 `reactive(match)` 驱动 UI，而 `match.serialize()` 里的 `structuredClone` 无法克隆 Vue Proxy。改为纯逻辑层递归 `clonePlain()`，保留 `Infinity`/`undefined`。回归 `modes/match.test.ts` ›「reactive 包装的 match 也能序列化（世界杯存档回归）」 |
| KB-14 | T-1 改阶段判定后，AI 仍按 `round >= 4` 判断「能攻击」，第 4 回合会尝试攻击被拒、空转 | ✅ 已修 | `ai/index.ts canAttackAi` 改为统一 `phase !== PEACE`（所有模式都已是阶段判定）；回归 `ai/ai.test.ts` 2 条 |
| KB-15 | 世界杯双方同角色时，两队队名都变成对手名（概率约 18.5%） | ✅ 已修 | `labelPlayers` / `currentPlayerName` / `currentOpponentName` 改用稳定 `playerUid/opponentUid`；回归 `useWorldCupController.test.ts` ›「双方同角色时两队队名不互相覆盖（按 uid 命名）」 |
| KB-16 | 世界杯旧档缺 `matchState.isGroupStage` 时被当成淘汰赛，小组赛 90 平会进加时到 120 | ✅ 已修 | 缺失时按 `wcState.phase === "group"` 判定；回归 `useWorldCupController.test.ts` ›「读档 matchState 缺 isGroupStage…」 |
| KB-17 | 玩家队名与 AI 队重名时，小组出现两支同名队 | ✅ 已修 | `createWorldCupState` 的 opponent override 去重、剔除玩家名、不足补「对手N」；回归 `worldCup.test.ts` ›「玩家队名与 AI 队重名时小组不出现两支同名队」 |
| KB-18 | `deck.ensure(n)` 在牌库剩 1..n-1、墓地非空时，用墓地整副替换牌库，牌库剩余牌消失 | ✅ 已修 | `ensure` 改为 `shuffle([...deck, ...grave])` 合并洗牌；回归 `flow/context.test.ts` ›「ensure(n) 在牌库剩 1..n-1 且墓非空时合并牌库+墓地，不丢牌」 |
| KB-19 | cancel / resetAttackPending 清掉已抽出的攻击牌/温迪双卡/纳西妲看牌/赌命牌，牌不回库 | ✅ 已修 | `pendingReleaseCards` + `ctx.deck.putBack`（放回并洗牌）；回归 `flow/flow.test.ts` ›「攻击待决 cancel 后牌张总数不变」「温迪双卡待决 cancel 后不会凭空多牌」 |
| KB-20 | 牌库只剩 1 张时赌命先抽后判，抽到的牌被吞 | ✅ 已修 | 先 `ensure(drawCount)`；抽不满 2 张时 `putBack` 并返回 false；回归 `flow/flow.test.ts` ›「牌库只剩 1 张时赌命失败不吞牌」 |
| KB-21 | 英雄阵亡时召唤物防御区直接清空，非护盾牌不入墓 | ✅ 已修 | `damage.ts kill()` 把召唤物防御区非护盾牌 push 进墓地；回归 `rules.test.ts` ›「英雄阵亡时召唤物防御区非护盾牌入墓」 |
| KB-22 | 联赛劣势补给只抽 `diff` 张却给每名英雄复制一份，同一张牌变多 | ✅ 已修 | 按 `diff × 存活人数` 抽牌并逐人分配；回归 `modes/league.test.ts` ›「劣势补给按人头抽牌，不复制同一张牌」 |
| KB-23 | 小组对手角色数组 `_groupOpponentChars` 用 `groupMatches` 下标查，赛程顺序一改就错位 | ✅ 已修 | 新增 `getPlayerMatchOrdinal`，按「玩家第 N 场」取；回归 `worldCup.test.ts` ›「不依赖 groupMatches 下标…」 |
| KB-24 | 世界杯存档写圣遗物 ID 时按 `characterId` 找人，双方同角色会取到同一人 | ✅ 已修 | `WorldCupShell` 改用 `playerUid/opponentUid`；UI 层无组件测试，已 typecheck/build + 同角色命名用例覆盖身份口径 |
| KB-25 | 单机「治愈」同时造成伤害与回血（旧代码 magic 类型一律走伤害分支） | ✅ 已修 | `playCard` 中 `heal` 且无 `hits` 只回血不伤敌；回归 `soloCards.test.ts` ›「治愈：只回血，不对敌方造成伤害」 |
| KB-26 | 冰锥 + 霜环同回合降敌方行动力互相覆盖（后打的覆盖先打的） | ✅ 已修 | `actionDrain` 改累加；回归 `soloCards.test.ts` ›「冰锥 + 霜环：同回合降行动力叠加（不是覆盖）」 |
| KB-27 | 敌人牌组含纯效果卡（放电 / 死守 / 铸盾术）时，敌方结算读到 `base` 为 `undefined` → 伤害/护盾变 `NaN` | ✅ 已修 | 敌方 AI 只出有 `base` 的卡（`enemyAnnounce` 过滤）、`enemyResolve` 用 `base ?? 0` 兜底、12 个牌组重排为只含有 base 的卡；回归 `soloEnemies.test.ts` 2 条 |
| KB-28 | 事件结算直接写 `SOLO_EVENTS` 单例，`dead` / `gainedCard` / `removedCard` 跨局泄漏到后续事件 | ✅ 已修 | 结果只写 `outcome`，不改事件定义；回归 `soloEvents.test.ts` |
| KB-29 | 旧档占位敌人 key（`normal/elite/boss`）与字符串 BUFF 读档后奖励结算抛错 | ✅ 已修 | `deserializeSolo` 迁移 key/BUFF，`awardBattleReward` 未知敌人按普通档兜底；回归 `soloChapters.test.ts` ›「旧档（占位敌人 key / 字符串 BUFF）…」 |
| KB-30 | 升级 / 分配属性点时 `maxHp` 丢掉角色插件的 `maxHpMod` | ✅ 已修 | `gainExp` / `applyAttrPoints` 统一走 `maxHpOf`；回归 `soloCharacters.test.ts` ›「带 maxHpMod 的角色…」 |
| KB-31 | 单机选牌预览的行动力漏算奇偶累积（`nextTurnApBonus`），纳西妲预览比实际少 | ✅ 已修 | 预览改为与 `pickPoker` 同源的纯函数 `previewPokerPick`（点数和 → 加累积 → 过 `onPokerPicked` 钩子），只读不改状态；回归 `soloCards.test.ts` ›「预览包含奇偶累积与角色钩子加成…」 |

## v3.5 修复与新增（2026-10）

| ID | 现象 | 状态 | 修复方式 |
| --- | --- | --- | --- |
| VB-1 | 经典/世界杯天气随机洗牌，无法预期 | ✅ 已修（2026-11 按需求反转，见 VB-21） | 曾改为固定 6 天气循环：烈日→暴雨→狂风→黑市→军备→晴朗；联赛同步开启 |
| VB-2 | 世界杯淘汰赛对手从全量池随机 | ✅ 已修 | R16/QF/SF+Final 三份名单；避开本届已交手球队 |
| VB-3 | 世界杯淘汰后没有总结，总结后还能继续下一轮 | ✅ 已修 | `matchHistory` 记录整届战绩；出局/夺冠立即进 `tournamentSummary`，仅返回主菜单 |
| VB-4 | 联赛本轮结果全部显示「胜」，没有主客场 | ✅ 已修 | `主队（主） 胜/负/平 客队（客）` |
| VB-5 | 联赛积分榜顶部轮次总是少一轮 | ✅ 已修 | `countPlayedRounds` 统计玩家实际已赛轮次 |
| VB-6 | 联赛 `currentRound` / `_currentRound` 不同步，18 轮后仍进 draft | ✅ 已修 | 两字段同步；`isLeagueFinished` 兼容两个字段 |
| VB-7 | 附加赛选完人后点不动 | ✅ 已修 | `startMatchWithDraft` 在 `_isTiebreaker` 时走 `startTiebreakerMatch` |
| VB-8 | 无同分时仍然进入 tournamentEnd 页面 | ✅ 已修 | 无同分：最终积分榜「返回主菜单」；有同分才开附加赛 |
| VB-9 | 圣遗物在陷阱之后结算，与「总伤害比陷阱」规则冲突 | ✅ 已修 | `artifact.boost` 移入 `ATTACK_MODIFIERS`（陷阱前）；`POST_TRAP` 只剩围攻 |
| VB-10 | 新角色/无人机/塔缺少统一目标与伤害入口 | ✅ 已修 | `core/units.js` + `ctx.units`；塔/无人机独立数组，不进 PIXI 经典牌桌 |
| VB-11 | 团战战报栏不滚动，长局看不到最新日志 | ✅ 已修 | `battle-log` 固定高度 + `overflow-y:auto` + `flex:0 0 auto`；自动滚到最新一行 |
| VB-12 | 团战没有和平期，第一回合就能攻击/塔就砸人 | ✅ 已修 | `peaceRounds: 4`、`attackGate:"phase"`；和平期塔群待命，第 5 回合开战 |
| VB-13 | 团战陷阱显示真实陷阱点数 | ✅ 已修 | UI 改显示诱饵点数（`unit.bait.value`）；真实陷阱牌始终隐藏，塔/支援陷阱无诱饵显示「陷阱 ?」 |
| VB-14 | 团战摸牌无动画、抽到的牌不显示 | ✅ 已修 | 新增 `drawFeed/drawSeq`；抽牌 toast 动画 + 团战攻击牌明牌；AI 摸牌不公开 |
| VB-15 | 团战防御区显示总护盾值，双方都能算出防御点数 | ✅ 已修 | 只显示防御牌张数；仅最新一张残盾显示剩余值（`maxDefenseValue`）；防御摸牌动画保持暗牌 |
| VB-16 | 陷阱给队友/塔后显示「陷阱 ?」，看不到诱饵点数 | ✅ 已修 | 陷阱牌携带 `decoyValue`；给队友/塔时沿用施放者的诱饵点数，诱饵实体仍留在施放者处 |
| VB-17 | 经典/世界杯/联赛里所有单位被识别为队友、无法攻击 | ✅ 已修 | UI 目标事件传的是 index 不是 uid；`unitByIndexOrUid` 先按 index 查，避免 uid 与 index 撞号把敌人解析成自己 |
| VB-18 | 团战英雄卡/BanPick 立绘从顶部裁切，只看到 LOGO/背景 | ✅ 已修 | `object-position` 由 `top center` 改为 `center 30%`（英雄卡 / BanPick 大卡 / 小头像），让脸和角色主题进入取景框 |
| VB-19 | 团战扑克牌中央点数发灰、白底上看不清 | ✅ 已修 | `card__rank-big` 之前继承父级浅色；按花色显式设置红/黑/棕，与角标一致 |
| VB-20 | 世界杯击杀对手后卡死：界面停在比赛桌，进不了换人面板，也不能结算 | ✅ 已修 | `createMatchMode` 解构了 `onAfterCheck` 却从未挂到 adapter 上，`routeAfterCheck` 永不触发、`uiMode` 停在 `match`（TB-1）。工厂补挂 `onAfterCheck: onAfterCheck ?? undefined`；回归 `src/game/modes/match.test.ts` ›「modes/match — onAfterCheck(世界杯赛程路由,VB-20)」3 条 + `src/composables/useWorldCupController.test.ts` ›「小组赛击杀对手 → 进入换人界面」/「跳过换人 → 新一命继续比赛」2 条 |
| VB-21 | 天气固定循环可被背板，用户要求所有模式改回随机顺序 | ✅ 已改 | `drawWeather` 每回合从天气池独立随机抽（可连续重复，不保证 6 回合各来一次）；「下一位」在上一回合就已掷好，预览即结果。天气池只作取值来源，不再 shift/push。回归 `src/game/rules/rules.test.ts` ›「rules/weather — 每回合完全随机」6 条；回放基线 `fixtures/classic-v1.json.gz` 的 9 条 weather 用例按新规则重录快照（21 条无天气用例逐位一致，已在校验脚本里断言） |

### 2026-11 设计裁决落地（T-1 ~ T-9）

| ID | 变更 | 回归测试 / 说明 |
| --- | --- | --- |
| T-1 | 经典/联赛和平期改为**按阶段判定**：禁攻 1–4，第 5 回合开战 | `flow/attack-gate.test.ts` 3 条 + `modes/league.test.ts` 2 条；差分回放 16 条按 `startRound=5` 重录（30 条中其余 14 条逐位一致）。其中 10 条「无天气 easy」自动局改为从第 5 回合重放；另 9 条自动局（6 条 skilled-ww + 3 条 hell-ww）仍从第 1 回合起，早期回放覆盖仍在。和平期另有 attack-gate 专项测试 |
| T-2 | 单机每回合出牌**保持无上限**（设计文档 §12.7 的「3 张」作废） | 无代码改动；GDD 11.4 |
| T-3 | 骰子解说**保持现状**：无开关、需密钥、无本地兜底 | 无代码改动；GDD 11.4 |
| T-4 | 团战复活**不重置**圣遗物次数与击破，只取消激活 | `modes/brawl.test.ts` ›「复活不重置圣遗物次数与击破，但取消激活（T-4）」 |
| T-5 | 删除雷电将军「吃斗志」死分支（`characterId===6` 永不成立） | `characters/raiden.test.ts` 3 条（27 / 烈日 29 / 不随斗志变化） |
| T-6 | 产品版本号 **3.6.0**，主菜单页脚显示 | `src/version.test.ts`：`package.json` 与 `APP_VERSION` 必须一致 |
| T-7 | 世界杯换人：**每队常规 3 次，进加时 +1**；双方独立计数；小组赛开放 | `modes/match.test.ts` 4 条 + `persistence/save.test.ts` 2 条 + `useWorldCupController.test.ts` 2 条；顺带修复 UI 读 `wcState.substitutionsLeft` 与内核不同步（长期显示 999） |
| T-8 | 团战劣势补偿改为「人数差 X → 劣势方存活英雄普攻/每张防御牌 +2X」，替换原来的 +X 张防御牌；塔/无人机不吃 | `modes/brawl.test.ts` 6 条（3v2 / 3v1 / 清零 / 攻击 / 防御 / 无人机）；旧档缺 `brawlBonus` 时按 0 处理（`save.test.ts`） |
| T-9 | 世界杯小组同分**不做加赛**：玩家与 AI 同分时玩家优先；AI 之间按净胜球/进球，仍同保持种子序 | `worldCup.test.ts` 3 条（玩家同分优先 / AI 同分排序 / 3 队同分） |

> T-1 改了共享规则，`classic-v1.json.gz` 的 16 条快照是**有意重录**，不是回归；重录只改 `startRound` 与快照，命令序列 / args / rng 游标保持旧基线。

### v3.5 新角色

| id | 角色 | 机制 |
| --- | --- | --- |
| 13 | 砂狼白子 | 主动 2 次部署无人机（5 HP / 3 伤害 / 无陷阱 / 吃天气圣遗物）；召唤当回合不能做别的；主人阵亡一起消失 |
| 14 | 橘雪梨 | 普攻变「调查」：猜陷阱点数，猜中拆陷阱 + 20 伤害；猜错无事；无陷阱则 7 点普攻 |
| 15 | 沃雅妮莎 | 防御 +1 领唱；自己的防御牌被击破 +1；主动消耗全部（单次≤20）每层 1 伤害 |
| 16 | 薇斯纳 | 连续攻击第 3/4/5+ 次 ×1.5/×2/×3（保底 10/15/20）；非攻击操作/冻结中断 |

### v3.5 团战

- 新增 `modes/brawl.js`、`BrawlShell.vue`、`useBrawlController.js`；6 英雄 + 每队 5 塔、5 回合复活、60 回合判定、防御/陷阱支援、劣势补给。
- 塔：必须按 1→5 拆；己方塔 ≥3 → 2 点 / <3 → 3 点，打敌方全体英雄+无人机；塔吃天气与围攻减半，不吃劣势补给。
- AI：团战只保留简单随机 AI（用户要求暂时取消熟练/地狱）。

### 回归测试索引（v3.5）

| 问题 | 测试 |
| --- | --- |
| 天气 / 圣遗物乘区 / 新角色 / 防御与陷阱支援 | `src/game/characters/v35.test.js`、`src/game/flow/v35-flow.test.js`、`src/game/rules/rules.test.js` |
| 世界杯名单与积分 | `src/game/worldCup.test.js` |
| VB-20 世界杯击杀后换人/结算路由 | `src/game/modes/match.test.ts`（`modes/match — onAfterCheck` 3 条）、`src/composables/useWorldCupController.test.ts`（2 条） |
| VB-21 天气每回合完全随机 | `src/game/rules/rules.test.ts`（`rules/weather — 每回合完全随机` 6 条） |
| 联赛轮次/同分/附加赛 | `src/game/league.test.js`、`src/composables/useLeagueController.test.js` |
| 团战塔/复活/60 回合 | `src/game/modes/brawl.test.js` |
| 团战 Ban/Pick/存档 | `src/composables/useBrawlController.test.js` |

## 回归测试索引

| 问题 | 测试 |
| --- | --- |
| KB-3 / KB-8 / KB-9 / KB-10 | `src/game/flow/flow.test.js` |
| KB-7 / KB-11 | `src/game/modes/match.test.js` |
| KB-1(围攻计数) | `src/game/modes/league.test.js` |
| 行为等价 | `src/game/testing/next-replay.test.js`(30 局旧基线回放) |

## 附带修复:不稳定的测试

- `solo` 的「战斗胜利后领取奖励」曾偶发失败:测试直接打空敌方 HP,但没有抹平**敌方护盾**与**随机行动力**,伤害被护盾吸收或行动力不足都会失败。已在测试里显式设置 `enemyShield = 0` / `actionPoints = 50`,连续 25 次全绿。

## TS 迁移期暴露并修掉的既有缺陷（2026-10-22）

> 纯类型化过程不会改变运行时,但只要给函数补参数类型,就会把「读不存在的字段」「调用不存在的函数」直接照出来。以下两条是那条路径上真实存在的崩溃点。

| ID | 现象 | 状态 | 修复方式 |
| --- | --- | --- | --- |
| TS-1 | 单机 `enforceHandLimit` 读 `state.combat.grave`（该字段不存在），手牌种类超过 6 时会 TypeError | ✅ 已修 | 改为显式接收坟场参数，三个调用点分别传 `playerGrave` / `playerGrave` / `enemyGrave`（符合原注释「爆牌进坟场」）。**无自动化测试**：触发需要构造 7 种手牌，现有用例未覆盖 |
| TS-2 | 单机 `endTurn` 调用 `runEnemyTurn`，该函数在仓库与历史中从未定义（`endTurn` 是无人调用的死代码），一旦被调用必 ReferenceError | ✅ 已修 | 指向同义且已存在的 `startEnemyTurn`。**无自动化测试**（死代码路径） |
| TS-3 | `WorldCupSetup.vue` 把 `CHARACTERS`（`Object.fromEntries` 产出的**对象**）当数组用：`const chars = CHARACTERS; chars.find(...)` → 点开技能弹窗必 TypeError | ✅ 已修 | 改按 key 查表 `chars[id]`；`v-for="char in chars"` 仍按对象值遍历，顺序与渲染不变。**无自动化测试**（弹窗交互，现有用例未覆盖） |

### 迁移期发现但**未修**的疑似缺陷（需产品决策）

| ID | 现象 | 影响 | 为什么不修 |
| --- | --- | --- | --- |
| TB-2 | `diceWar.test.ts` 有 4 处 `rollDiceN(s, 20, () => diceRng(7))` 传的是 **rng 工厂**而不是 rng 实例 | `函数 < number` 恒为 false，每掷必落最后一桶 → 实际点数恒为 12，注释里的「每轮 7v7」并不成立 | 只影响测试的对手强度，修它会改变这 4 条用例的数值前提；已在测试里用 `rngFactory7` 做类型对齐，待确认后再把 4 处换成 `diceRng(7)`（实测替换后 34 条仍全绿） |

> TB-1（`createMatchMode` 的 `onAfterCheck` 未挂到 adapter）已于 2026-11-08 由 VB-20 修复——用户确认「世界杯击杀后卡死」后动。


## 结构债（2026-10-22，护栏尚未覆盖）

> 记录「知道该加护栏、但现在加了会立刻红」的两项。加护栏前需要先做收敛重构。

| ID | 债务 | 现状 | 暂不加护栏的原因 |
| --- | --- | --- | --- |
| GB-1 | 角色名字面量散布在 `characters/` 之外 | 约 60 处：AI 分支、规则特判、PIXI 特效、单机主角（玛薇卡）、骰子选手（与角色重名但属不同领域） | 「禁止字面量」会立刻红并逼出大豁免表；需先完成「按名字判断 → 按 `characterId` 判断」的收敛 |
| GB-2 | UI 层仍有本地 `index → uid` 解析 | `LeagueShell.vue` / `WorldCupShell.vue` / `BrawlShell.vue` 各有一处 `find(p => p.index === i)?.uid` | 收敛要改三个 Shell 的目标解析路径，属行为改动；当前护栏只钉住 `GameShell`（VB-17 现场） |

**现有护栏**：`src/game/guard/`（G3 分层依赖、G2 目标解析单一入口），随 `npm run test` 一起跑。

## 关键陷阱（原 CLAUDE.md 常驻列表，2026-10-22 移出为按需查）

> 这些是踩过且容易重犯的坑。**改 `src/game/`、`src/pixi/`、`src/bridge/` 前先扫一眼本表。**

- `new Sprite()` 空纹理设 width/height → NaN scale 崩溃
- `CardSprite._renderEmpty()` 首次调用时 `_dashText` 为 null
- 冰封效果 `nextPlayer` 无深度保护 → 无限递归
- 花色 `SUITS` 为空字符串（必须保持 `♠♥♦♣`）
- `buildScene()` 传 TableLayout 尺寸**不能除以 resolution**
- 竖屏 canvas 用 `position: absolute` → 不占文档流无法滚动
- `_fenjinHeal = null` 永不清除 → 后续所有角色技能触发都被路由到风堇。**必须用 `= undefined` 或 `delete` 清除标记**(新内核已由 `pending.purpose` 取代,取消走 `dispatch({type:"cancel"})`)
- `reset1v1Game` 硬编码 `useWeather: false` → 世界杯击杀后天气消失。**重置比赛前必须保存天气状态**(新内核在 `modes/match.startNextLife` 里保存/还原)
- 联赛 `attackedThisRound` 未在回合开始清零 → **整场都被判「围攻减半」**(已修:`modes/league.onNewRound` 清零)
- 联赛和平期依赖 context 安装时机 → 首场 4 回合、后续 0 回合(已修:每场固定 `peaceRounds: 4`)
- `maxUses: Infinity` 经 JSON 存档变 `null`(已修:persistence/schema 把非有限数编码成字符串)
- 世界杯点球前必须手动把 `matchOver` 改回 false 才能推进(已修:新内核 `executePenaltyRound` 不再依赖它)
- `canUseSkill` 只看次数不看回合门槛 → AI 选中后被拒、空转(已修:拆成引擎口径 `canUseSkill` 与 UI/AI 口径 `canUseSkillNow`)
- 「高值卡低伤害」在防御吸收时误报(已修:只在目标没有防御牌时判定)
- 用 `characterId` 当身份判进球/恢复名字 → 换人或同角色对局算错(已修:比赛模式改用 `uid`)
- 牌库+墓地同时为空导致抽牌崩溃(已修:`ctx.deck.ensure` 按开局副数重生成牌库)
- 菜月昴 AI 无限存档(已修:同一回合只允许存一次档)
- 读档清空存档点 / 读档次数永不消耗(已修:读档后挂回存档点,计数按读档前值 -1)
- 换人后新角色继承上一个角色的斗志/月相(已修:换人时重置 `player.char`)
- 天气顺序：v3.5 曾改固定轮换，2026-11 按需求改回**每回合完全随机**（VB-21）；`drawWeather` 不再消费牌堆，`nextWeather` 是上一回合预掷的结果（预览即结果）
- v3.5 圣遗物在陷阱判定之后 → **总伤害先乘圣遗物倍数再与陷阱比大小**(`ATTACK_MODIFIERS` 里 `artifact.boost`;`POST_TRAP` 只剩围攻)
- v3.5 联赛 `currentRound` 与控制器 `_currentRound` 不同步 → `isLeagueFinished` 永远 false、第 19 轮选人后崩(已修:两个字段都认,`countPlayedRounds` 取实际已赛轮次)
- v3.5 联赛本轮结果把所有结果都显示成「胜」→ 改为 `主队（主） 胜/负/平 客队（客）`
- v3.5 附加赛选完人后卡死 → `startMatchWithDraft` 在 `_isTiebreaker` 时路由到 `startTiebreakerMatch`;无同分时积分榜直接返回主菜单
- v3.5 世界杯淘汰后没有总结、还能继续下一轮 → 记录 `matchHistory`,淘汰/夺冠立即进 `tournamentSummary`,只能返回主菜单
- v3.5 世界杯淘汰赛对手从全量池随机 → 按 R16/QF/SF/Final 名单抽取,并避开本届已交手球队
- v3.5 新角色/单位相关:无人机、调查、领唱、风翔剑的规则实现
- v3.5 团战战报不可滚动 / 陷阱显示真实点数 / 摸牌不显示 → 战报可滚动并自动跟随；陷阱 UI 显示诱饵点数；`drawFeed` 抽牌动画 + 攻击牌明牌（AI 摸牌不公开）
- v3.5 团战前 4 回合应为和平期 → `peaceRounds: 4`、`attackGate: "phase"`，塔群在和平期待命
- v3.5 团战防御区显示总护盾值 → 只显示张数；仅最新一张残盾显示剩余值（`maxDefenseValue`）；防御摸牌动画保持暗牌
- v3.5 陷阱给队友/塔后显示「陷阱 ?」→ 陷阱牌携带 `decoyValue`，给队友/塔时仍显示施放者的诱饵点数
- v3.5 UI 目标点击把 index 当 uid → 玩家 uid=1/2/3… 与其他玩家 index 撞号，敌人被解析成自己/队友；`unitByIndexOrUid` 改为 index 优先
- v3.5 团战立绘从顶部裁切只显示 LOGO/背景 → 英雄卡/BanPick/小头像统一 `object-position: center 30%`
- v3.5 扑克牌中央点数继承父级浅色看不清 → `card__rank-big` 按花色显式设置红/黑/棕（视觉类，无自动化测试）


