# 亡命十三街 · 技术实现地图（IMPL）

> **结论：** 这份文档只回答「代码怎么做到」，不回答「玩家体验到什么」——后者在 [`docs/GDD.md`](GDD.md)。两条铁律：**每条断言给 `路径:行号`**；**不确定就标 ⚠ 待核，不猜**。行号取值于 2026-11 工作区，代码一动就可能漂移，以代码为准。

---

## 1. 怎么用这份文档

**结论：排障按「IMPL → KNOWN_BUGS 关键陷阱 → 代码」三级下钻，不要一上来读代码。**

### 1.1 排障顺序

| 步 | 动作 | 去哪 |
| --- | --- | --- |
| 1 | 定位是哪个角色/系统，读本文对应小节（§5 角色 / §6 系统） | `docs/IMPL.md` §5、§6 |
| 2 | 看这个点上是否已有踩坑记录（大多带测试名） | [`docs/KNOWN_BUGS.md`](KNOWN_BUGS.md) 的「关键陷阱」表 |
| 3 | 读 §8 影响矩阵确认改动会波及谁 | 本文 §8 |
| 4 | 才打开代码；从 §3 给的文件与入口进 | `src/game/*` |

### 1.2 更新规则（谁在什么时候回填）

| 时机 | 要动的小节 |
| --- | --- |
| L 任务（新角色/新系统/改共享公式/schema/回放基线） | §4、§5 或 §6 对应节 + §8 + §9 + §11 |
| M（重）任务（新 `player.char` 字段 / 新 pending / 新命令 / 改共享规则） | §5 或 §6 的「状态字段 / 接入点 / 交互」+ §8 |
| M（轻）/ S 任务 | 不用回填；若踩到新坑，进 §10 并同步 `KNOWN_BUGS` |
| 每次裁决落地 | §11 追加一行「改了哪些文件 / 关键函数 / 测试名」 |

> 判定口径见 `CLAUDE.md` §1.2：**风险不是行数**。改 pending 形状、改伤害优先级、改存档字段一律按 L 处理文档。

### 1.3 与 GDD 的互链约定

两边用**同一主题编号**：本文 §6 系统 ↔ GDD §5/§8，本文 §5 角色 ↔ GDD §7.2，本文 §9 测试 ↔ GDD §13.3，本文 §11 裁决 ↔ GDD §11.4/§11.6。写规则一句带过并链 GDD，不复制规则表。

---

## 2. 一条命令的完整生命周期

**结论：`dispatch(state, cmd)` 是唯一写入口；命令函数自己决定何时 `pass()`/`extra()`，命令层不统一收尾。**

### 2.1 主链路

```
控制器/UI/AI
  → dispatch(state, command)            src/game/api.ts:103
  → kernelDispatch(ctx, command)        src/game/flow/commands/index.ts:108（switch 分发）
  → flow/commands/{attack,defense,gamble,skill,ally,misc}.ts
  → rules/* 与 characters/*（纯函数，吃 ctx）
  → 写 state（pending / hp / defensePile / char / resources …）
  → ctx.ask(...) → setPending(state, pending)   src/game/flow/pending.ts:80
  → buildView(state)                    src/game/view.ts:319（只读投影）
  → PIXI（bridge/usePixiSync、useAnimationFlow）/ DOM Shell / AI 决策
```

`api.ts` 的四个门面：`createSession`（:68）、`dispatch`（:103）、`save`（:110）、`load`（:118）；读档后必须 `rewireContext`（:95），因为 mode 换了新对象、旧 ctx 指向旧 mode。

### 2.2 `pending` 与 `step` 的关系

- `pending` 是唯一的「等待作答」载体：`{ type, purpose, asker, options, data }`（`flow/pending.ts:30`）。
- `state.step` 只是 `pending` 的**派生字符串**，为 UI 模板与动画 watcher 保留：`stepOf()`（`pending.ts:53`）把 type/purpose 映射成旧 step。
- 唯一合法写 `state.step` 的地方是 `setPending`（`pending.ts:80-84`）与 `clearPending`（:86-89）。
- `state.step` 只由 `setPending`（`pending.ts:80-84`）与 `clearPending`（:86-89）写；2026-11 已把原 7 处直写收口（`setup/turn/brawl/snapshot`）。
- 取消 = `dispatch({type:"cancel"})` → `misc.ts:20`：清 4 个兼容字段 + `clearPending` + 重置薇斯纳连击。

### 2.3 `ctx` 提供的接口

| 接口 | 位置 | 说明 |
| --- | --- | --- |
| `players.all/alive/current/byUid/byIndex` | `flow/context.ts:88-94` | 只含英雄（`state.players`） |
| `units.all/alive/byUid` | `context.ts:97-101` | 英雄 + 塔 + 召唤物（`core/units.ts:84-95`） |
| `deck.draw/ensure/discard/isExhausted` | `context.ts:104-149` | `ensure` 依次尝试墓地重构 → 按 `deckCount` 重生成（KB-8） |
| `turn.pass/extra/next/suspend/resync` | `context.ts:200-218` | 实现由 `flow/turn.ts:38 attachTurnEngine` 注入，未接线时抛错（`context.ts:233`） |
| `ask(pending)` | `context.ts:153` | 先把 pending 交给 `mode.filterPending` 改写（团战目标收敛），再 `setPending` |
| `log/dev/devDebug/devWarn/devError/hpChange` | `context.ts:55-72` | 战报写 `messageLog`；`dev*` 走 `gameLogger`（`[game]` JSON） |
| `sound(type)` | `context.ts:75-85` | 入 `soundQueue`，上限 32 条，`useSoundSync` 消费 |
| `drawEvent(cards, meta)` | `context.ts:172` | 只驱动 UI 抽牌动画，入 `drawFeed`（上限 30），**不入存档** |
| `uniqueId(prefix)` | `context.ts:194` | 替代 `Date.now()`，读档后从 `idSeq>=1e12` 续 |
| `mode` | `context.ts:227` | 模式适配器（rules + 生命周期回调） |

### 2.4 回合引擎（`flow/turn.ts`）

| 动作 | 位置 | 语义 |
| --- | --- | --- |
| `pass()` | `turn.ts:47` | 若 `turn.suspend` 有值 → 消费并原地不动；`resync` → 只挪指针；`extraAction` → `extra()`；否则推进下一位 |
| `extra()` | `turn.ts:66` | 清 pending，同一玩家再行动一次 |
| `nextPlayer()` | `turn.ts:90` | 跳过死亡/冻结者；一轮走完 → `mode.onRoundEnd` → `round++` → `roundStart` |
| `roundStart()` | `turn.ts:153` | 阶段切换 → 天气（含暴雨）→ 早期钩子带 → 圣遗物计时 → `mode.onNewRound` → 联盟/背刺倒计时 → 晚期钩子带 → `checkGameOver` |

钩子分带：`EARLY_HOOKS = 50`（`turn.ts:19`）。**⚠ 实际只有一档**：所有角色 `roundStartPriority` 都未声明，默认 `ROUND_START_PRIORITY.CHAR = 60`（`characters/index.ts:37-40,131`），于是早期带为空、月相与莉奈娅 DoT 都落在晚期带（第 250 行）。`turn.ts:215-216` 的「早期钩子(月相)」注释已过时。

---

## 3. 目录与入口地图

**结论：`src/game/` 零依赖纯逻辑，`bridge/` 是 view→渲染的单向桥，控制器只负责「建房 / 重置 / 读档」三件事。**

### 3.1 `src/game/` 子层

| 目录 | 关键文件 | 职责 |
| --- | --- | --- |
| `core/` | `cards.ts` `rng.ts` `player.ts` `units.ts` `constants.ts` `log.ts` | 牌/随机/Player 工厂/单位查询/PHASE·STEP·RANK/日志分类 |
| `rules/` | `modifiers.ts` `damage.ts` `trap.ts` `alliance.ts` `weather.ts` `artifacts.ts` | 有序加成管道、伤害唯一副作用入口、陷阱三态、联盟、天气、圣遗物 |
| `characters/` | 15 个角色模块 + `index.ts`（注册表）+ `helpers.ts` | 角色插件：`meta/stateSchema/canUse(Now)/use/onAnswer/hooks/modifiers` |
| `flow/` | `context.ts` `pending.ts` `turn.ts` `setup.ts` + `commands/*` | ctx 接线、待决模型、回合引擎、开局；`commands/index.ts` 是分发器 |
| `modes/` | `classic.ts` `match.ts` `worldcup.ts` `league.ts` `brawl.ts` + 常量 | 模式适配器：`rules` + 生命周期回调 |
| `persistence/` | `schema.ts` `save.ts` `snapshot.ts` | schema v4、存档/读档、菜月昴快照 |
| `ai/` | `index.ts` `easy.ts` `skilled.ts` `hell.ts` | 三档难度，输入是 view 的最小字段集 |
| `guard/` | `layers.test.ts` `target-resolution.test.ts` `scan.ts` | 结构护栏：G3 分层零依赖 / G2 目标解析单一入口 |
| `testing/` | `next-replay.test.ts` `scenarios.ts` `projection-next.ts` `fixtures/` | 差分回放 30 局 |
| 根级 | `api.ts` `view.ts` `types.ts` `index.ts` | 门面、只读投影、契约类型、导出集合 |
| 根级数据 | `league.ts` `leagueConstants.ts` `worldCup.ts` `worldCupConstants.ts` `diceWar.ts` `diceProbabilities.ts` `diceWarCommentator.ts` | 赛程编排与纯数据（不是内核状态机） |

### 3.2 其他目录

| 目录 | 关键文件 | 职责 |
| --- | --- | --- |
| `src/composables/` | `useGameController.ts` `useLeagueController.ts` `useWorldCupController.ts` `useBrawlController.ts` | 建会话、持 `reactive<GameState>`、存档读写、把 mode 回调接到 UI 阶段 |
| `src/components/` | `GameShell.vue` `LeagueShell.vue` `WorldCupShell.vue` `BrawlShell.vue` `DiceWarShell.vue` `ActionBar.vue` | `*Shell` 是各模式的 UI 主壳；`ActionBar` 是行动/目标按钮区 |
| `src/bridge/` | `usePixiSync.ts` `useAnimationFlow.ts` `useSoundSync.ts` | 监听只读 view → 驱动 PIXI/GSAP/音效 |
| `src/pixi/` | `GameCanvas.vue` `core/PIXIManager.ts` `layout/TableLayout.ts` `entities/*` `effects/*` | PixiJS v8 牌桌渲染 |
| `src/solo/` | `logic/{solo,soloCombat,soloConstants,soloEvents,types}.ts` + `useSoloController.ts` + `SoloShell.vue` | 单机爬塔，与多人内核无共享状态 |
| `src/audio/` | `SoundManager.ts` | 由 `soundQueue` 驱动的播放器 |

### 3.3 模式 → 入口 → 控制器 → 逻辑 → 渲染

| 模式 | 入口（`App.vue`） | 控制器 | 逻辑文件 | 渲染形态 |
| --- | --- | --- | --- | --- |
| 经典 | `gameMode='normal'` + `gameStarted`（`App.vue:118,145`） | `useGameController`（`composables/useGameController.ts:12`） | `flow/*` + `modes/classic.ts` | PIXI（`GameShell`→`GameCanvas`） |
| 世界杯 | `gameMode='worldcup'` + `wcStarted`（`App.vue:167,188`） | `useWorldCupController`（`:114`） | `worldCup.ts` + `modes/match.ts` + `modes/worldcup.ts` | PIXI（`WorldCupShell` 内嵌 `GameShell`） |
| 联赛 | `gameMode='league'` + `leagueStarted`（`App.vue:199`） | `useLeagueController`（`:153`） | `league.ts` + `leagueConstants.ts` + `modes/league.ts` | 对局 PIXI（`GameShell`），选秀/积分榜 DOM |
| 3v3 团战 | `gameMode='brawl'`（`App.vue:207`） | `useBrawlController`（`:101`） | `modes/brawl.ts` + `core/units.ts` | DOM（`BrawlShell`） |
| 单机 | `gameMode='solo'`（`App.vue:153`） | `useSoloController`（`solo/useSoloController.ts:131`），入口阶段/角色选择在控制器内 | `solo/logic/*`（5 角色插件 / 3 章 / 37 卡 / 12 敌人 / 12 事件） | DOM（`SoloShell`） |
| 骰子战争 | `gameMode='dicewar'`（`App.vue:160`） | 无独立控制器，状态在 `DiceWarShell.vue` | `diceWar.ts` + `diceProbabilities.ts` + `diceWarCommentator.ts` | DOM（`DiceWarShell`） |

---

## 4. 角色实现索引

**结论：15 个角色 = 15 个独立模块 + 一处注册；新增角色必须同时改 `characters/index.ts`（`CHARACTER_DEFS`，:62）与 `persistence/schema.ts`（若新增 `char.*`，见 :151 `normalizeCharState` 白名单）。**

| id | 名称 | HP | speed | 文件（行数） | `char.*` 字段 | 主动接口 | hooks | modifiers | pending purpose | 测试 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 温迪 | 11 | 10 | `characters/venti.ts`(64) | — | `canUse=baseCanUse` / `canUseNow`(minRound 10) / `use` | — | — | `attack`（`data.source=venti`） | `flow/flow.test.ts` 1 |
| 2 | 钟离 | 12 | 9 | `characters/zhongli.ts`(94) | — | `use` + `onAnswer` | — | — | `skill:zhongli`（仅团战） | 无 |
| 3 | 雷电将军 | 11 | 10 | `characters/raiden.ts`(80) | — | `canUseNow`(minRound 10) / `use` + `onAnswer` | — | — | `skill:raiden` | `characters/raiden.test.ts` 3 |
| 4 | 纳西妲 | 12 | 9 | `characters/nahida.ts`(63) | — | `use` + `onAnswer` | — | — | `skill:nahida`(type SCRY) | 无 |
| 5 | 芙宁娜 | 11 | 10 | `characters/furina.ts`(70) | — | `canUseNow`(minRound 4) / `use` + `onAnswer` | — | — | `skill:furina` | `flow/flow.test.ts` 1 |
| 6 | 玛薇卡 | 12 | 9 | `characters/maweika.ts`(47) | `fightingSpirit` | `canUse=()=>false`（被动） | `onDamageDealt`(60) | 加成在 `rules/modifiers.ts:128`(priority 40) | — | `rules/rules.test.ts` 2 + `modes/match.test.ts` 1 |
| 7 | 哥伦比娅 | 11 | 10 | `characters/zolumbia.ts`(45) | `moonPhase` | 被动 | `onRoundStart`(60) | `modifiers.ts:118`(30) / `:228`(30) | — | 无 |
| 8 | 风堇 | 11 | 10 | `characters/fenjin.ts`(101) | — | `canUseNow`(requireNormal) / `use` + `onAnswer` | `onDamageDealt`(60) | — | `skill:fenjin` | 无 |
| 9 | 莉奈娅 | 12 | 9 | `characters/liniya.ts`(116) | — | `canUseNow`(requireNormal) / `use` + `onAnswer` | `onRoundStart`(60) | `modifiers.ts:139`(50) | `skill:liniya`(type LINIYA) | 无 |
| 10 | 爱蜜莉雅 | 12 | 9 | `characters/aimiliya.ts`(48) | — | `use` + `onAnswer` | — | — | `skill:aimiliya.freeze` | 无 |
| 11 | 菜月昴 | 11 | 10 | `characters/caiyueang.ts`(114) | — | `canUse` 特判 / `canUseNow` / `use` + `onAnswer` | — | — | `skill:caiyueang`(type SAVE_OR_LOAD) | `flow/flow.test.ts` 3 |
| 12 | — | — | — | **编号空缺，不要补位** | — | — | — | — | — | — |
| 13 | 砂狼白子 | 12 | 9 | `characters/shalangbaizi.ts`(229) | 召唤物 `char.targetUid/targetKind` | `canUse`/`canUseNow`(需 normal) / `use` + `onAnswer` | `onTurnStart` / `onDefense` | 借用 `ATTACK_MODIFIERS`（无人机）/`DEFENSE_MODIFIERS` | `skill:shalang.summon` | `characters/v35.test.ts` 5 |
| 14 | 橘雪梨 | 11 | 10 | `characters/juxueli.ts`(92) | — | 被动（`canUse=false`）+ `onAnswer` | — | — | `investigate:guess` | `v35.test.ts` 4 + `v35-flow.test.ts` 2 |
| 15 | 沃雅妮莎 | 12 | 9 | `characters/woyanisha.ts`(101) | `chorus` | `canUse`/`canUseNow` / `use` + `onAnswer` | `onDefense` | — | `skill:woyanisha` | `v35.test.ts` 3 + `v35-flow.test.ts` 1 |
| 16 | 薇斯纳 | 11 | 10 | `characters/weisina.ts`(65) | `attackStreak` | 被动 | — | `attackModifiers` priority **85** | — | `v35.test.ts` 4 |

---

## 5. 角色逐节

### 5.1 首发 11 人

#### 1 温迪 · 千风之诗

- **文件与定位**：`src/game/characters/venti.ts`（64 行），纯主动；零 `stateSchema`、零 hooks、零 modifiers。
- **状态字段**：无 `player.char.*`；次数在 `player.resources.skillUses`（`meta.maxUses=3`，:20），在 `use()` 内扣减（:43）。
- **接入点**：`canUse: baseCanUse`（:25）；`canUseNow: withTurnGate(baseCanUse,{minRound:10,requireNormal:true})`（:26）。`use()` 自己再判和平期（:30）与 `round<10`（:34）——引擎口径不带门槛，只写拒绝日志（KB-3）。
- **结算**：不走 `attack()` 的摸牌链。自查抽 2 张 → `total = cards[0].value + cards[1].value`（:42）→ 写兼容字段 `pendingVentiCards` / `pendingAttackCard`（:46-47）→ 发 `purpose:"attack"` + `data.source="venti"`（:56-62）。真正结算在 `attackTarget`（`commands/attack.ts:157` 打印双卡），因此**吃整条普攻链**：全部 `ATTACK_MODIFIERS`、陷阱、围攻减半、联盟平摊、防御吸收。
- **交互**：TARGET / `attack` / options=`enemyTargetUids`；UI 走 `GameShell.vue:213 onTarget` → `attackTarget`；AI 按普通攻击处理（`ai/index.ts:116-122`：`skill` 分支未覆盖 id 1，落回 `"attack"`）。取消走 `cancel`。
- **测试**：`src/game/flow/flow.test.ts` ›「KB-3 技能门槛… 温迪第 5 回合:按钮置灰,但引擎仍会给出拒绝日志」。
- **坑**：① 次数在 `use()` 就扣（:43），`attackTarget` 被取消不退；② PIXI 收牌动画靠 `pendingAttackCard → null` 触发，`attack.ts:170-171` 主动清，改双卡展示要同步 `bridge/usePixiSync.ts:82` 与 `useAnimationFlow.ts`；③ 注释里的「第 10 回合解锁」同时存在于 `canUseNow` 与 `use`，两处必须同步改，否则 AI 点亮但被拒。

#### 2 钟离 · 坚如磐石

- **文件与定位**：`src/game/characters/zhongli.ts`（94 行），主动；单次（`maxUses=1`，:37）；**唯一在 `use()` 里按 `mode.rules.teamSkills` 分叉的角色**（:46，全库仅此一处读该字段）。
- **状态字段**：无 `char.*`；护盾是**牌**，push 进 `player.defensePile`（:62/:83），`isShield:true` 的合成牌（`shieldCard()` :14-22），入墓时被 `damage.ts:80`/`:101` 的 `isShield` 判断跳过。
- **接入点**：`canUse: baseCanUse`（:42），无 `canUseNow`。`use()` 分两条路：`mode.rules.teamSkills` 为真（团战）→ 发 TARGET pending（:48-56）；否则直接给自己套盾 + `ctx.turn.pass()`（:59-73）。
- **结算**：不造成伤害，不进伤害链；护盾牌参与 `applyDamage` 的防御吸收循环（`rules/damage.ts:70-104`）。护盾值 = `18 + (maxHp-hp)×2`（:61），团战分支按**获得者**的已损失血量算（:81）。
- **交互**：TARGET / `skill:zhongli` / options=`friendlyUnitUids`（含塔）；UI `GameShell.vue:221 onSkillTarget` → `skillAnswer`；团战的 options 会被 `modes/brawl.ts:459` 再过一遍「己方」。取消 → `cancel`。
- **测试**：无。
- **坑**：`shieldCard` 用 `Object.assign` 写 `suit/rank` 占位文案（:21），`Card` 类型上没有这两个占位含义；`isShield` 牌不计入沃雅妮莎领唱（`damage.ts:158`）也不进墓。

#### 3 雷电将军 · 无想的一刀

- **文件与定位**：`src/game/characters/raiden.ts`（80 行），主动单次（`maxUses=1`）。
- **状态字段**：无 `char.*`。
- **接入点**：`canUse: baseCanUse`（:26）；`canUseNow` minRound 10（:27）；`use()` 判和平期（:31）与 `round<10`（:35）后发 pending；`onAnswer()` 扣次数并结算（:54）。
- **结算**：**不走加成管道**，直接 `27 + (currentWeather==="sun" ? 2 : 0)`（:55-62）后 `applyDamage`（:76）。因此不吃联赛/月相/斗志/联盟/背刺/圣遗物/薇斯纳，也不吃陷阱判定与围攻减半，但**吃防御牌吸收**（在 `applyDamage` 内部）。
- **交互**：TARGET / `skill:raiden` / `enemyTargetUids`；UI 会飞牌（`GameShell.vue:243`）；取消 → `cancel`。
- **测试**：`src/game/characters/raiden.test.ts` 3 条（27 / 烈日 29 / 不随斗志变化）。
- **坑**：**T-5 已删掉 `characterId===6` 的「吃斗志」死分支**；若别处再引入「雷电吃加成」的设想，注意它与 `rules/modifiers.ts` 完全无关——加成只在普攻/无人机/调查这三条路上。

#### 4 纳西妲 · 智慧之殿堂

- **文件与定位**：`src/game/characters/nahida.ts`（63 行），主动 3 次；唯一用 `PENDING.SCRY` 的角色。
- **状态字段**：无 `char.*`；暂存的 5 张牌写兼容字段 `state.scryCards`（:29，收尾 :55 清空）。
- **接入点**：`canUse: baseCanUse`（:24），无 `canUseNow`（任何回合可开）。`use()`：`ensure(5)` → 抽 5 张 faceUp → 发 SCRY pending（:32-38）。
- **结算**：无伤害。`onAnswer(order)` 把索引数组映射回牌、`reverse()` 后 `push` 回牌库顶（:47-54），再 `ctx.turn.extra()`（:61）。
- **交互**：SCRY / `skill:nahida` / options 为空（无目标约束）；`stepOf` 映射到 `STEP.SKILL_NAHIDA`（`pending.ts:58`）；UI `GameShell.vue:289 onNahidaOrder` → `skillAnswer(order)`；AI `ai/index.ts:177 decideNahidaOrder`。取消 → `cancel`，5 张牌**不退回牌库**（已从 `deck` 移除，`scryCards` 被清）。
- **测试**：无。
- **坑**：`onAnswer` 直接读 `pending.data.cards`（:48），改 pending 载荷要同步；`scryCards` 是兼容字段，`cancel`/`restoreState` 都会清它（`misc.ts:27`、`snapshot.ts:89`）。

#### 5 芙宁娜 · 审判

- **文件与定位**：`src/game/characters/furina.ts`（70 行），主动 3 次（:20）。
- **状态字段**：无 `char.*`；`player.effects.ignoreTrapThisTurn` 在 `use()` 就置真（:39），在 `attackTarget` 收尾清（`attack.ts:302`）。
- **接入点**：`canUseNow: withTurnGate(...,{minRound:4,requireNormal:true})`（:26）；`use()` 判和平期/round<4（:30-37）→ 发 TARGET（:42-48）；`onAnswer` 交换陷阱与诱饵（:56-65）。
- **结算**：无伤害。交换后重算 `trap.decoyValue`（:62）——对外展示的点数始终跟诱饵走（团战/经典一致）。
- **交互**：TARGET / `skill:furina` / `otherUnitUids`（含塔与召唤物）；UI `GameShell.vue:221`；AI `ai/index.ts:118` 映射成 `skillFurina`。取消 → `cancel`，但 `ignoreTrapThisTurn` 已在 `use()` 置真，**取消不回滚**（`misc.ts:20` 不清该字段）。
- **测试**：`src/game/flow/flow.test.ts` ›「芙宁娜第 3 回合置灰,第 4 回合可用」1 条。
- **坑**：`ignoreTrapThisTurn` 的生命周期跨「技能 → 攻击」两次命令，只在 `attackTarget`（`attack.ts:302`）与 `nextPlayer`（`turn.ts:129`）清；改这两处会直接影响芙宁娜。

#### 6 玛薇卡 · 焚焰（被动）

- **文件与定位**：`src/game/characters/maweika.ts`（47 行），纯被动；`canUse()` 恒 false（:26-28）；`maxUses: Infinity`（:21）。
- **状态字段**：`player.char.fightingSpirit`，默认 0（`stateSchema` :24）；写入两处——本模块 `onDamageDealt`（击穿防御，:32-45）与 `rules/trap.ts:110 addSpirit`（陷阱平局/击破，:82-84、:92-94）；上限 5 在两处各自 `Math.min(5, …)`。清空：**无主动清空**，团战复活由 `brawl.ts:120` 重写 `player.char`，换人由 `match.ts:428` 重写。
- **接入点**：加成走 `ATTACK_MODIFIERS` 的 `spirit`（`rules/modifiers.ts:128-138`，priority 40 = `PRIORITY.SPIRIT`），只对 `characterId===6` 生效；钩子 `onDamageDealt` 默认 priority 60。
- **结算**：普攻链第 7 步（加法群）把 `+层数` 加到总值；此后仍过陷阱、围攻、联盟平摊、防御吸收。**注意陷阱平局时加斗志发生在 `resolveTrap` 内部**，而加成已经算完，所以本次不吃新斗志。
- **交互**：无 pending；Stamina 数字经 `view.ts:247` 映射为 `fightingSpirit`，`PlayerTableSprite._updateStatus()` 显示。
- **测试**：`src/game/rules/rules.test.ts` 2 条（加法群里「+3 斗志」、:332「玛薇卡击破陷阱 +1 斗志」）+ `src/game/modes/match.test.ts` ›「换人清空角色私有状态(KB-11)」。
- **坑**：上限 5 分散在 `maweika.ts:39`、`rules/trap.ts:116` 两处；只改一处会造成「击破加满 5、击穿继续加」。`stateSchema` 里的默认值经 `characterStateFor()`（`characters/index.ts:109`）返回**共享对象**，赋给 player 必须 `structuredClone`（`core/player.ts:120`、`match.ts:428`、`brawl.ts:120`）。

#### 7 哥伦比娅 · 三月交辉之刻（被动）

- **文件与定位**：`src/game/characters/zolumbia.ts`（45 行），纯被动；`canUse()` 恒 false（:27-29）；`maxUses: Infinity`。
- **状态字段**：`player.char.moonPhase`，默认 0（:25）；只在 `onRoundStart` 里 `(n+1)%3` 轮换（:36），无清空点（换人/复活时由 `char` 重写回到 0）。
- **接入点**：轮换钩子 `onRoundStart`（:33），priority 60 → **落在晚期带**（§2.4）。加成数值不在本模块：弦月 +4 攻在 `rules/modifiers.ts:118-127`（`moon.waxing`，priority 30），满月 +3 防在 `:228-236`（`moon.full`，30）；新月赌命抽 3 在 `commands/gamble.ts:20`。
- **结算**：普攻链加法群第 3 步 / 防御管道第 3 步；不吃陷阱前置差异（与其它加法同带）。
- **交互**：无 pending；`view.ts:248` 映射 `moonPhase`。
- **测试**：无（`modes/match.test.ts` 只把它当"上一个角色的私有状态"来验证换人清空）。
- **坑**：`ctx.log` 写死「哥伦比娅月相」（:39），不写玩家名——与旧实现一致，别"顺手修"（会改回放日志）。月相在**圣遗物计时与模式回调之后**才轮换。

#### 8 风堇 · 重见澄澈晴空

- **文件与定位**：`src/game/characters/fenjin.ts`（101 行），主动 1 次 + 被动回血（混合）。
- **状态字段**：无 `char.*`；主动会永久改 `player.maxHp += 3`（:53）。
- **接入点**：`canUseNow: withTurnGate(baseCanUse,{requireNormal:true})`（:30）；`use()` 判和平期（:33）、扣次数（:37）、发 TARGET（:38-44）；`onAnswer` 回满并结算伤害（:48-76）。
- **结算**：伤害 = `回复量 × 2`（:54-56），直接 `applyDamage`（:74）——**不吃加成管道/陷阱/围攻**，只吃防御吸收。被动 `onDamageDealt`（:80-99）：本次带陷阱（未触发反弹/平局）+ 击穿防御张数 = 回血量，上限 `maxHp`。
- **交互**：TARGET / `skill:fenjin` / `enemyTargetUids`；UI 会飞牌（`GameShell.vue:243`）；取消 → `cancel`。
- **测试**：无。
- **坑**：KB-2 的 `_fenjinHeal` 老坑已由 `pending.purpose` 取代（`KNOWN_BUGS` 顶部表）；被动回血在 `runDamageDealtHooks` 里与玛薇卡同带（60），顺序按注册表（玛薇卡 id6 先于风堇 id8）。`maxHp` 增长会被存档带上（无特别处理），但**读档后不会重复 +3**，因为不再触发 `onAnswer`。

#### 9 莉奈娅 · 青春之力的馈赠

- **文件与定位**：`src/game/characters/liniya.ts`（116 行），主动 1 次 + 回合开始持续效果（混合）；唯一用 `PENDING.LINIYA` 的角色。
- **状态字段**：无 `char.*`；`player.effects.stealTarget = {uid, turns:3}`（:65）、`player.effects.dotTarget = {uid, turns:5}`（:72）、`player.effects.damageBonus[uid] += 2`（:66-67，永久，不清）。
- **接入点**：`canUseNow` requireNormal（:40）；`use()` 发 LINIYA pending（:48-54，`data.subSkills=[1,2]`）；`onAnswer({targetUid, subSkill})`（:58-79）写效果；`onRoundStart`（:83-114）先 DoT 后偷牌。
- **结算**：DoT 每回合 `applyDamage 5`（:94，无视陷阱/不吃加成）；偷牌把目标 `defensePile.pop()` 移到自己防御区并翻面（:106-108）；`damageBonus` 由 `modifiers.ts:139-150`（priority 50）在普攻加法群加，只对 `characterId===9` 且目标 uid 命中时生效。
- **交互**：LINIYA / `skill:liniya` / `otherUnitUids`；`stepOf` → `STEP.LINIYA_PICK`（`pending.ts:60`）；UI `GameShell.vue:249 onLiniyaSkill(idx, sub)` 发 `{targetUid, subSkill}`；AI `ai/index.ts:190`。团战 `filterPending` 对 `skill:liniya` 直接放行（`modes/brawl.ts:441`）。
- **测试**：无。
- **坑**：`damageBonus` 以 **uid** 为键（`types.ts:92`），view 再折算成 index（`view.ts:217-221`）——改键类型会同时坏存档与渲染。DoT 的 `turns--` 与 `null` 清理绑在一起（:95-99），目标死亡时直接置 null。

#### 10 爱蜜莉雅 · 冻结

- **文件与定位**：`src/game/characters/aimiliya.ts`（48 行），主动 2 次（`maxUses=2`）。
- **状态字段**：无 `char.*`；写**目标**的 `player.effects.frozenBy = 施法者 uid`（:42）。
- **接入点**：`canUse: baseCanUse`（:24），无 `canUseNow`；`use()` 扣次数 + 发 TARGET（:26-36）→ `onAnswer` 写冻结 + `ctx.turn.extra()`（:38-46）。
- **结算**：无伤害。冻结的消费点在回合引擎：`turn.ts:119-125` 跳过行动并清 `frozenBy`（无深度保护，见 §10.1 已知陷阱）。
- **交互**：TARGET / `skill:aimiliya.freeze` / `enemyHeroUids`（团战只允许英雄，`brawl.ts:456`）；UI 普通 `skillAnswer`；取消 → `cancel`（次数已扣）。
- **测试**：无。
- **坑**：**冻结会打断薇斯纳连击**——`:44` 直接 `target.char.attackStreak = 0`，不经过 `helpers.ts:63`。这是「连击清零」的第 3 个写点（另外两处是 `attack.ts:143` 自增与各命令里的 `resetAttackStreak`），改连击规则必须三处一起看。

#### 11 菜月昴 · 死亡回归

- **文件与定位**：`src/game/characters/caiyueang.ts`（114 行），主动 3 次读档（`loadMaxUses=3`）；唯一用 `PENDING.SAVE_OR_LOAD` 的角色。
- **状态字段**：无 `char.*`；存档点写 `player.effects.savepoint`（:81，整局快照 `snapshotState`）；`state.turn.savedBy` 记「本回合谁已存档」（:83），在 `turn.ts:130` 每回合清。
- **接入点**：`canUse` 特判只要求「行动步」（:46-49，引擎口径保留旧行为、不查次数/天气/圣遗物）；`canUseNow` 额外要求 `turn.savedBy !== uid`（:55-58，KB-9）；`use()` 发 SAVE_OR_LOAD（:60-72）；`onAnswer` 分 save/load（:74-113）。
- **结算**：存档 = `snapshotState(state)`（`persistence/snapshot.ts:40`，含 players/towers/summons/deck/grave/round/phase/weather，**不含 pending/兼容字段**）；读档 = `restoreState(ctx, savepoint)`（:61）后把存档点挂回自身、次数按读档前值 `-1`（:107-108，KB-10）。两者都 `ctx.turn.extra()`。
- **交互**：SAVE_OR_LOAD / `skill:caiyueang` / options 空，`data={hasSavepoint, loadUses}`；`stepOf` → `STEP.CAIYUEANG_PICK`；UI `GameShell.vue:257/262` 两个按钮；AI `ai/index.ts:204`。取消 → `cancel`。
- **测试**：`src/game/flow/flow.test.ts` 3 条（KB-9 存档后置灰、KB-10 连续读档、菜月昴不受回合门槛）。
- **坑**：读档会把 `state.step` 直接写成 `PICK_ACTION`（`snapshot.ts:90`，§10.2 直写点之一），并且**清掉 `pending`**；`savepoint` 不参与存档（`schema.ts:196`、`save.ts:152-154`），所以「存档退出 → 读档回来」后菜月昴的存档点会丢。

### 5.2 v3.5 新增 4 人

#### 13 砂狼白子 · 无人机部署

- **文件与定位**：`src/game/characters/shalangbaizi.ts`（229 行，最长角色模块），主动 2 次 + 两个钩子；唯一召唤单位来源。
- **状态字段**：本人无 `char.*`；召唤物是独立 `Player`（`kind:"drone"`），`char.targetUid/targetKind` 记录索敌（:183）。常量 `DRONE_HP=5`、`DRONE_DAMAGE=3`（:33-34）。`state.summons` 由 `createUnit` + `nextUnitUid`（`core/units.ts:15,56`）创建，index 从 200 起（:176）。
- **接入点**：`canUse` 额外要求「非和平期 + 没有存活无人机」（:135-139）；`canUseNow` 同上 + requireNormal（:140-146）；`use()` 发 TARGET（:148-162）；`onAnswer` 建无人机并 `ctx.turn.pass()`（:164-194，召唤当回合结束行动）。`onTurnStart`（:197-199）在**主人回合**开火（无人机没有自己的回合）；`onDefense`（:202-227）让无人机同抽一张防御牌。
- **结算**：无人机伤害走 `reduceModifiers(DRONE_DAMAGE, ATTACK_MODIFIERS)`（:100-105，吃天气/圣遗物/联盟/薇斯纳等），再过 `applyDamage(..., cause:"drone")`（:113）——**没有陷阱判定、没有围攻减半、不吃联盟平摊**（`splitAllianceDamage` 不在该路径）。索敌顺序：原目标存活 → 原塔的同队下一座 → 敌方英雄按「防御值 → HP → index」升序 → 敌方塔（:43-83）。
- **交互**：TARGET / `skill:shalang.summon` / `enemyTargetUids`；UI 普通 `skillAnswer`；团战 `filterPending` 让无人机不能被布置陷阱（`brawl.ts:450`）。取消 → `cancel`（次数已扣）。
- **测试**：`src/game/characters/v35.test.ts` 5 条（部署+3 伤 / 天气圣遗物 (3+2)×1.5=8 / 防御带盾 / 主人阵亡一起消失 / 自动改打防御最低者）。`v35-flow.test.ts` 里那条「摸牌会写入 drawFeed」是通用攻击用例，**不是白子专项**。
- **坑**：主人阵亡时无人机一起消失的逻辑在 `rules/damage.ts:201-210`（`kill` 里遍历 `state.summons`），**不在本模块**；无人机的 `char` 会被 `schema.ts:151 normalizeCharState` 按白名单过滤——新增 `char` 字段必须同时加白名单，否则存档往返丢字段。

#### 14 橘雪梨 · 调查

- **文件与定位**：`src/game/characters/juxueli.ts`（92 行），纯被动；但普攻被**命令层**整体替换。
- **状态字段**：无 `char.*`、无 `stateSchema`。
- **接入点**：`canUse()` 恒 false（:40-42）；真正的入口是 `commands/attack.ts:58-68`（`characterId===14` → 发 `attack:investigate` 而不抽牌）与 `attack.ts:342 resolveInvestigateTarget`；作答由本模块 `onAnswer`（:44-91）处理。
- **结算**：三条分支——目标无陷阱 → 7 点普攻（`attack.ts:364-402`，吃 `ATTACK_MODIFIERS`+`POST_TRAP`，**忽略陷阱**）；猜中 → 拆陷阱（入墓）+ `20 + (烈日?2:0)`，再按 `pending.data.besieged` 减半（:69-79）；猜错 → 无事（:80-87）。伤害走 `applyDamage`，吃防御吸收，不吃联盟平摊。
- **交互**：`attack:investigate`（选人）→ `investigate:guess`（选点数 1–13，`attack.ts:353-360`）/ `data={targetUid, besieged}`；`stepOf` 把前者映射 `ATTACK_SHOW_CARD`、后者落到 `SKILL_PICK_TARGET`；UI `GameShell.vue:225` 用 `idx` 直接当猜值发 `skillAnswer`。取消 → `cancel`。
- **测试**：`v35.test.ts` 4 条（猜中 20 / 猜错保留 / 烈日+围攻 / 战报不暴露点数）+ `v35-flow.test.ts` 2 条（无陷阱 7 点、猜中流程）。
- **坑**：真实陷阱点数**只允许进 devLog**（:85），任何战报文案都不能带；围攻计数在 `resolveInvestigateTarget` 里就 +1（`attack.ts:349`），所以「调查没打中」也算受击次数。⚠ 团战 `filterPending` 的 `attack:investigate` 排除塔的分支（`brawl.ts:453-455`）位于 `:446` 已 `return` 之后，**不可达**——团战里调查实际可选塔。

#### 15 沃雅妮莎 · 终幕领唱

- **文件与定位**：`src/game/characters/woyanisha.ts`（101 行），被动攒层 + 主动释放（混合）；`maxUses: Infinity`（:34）。
- **状态字段**：`player.char.chorus`，默认 0（:37）；写点两处——本模块 `onDefense`（:96）与 `rules/damage.ts:157 notifyDefenseBroken`（:163，按**牌的 ownerUid** 判定，给队友的牌也算自己的）；清空只在主动结算 `chorus -= stacks`（:79）。
- **接入点**：`canUse` 要求非和平期 + `chorus>0`（:39-43）；`canUseNow` 同上 + requireNormal（:44-50）；`use()` 发 TARGET（:52-69）；`onAnswer` 取 `min(chorus, 20)` 层、扣层、`applyDamage(stacks)`（:71-91）。`CHORUS_MAX_PER_CAST=20`（:19）。
- **结算**：**直伤**，每层 1 点，不走加成管道、不吃陷阱/围攻/圣遗物；吃防御吸收。
- **交互**：TARGET / `skill:woyanisha` / `enemyTargetUids`（团战可打塔）；UI 普通 `skillAnswer`；取消 → `cancel`。
- **测试**：`v35.test.ts` 3 条（防御 +1 / 自己的牌被击破 +1（含给队友）/ 开大消耗并封顶 20）+ `v35-flow.test.ts` 1 条（非沃雅妮莎防御不误加）。
- **坑**：`notifyDefenseBroken`（`damage.ts:157`）依赖 `card.ownerUid`，而 `ownerUid` 只在 `commands/defense.ts:80 placeDefenseCard` 与 `shalangbaizi.ts:224` 写入——绕开 `placeDefenseCard` 直接 push 防御牌（联赛补给 `modes/league.ts:162`、复活发牌 `brawl.ts:155`）都不会带 `ownerUid`，此时回退到 `target.uid`。

#### 16 薇斯纳 · 风翔剑（被动）

- **文件与定位**：`src/game/characters/weisina.ts`（65 行），纯被动；`canUse()` 恒 false（:38-40）；`maxUses: Infinity`。
- **状态字段**：`player.char.attackStreak`，默认 0（:36）。写点：`attack.ts:143-150` 自增（结算前 +1）；清零 8 处——`helpers.ts:63 resetAttackStreak`（被 `defense.ts:23`、`gamble.ts:15`、`skill.ts:30`、`ally.ts:28`、`betray.ts:77`、`misc.ts:13`、`misc.ts:23` 调用）与 `aimiliya.ts:44` 直写。
- **接入点**：`attackModifiers`（:42-64），priority **85**（`COMBO_PRIORITY`，:11）——排在圣遗物 80 之后、陷阱判定之前，且**高于** `PRIORITY.BESIEGE=90`，所以围攻减半仍在其后。
- **结算**：普攻链第 7 步的角色管道；倍数表 `3→×1.5 保底10 / 4→×2 保底15 / 5+→×3 保底20`（:14-18），`Math.max(floor, Math.ceil(value*mult))`（:51）。因为它排在圣遗物之后，**圣遗物倍数先乘、连击再乘**（顺序即规则）。
- **交互**：无 pending；`view.ts:251` 映射 `attackStreak`。
- **测试**：`v35.test.ts` 4 条（×1.5 向上取整 / ×2 保底 / ×3 与 9 连 / 前两次无加成）。
- **坑**：**跨 3 个文件维护**——自增在 `attack.ts`、清零在 `helpers.ts` + 6 个命令点、冻结清零在 `aimiliya.ts`；`cancel` 与圣言自明也清零（`misc.ts:13,23`）。任何「新增一种非攻击行动」都必须在这里接一个清零点，否则连击会白涨。

---

## 6. 系统实现

### 6.1 伤害管道（普攻 11 步）

**结论：顺序即规则；priority 是规则的一部分，改动必须重跑差分回放。**

| # | 步骤 | 位置 |
| --- | --- | --- |
| 1 | 门槛：`attackGate==="phase"` 看 `state.phase`，否则看 `round>=attackMinRound` | `commands/attack.ts:45-55` |
| 2 | 摸 1 张或替换成调查（橘雪梨）；写 `pendingAttackCard`、发 TARGET | `attack.ts:58-97` |
| 3 | 目标校验：不能打盟友（`blockAllyAttack`）、不能打队友 | `attack.ts:119-132` |
| 4 | 围攻计数：本回合第 2 次起 `besieged=true`（塔也吃，无人机不吃） | `attack.ts:140`、`attack.ts:316-335` |
| 5 | 薇斯纳连击自增 | `attack.ts:143-150`；`weisina.ts:42` |
| 6 | 基础值：`pending.data.total ?? pendingAttackCard.value` | `attack.ts:152-155` |
| 7 | `ATTACK_MODIFIERS`（团战劣势 5→联赛 10→天气 20→月相 30→斗志 40→莉奈娅 50→联盟 60→背刺 70→圣遗物 80）+ 角色管道（薇斯纳 85），合并后稳定排序 | `attack.ts:188-194`；`rules/modifiers.ts:14-24,96-190`；`modifiers.ts:250-275` |
| 8 | 陷阱判定（三态，见 6.2）；反弹/平局立即 return | `attack.ts:203-209`；`rules/trap.ts:43` |
| 9 | `POST_TRAP_MODIFIERS`：只剩围攻减半 `max(1, ceil(v/2))` | `attack.ts:215-221`；`modifiers.ts:188-204` |
| 10 | 联盟平摊（见 6.4），先给盟友结算再给目标 | `attack.ts:223-235`；`rules/alliance.ts:82` |
| 11 | `applyDamage`：赌命惩罚 +1 → 防御吸收 → 扣血 → clamp → 死亡处理 | `attack.ts:239`；`rules/damage.ts:43-154` |
| 收尾 | `recordDefenseBreak` → 异常检测（伤害偏差/高值卡低伤害）→ `runDamageDealtHooks` → 弃牌 → 清 `ignoreTrapThisTurn` → `turn.pass()` | `attack.ts:243-305,406-428` |

`applyDamage`（`damage.ts:43`）是**唯一副作用入口**：防御牌循环（:70-104，改牌用 `defenseValue` 不改 `value`，残盾留场、破盾入墓并 `notifyDefenseBroken`）→ 扣血 + `hpChange` 日志（:127）→ `kill()`（:172：标死、弃牌入墓、解散联盟、召唤物消失、`mode.onPlayerDeath` + `checkGameOver`）。

### 6.2 陷阱三态 / 击破计数 / 圣遗物 / 圣言自明

| 项 | 实现 |
| --- | --- |
| 三态 | `rules/trap.ts:43 resolveTrap`：`v<trap` → 反弹（攻击者吃 `trapValue`）；`v===trap` → 双方各吃 `trapValue`；`v>trap` → 击破、攻击值继续走第 9 步。三态都 `consumeTrap`（陷阱+诱饵入墓，:101） |
| 无视陷阱 | `attacker.effects.ignoreTrapThisTurn`（`trap.ts:48`），由芙宁娜 `use()` 置真 |
| 击破计数 | 陷阱击破/平局 `+2`（`artifacts.ts:164 recordTrapBreak`）；防御牌每张 `+1`（`artifacts.ts:182 recordDefenseBreak`，由 `attack.ts:243` 调）；只有 `artifact.id != null` 才计 |
| 圣遗物表 | `artifacts.ts:37 ARTIFACTS`：1=角斗士（`×1.5` 向上取整）、2=乐团（50% 暴击 `×2`，走 `ctx.rng.chance`） |
| 圣遗物结算位 | `ATTACK_MODIFIERS` 的 `artifact.boost`（`modifiers.ts:172-181`，priority 80）——**陷阱判定之前**（VB-9） |
| 圣言自明 | `canUseHolyWord`（`artifacts.ts:63`）：`breakCount>=8` + `holyWordUses>0` + 未激活 + `pending==null`；`executeHolyWord`（:76）：扣 8 击破、次数 -1、`active=true, roundsLeft=2`、`ctx.turn.extra()` |
| 计时 | `tickArtifactRounds`（`artifacts.ts:201`）在每回合 `roundStart` 第 4 步（`turn.ts:219`）递减，归零取消 |
| 团战例外 | 复活**不重置** `holyWordUses`/`breakCount`，只 `active=false/roundsLeft=0`（`brawl.ts:119,139`，T-4） |

### 6.3 联盟 / 背刺

| 项 | 实现 |
| --- | --- |
| 常量 | `ALLIANCE_TURNS=5`、`BETRAYAL_PENALTY_TURNS=10`、`ALLIANCE_MIN_PLAYERS=4`（`rules/alliance.ts:9-11`） |
| 结盟门槛 | `canFormAlliance`（`alliance.ts:37`）：非和平期 + `rules.alliance!==false` + 人数 ≥4 + 自己/对方无盟友 + 无背刺惩罚；命令层另挡一遍（`commands/ally.ts:18-37`） |
| 平摊 | `splitAllianceDamage`（`alliance.ts:82`）：`reduced=value-2`、`ally=floor(reduced/3)`、目标拿余数；调用点在 `attack.ts:226`（**围攻减半之后**，所以先减半再平摊） |
| 击杀奖励 | `attack.ts:409-424` 的 `rules.allyKillBonus`（priority **15**）给盟友置 `allyKillBonus`；结算在下一回合 `roundStart`：`turn.extraAction=true`（`turn.ts:241-246`） |
| 背刺 | `commands/ally.ts:69 betray`：抽 1 张 `+4` 直伤 → 自己防御/陷阱全明 → `betrayalPenalty=10`（**硬编码 10**）→ 解散联盟 → 击杀盟友则回满血 + 2 张防御牌 |
| 自动解散 | 联盟到期（`turn.ts:228-234`）与死亡（`damage.ts:198`）都调 `dissolveAlliance`（`damage.ts:12`，双向清） |

### 6.4 天气

**结论：每回合从固定池里独立随机抽（可连续重复）；「下一位」在上一回合就掷好，所以预览即结果（VB-21）。**

| 项 | 实现 |
| --- | --- |
| 数据 | `WEATHER_DATA`（`weather.ts:15`，6 种文案）；`WEATHER_CYCLE`（:25）只是**随机池**（名字是历史遗留，见 §10.1） |
| 铺池 | `setupWeatherDeck`（:51）：`weatherDeck = 池的拷贝`，`useWeather` 为真时预掷 `nextWeather` |
| 抽取 | `drawWeather`（:59）：用掉 `nextWeather` → 写 `currentWeather` → 再掷新的 `nextWeather`；不消费池、不轮转 |
| 调用点 | `turn.ts:173-201`（每回合 `roundStart` 第 2 步） |
| 具体效果 | 烈日 +2 攻（`modifiers.ts:108`）；黑市 +2 防（`modifiers.ts:210`）；狂风赌命 +1 张（`commands/gamble.ts:21`）；暴雨**所有单位**（英雄/塔/无人机）各弃 1 张防御牌（`turn.ts:182-200`）；军备**禁止技能**（`helpers.ts:78 baseCanUse`）；晴朗无效果 |
| 开关 | `state.useWeather`；`match.startNextLifeImpl` 先存 4 个天气字段再 `initGame(weather:false)`，之后还原（`match.ts:472-492`）——这是 KB「世界杯击杀后天气消失」的修法 |

### 6.5 围攻 / 劣势补偿

| 项 | 实现 |
| --- | --- |
| 围攻 | `attack.ts:316 countBesiege`：`rules.besiege` 为真、目标 `kind` 是 hero/tower 时 `relations.attackedThisRound++`，`>=2` 返回 true → `POST_TRAP_MODIFIERS` 减半 |
| 清零 | **必须每回合清**：联赛 `modes/league.ts:150-152`、团战 `modes/brawl.ts:379-384`（英雄 + 塔）；漏掉会导致整场被判围攻（KB-1 关联坑） |
| 劣势补偿（联赛） | `modes/league.ts:154-173`：算人数差 → 按 `diff × 存活人数` 抽牌并逐人分配（KB-22，不再复制同一张牌） |
| 劣势补偿（团战） | `brawl.ts:191-218 applyDisadvantageBonus`：每回合开始清零 → 按存活英雄人数差给劣势方 `effects.brawlBonus = diff*2`；攻击/防御管道各有一条 `brawl.disadvantage`（priority 5）读取。**不再发防御牌**，塔/无人机不吃（无人机 `kind:"drone"` 被排除） |
| 重复实现 | `league.ts:587 computeDefenseReinforcement` 与 `modes/league.ts:54` 是**两份同逻辑**，改一处要同步另一处 |

### 6.6 团战单位（塔 / 复活 / 无人机 / 行动顺序 / 60 回合）

| 项 | 实现 |
| --- | --- |
| 塔 | `core/units.ts:11 TOWER_HP=10`、`TOWER_COUNT=5`；`createTowers`（:62）建 2×5，uid 从 100 起、`towerIndex` 1–5；建在**控制器**里（`useBrawlController.ts:209`），内核 `initGame` 只清空数组 |
| 拆塔顺序 | `currentAttackableTower`（`units.ts:130`）只返回序号最小的存活塔；`attackTargets`（:162）把它并入可攻击列表 |
| 塔行动 | `modes/brawl.ts:221 towersAttack`：在 `onRoundEnd`（:392）里、非和平期才打；己方塔数 ≥3 → 2 点、<3 → 3 点，打敌方全体英雄 + 无人机；每下都走 `applyDamage`（吃防御/护盾，但**不经过** `countBesiege`，所以既不计围攻次数也不吃围攻减半） |
| 复活 | `onPlayerDeath`（:410）给英雄写 `respawnRound = round + 5`；`onNewRound`（:372-376）到点调 `reviveHero`（:111）：满血、次数回满、`char`/`effects`/`relations`/防御/陷阱全重置、发 3 张带 `defenseValue` 的防御牌、`revivedThisRound=true` |
| 行动顺序 | `orderBrawlHeroes`（:169）：`复活者优先 → HP 升序 → rng 随机`；开局第 1 回合没有 `onNewRound`，由 `initBrawlOrder`（:471）在控制器里补排一次（`useBrawlController.ts:240`） |
| 无人机 | 见 §5「13 砂狼白子」；塔/无人机都在 `state.towers` / `state.summons`，**不进经典 PIXI 牌桌** |
| 60 回合 | `onRoundEnd` 里 `roundNo >= info.maxRounds` → `finishByTiebreak`（:331）：拆塔数 → 存活英雄数 → 总血量（含塔）→ 平局 |
| 结束判定 | `checkGameOver`（:315）：一方塔清零即负；双方清零平局；`info.guard` 防重入 |

### 6.7 世界杯（进球 / 每命重置 / 换人 / 加时 / 点球）

| 项 | 实现 |
| --- | --- |
| 进球 | `modes/match.ts:214 checkGameOver`：存活 ≤1 时按 **uid** 判进球归属（:232，KB-7），`elimGuard` 防重入 |
| 每命重置 | `startNextLifeImpl`（`match.ts:461`）：`matchRound++` → 存天气 → `initGame(keepLog:true, forcePeace:true)` → 还原天气 → 按 uid 恢复名字 → 重挂圣遗物 → `turn.resync=true` |
| 换人（AI 模式） | `executeSubstitution`（:256）/ `skipSubstitution`（:329） |
| 换人（手动双步） | `executeOpponentSubstitution`（:288）；控制器 `handlePlayerSubstitution`（`useWorldCupController.ts:524`）→ `handleOpponentSubstitution`（:532）；UI 判定分支在 `WorldCupShell.vue:571-593` |
| **T-7 双方独立计数** | `match.substitutionsLeft` 与 `match.opponentSubstitutionsLeft` 各自 `--`（:262/:296）、各自 `>0` 才能换（:248/:284）；初始各 3（`MATCH_CONFIG.maxSubstitutions`，`modes/constants.ts:22`）；进加时各 +1（`startExtraTime` :436-437），点球不再加 |
| 加时 | `checkMatchEnd`（:370）：第 90 回合平分且非小组赛 → `startExtraTime`（:431）把 `maxRounds` 改 120 |
| 点球 | 第 120 回合仍平分 → `startPenaltyShootout`（:441）建 1 副牌堆；`executePenaltyRound`（:524）双方各抽 2 张比 `RANK_VALUES` 之和，先 5 分胜；**不依赖 `matchOver`**（KB-12） |
| 存档 | `serialize()`（:329）返回 `{match}`，随 `save` 的 mode 段入库；`restoreMatchMode`（:348）重建 + `Object.assign` |

### 6.8 联赛（赛程 / 积分 / 卡牌加成 / 附加赛 / 回合上限）

| 项 | 实现 |
| --- | --- |
| 数据 | `leagueConstants.ts`：10 队 + tier（:19）、18 轮固定赛程（:92）、`RANK_POINTS`（:68）、`LEAGUE_MATCH_CONFIG.maxRounds=30`（:62） |
| 赛程/积分 | `league.ts`：`getPlayerMatchForRound`（:205）、`recordMatchResult`（:321）、`calculateStandings`（:383）、`isLeagueFinished`（:449，兼容 `_currentRound`/`currentRound`）、`countPlayedRounds`（:455） |
| 卡牌加成 | `league.ts:126 getCardBonus`：tier 差 2 → 攻+2 防+2，差 1 → 攻+1，主场攻+1；`getTeamCardBonuses`（:164）出 `{0:…,1:…}` 表，由控制器塞进 `mode.cardBonus`，管道在 `modifiers.ts:71 teamCardBonus` 读取 |
| 单场胜负 | `calculateMatchScore`（`league.ts:502`）：按死亡顺序给 6–1 名次分，两队累加；双方均有人存活 → `winner=null`（平局） |
| 团灭/回合上限 | 控制器 `handleTeamWipe`（`useLeagueController.ts:326`）/ `handleRoundLimit`（:349）→ 都是先算积分再 `finishMatch`（:372） |
| 附加赛 | `checkTiebreakerNeeded`（`league.ts:469`）列出同分队；控制器 `startTiebreaker`（:488）→ `startTiebreakerMatch`（:496）；无同分直接结束（VB-8） |
| 回合上限 | `modes/league.ts:140-145`：`roundNo > maxRounds` → `hooks.onRoundLimit()` + `turn.suspend` + 返回 `"halt"` |

### 6.9 单机（纯净模式 / 剧情模式）

**结论：单机 = 一套战斗与跑图内核 + 两个子模式；纯净模式已实现，剧情模式未实现。** 状态在 `solo/logic/`（零依赖），UI 在 `src/solo/`。

| 项 | 实现 |
| --- | --- |
| 子模式 | `SoloState.subMode: "pure" \| "story"`；入口阶段由 `useSoloController.entryStage`（entry / charSelect / run）控制 |
| 文件地图 | `soloConst.ts`（常量/`calcMaxHp`/`EXP_CURVE`/`SHOP_PRICE`）、`soloCards.ts`（37 张 + `describeSoloCard`/`soloCardCostLabel`）、`soloEnemies.ts`（12 敌人 + `BATTLE_REWARD` + `CHAPTER_SCALE`）、`soloChapters.ts`（3 章 9/9/8）、`soloCharacters/`（插件 + 注册表）、`soloCombat.ts`（战斗 + 钩子）、`soloEvents.ts`（12 事件 + 检定 + 事件池）、`soloCharMeta.ts`（本命流派 / 机制文案 / 状态条）、`solo.ts`（状态机 / 成长 / 构筑 / 存档）。`soloConstants.ts` 是 re-export barrel，旧 import 仍可用 |
| 建局 | `createSoloState(charId = DEFAULT_CHAR_ID)`：从插件取 `startDeck` / `maxHpMod` / `schema`，`chapter=1`，节点表 `cloneChapterNodes(1)` |
| 章节 | `SOLO_CHAPTERS`（9/9/8 节点）；`advanceNode` 章末 → 章 +1、**回满 HP**、换节点表；第 3 章末 → `victory`（同时 `gameOver`） |
| 缩放 | `getChapterScale(chapter)`：`hpMul` 在 `startCombat` 乘敌方 HP；`dmgBonus` 在 `enemyResolve` 每段叠伤害 |
| 战斗循环 | `startCombat` → `startPlayerTurn`（抽 3 扑克）→ `pickPoker`（选 2 当行动力 + 1 张当抽牌数；先加 `nextTurnApBonus` 再走 `onPokerPicked`）→ `drawSkill` → `playCard` → `endTurn` → `startEnemyTurn`/`enemyAnnounce`/`enemyResolve` → `finishEnemyTurn`（感电结算 → 回合推进 → 平局判定） |
| 回合级状态 | 在 **`startPlayerTurn` 清零**（不是 endTurn）：`playerThorns` / `nextAttackMul` / `atkBonus` / `shockOnHit` / `costGrowth` / `enemyNextActionDrain` / `enemyNextShieldPen`。原因：本回合的荆棘/雷铠要覆盖中间的敌方回合 |
| 角色钩子 | `onCombatStart` / `onTurnStart` / `onPokerPicked` / `modifyCardEffect` / `onCardPlayed(ctx, card, count, paidCost)` / `onShieldBroken` / `onPlayerLethal` / `onCombatEnd` / `modifyShieldGain` / `onShockTick` / `onTurnEnd`；角色状态一律写 `combat.charState` |
| 角色实现 | `soloCharacters/`：`maweika`（spirit）、`weisina`（combo，`dmgMul` 瞬时字段）、`zhongli`（defCarry 半点累计）、`raiden`（paralysis → 下回合注入 drain）、`nahida`（lastParity → `nextTurnApBonus += 6`） |
| 卡牌结算 | `playCard`：动态费用（死守 `spendAllAp`）→ 付费/去处（回旋刃 `returnToHand` + `costGrowth`）→ 铸盾 → 主效果 → 通用效果 → 钩子。攻击伤害 `floor((base + 属性 + atkBonus) × dmgMul)`，再乘 `nextAttackMul` |
| 卡池投放 | `rollCardCandidatesFor(state, rarity)` / `shopCatalog` / 事件发卡池统一排除「`exclusive` 且非本角色」的卡；传说只从精英/首领/黑市拍卖出 |
| 敌人 | 12 个具名敌人；`SoloEnemyKind` 决定奖励档；BUFF 是判别联合 `SoloEnemyBuff`（spirit / thorns / shieldUp / enrage） |
| 敌方 AI | `enemyAnnounce` **只出 `base !== undefined` 的非功能卡**（纯效果卡对 AI 无意义且会 NaN）；`enemyResolve` 仍用 `base ?? 0` 兜底 |
| 事件 | `SOLO_EVENTS` 12 个（`chapter` 字段 + `EVENT_POOL`）；`rollEventForChapter` 按章抽且写 `usedEvents` 不重复；节点只写 `{type:"event"}`，有 `eventId` 时优先（旧档兼容） |
| 检定展示 | `checkHint`（必定成功 / 需 N 点以上 / 几乎不可能）、`checkSuccessRate = k/13 + (need−1)/52 × k/13`（52 张牌，♥ 概率 1/4）；**UI 不显示 DC** |
| 存档 | `serializeSolo` 输出 `{v:2, ...state}`；`deserializeSolo` 兼容 v1：`fightingSpirit → charState.spirit`、补新战斗字段、占位敌人 key（normal/elite/boss）映射到具名敌人、字符串 BUFF → 判别联合、`usedEvents` 缺失补 `[]` |

**已知坑**

- 感电在**敌方回合末**结算；`startPlayerTurn` 会清 `enemyNextActionDrain`，所以麻痹必须走「先存 `paralysis`，玩家回合开始再注入」两步，直接写 drain 会被清掉。
- 敌方牌组只能放有 `base` 的卡；治愈会治到玩家身上，绝不能进敌方牌组。
- 事件结算不得直接写 `SOLO_EVENTS` 单例（`dead`/`gainedCard` 会跨局泄漏），结果写在 `outcome` 上。
- 治愈（`heal: true` 且无 `hits`）只回血不造成伤害；`actionDrain` 同回合累加不覆盖。


### 6.10 骰子战争（赛制 / 对阵 / 概率 / 解说）

| 项 | 实现 |
| --- | --- |
| 赛制 | `diceWar.ts:41 FORMATS`：`classic`（16→8 一局定胜负、决赛 BO7）/ `ladder` 登神长阶（r16 1 / qf 3 / sf 6 / final 10 胜）；`getWinTarget`（:61）、`describeSeries`（:70） |
| 单局 | `TOTAL_ROUNDS=30`、`SEGMENT_LEN=10`（:18-19）；`rollDice`（:467）逐次交替掷（rollA → rollB），30 轮平 → 加赛直到分出胜负；每 10 轮进 `segment` 停一次 |
| 连掷 | `rollDiceN`（:524）：掷满 n 次或撞到 `segment`/`over` 立即停，**不越过解说点**；`continueAfterSegment`（:542）恢复 |
| 对阵推进 | `startTournament`（:302）、`finishMatch`（:350）、`advancePhase`（:397）、`startNextMatch`（:430） |
| 概率 | `diceProbabilities.ts:59 DICE_WEIGHTS`（源自 `骰子概率.csv`，缺文件回退经典双骰 `1,2,3,4,5,6,5,4,3,2,1`）、`cumulativeBounds`（:68）、`rollWeightedDice`（:84） |
| 解说 | `diceWarCommentator.ts:141 buildCommentaryRequest` **只构造请求**（system + JSON user），真正发请求在 Vue 层、需密钥、无本地兜底（T-3） |
| 存档 | 键 `dead13_dicewar_save`（`App.vue:621`）；解说设置键 `dead13_ai_settings`（`DiceWarShell.vue:574`） |

### 6.11 存档 / 读档

| 项 | 实现 |
| --- | --- |
| schema | `SAVE_VERSION = 4`（`persistence/schema.ts:16`）；`STATE_FIELDS`（:19-45）是局面字段**唯一真相** |
| 序列化 | `serializeGameState`（`save.ts:63`）：`{version, savedAt, mode:{id, ...serialize()}, state: pickState(state), ...extra}` |
| 牌张守恒 | `deck.ensure(n)` 合并牌库+墓地洗回（KB-18）；`ctx.deck.putBack` 供 cancel/赌命回牌（KB-19/20）；召唤物死亡防牌入墓（KB-21）；联赛补给按人头抽（KB-22）。守恒测试 `flow/deck-conservation.test.ts` |
| Infinity | `encodeValue`/`decodeValue`（`schema.ts:104-124`）：`Infinity/-Infinity/NaN` 编码成字符串（6/7 号角色 `maxUses: Infinity`），读回还原 |
| 深拷贝 | `clonePlain`（`schema.ts:90`）——不能用 `structuredClone`，Vue reactive Proxy 会抛 |
| Player 补默认 | `normalizePlayer`（`schema.ts:173`）：分区分层 merge，`char` 走**白名单** `normalizeCharState`（:151，6 个槽） |
| 读档 | `deserializeGameState`（`save.ts:86`）：版本不符直接 `false`（不迁移）；`players` 逐条 normalize；`STATE_FIELDS` 覆盖；补 `towers/summons/unitSeq`；清 `drawFeed`；`soundQueue` 重置；**丢弃 savepoint**（:152-154）；最后 `state.mode = modeFactory(data.mode)`（:157） |
| modeFactory | 必填：mode 含函数不能进 JSON；经典 `() => createClassicMode()`（`App.vue:786`）、联赛/世界杯/团战各自在建 mode 时传入（`useLeagueController.ts:676`、`WorldCupShell`→`restoreWorldCup`→`load(...,{modeFactory})` `useWorldCupController.ts:449`、`useBrawlController.ts:304`） |
| 四模式共用槽 | `dead13_save` 单槽，按 payload 分流：`gameMode:'normal'`（`App.vue:784`）/`'worldcup'`（:792）/`'football'+footballSubMode:'league'`（:818）/`'brawl'`（:837）；单机、骰子各自独立键 |
| 菜月昴快照 | `persistence/snapshot.ts`：`snapshotState`（:40）/`restoreState`（:61），与存档共用 `clonePlain` |

### 6.12 AI

| 项 | 实现 |
| --- | --- |
| 入口 | `ai/index.ts:137 decideTopAction` / `:150 decideTarget` / `:164 decideGamblePick` / `:177 decideNahidaOrder` / `:190 decideLiniyaChoice` / `:204 decideCaiyueangChoice`；按 `player.aiDifficulty` 分派 `easy|skilled|hell`（缺省 `easy`，:46） |
| 输入 | **只读 view 的最小字段集** `AiViewState`/`AiViewPlayer`（`types.ts:670-719`），不是内核 `Player`；`canUseSkill` 由内核 `canUseSkillNow` 派生（`view.ts:301`） |
| 门槛 | `canAttackAi`（`ai/index.ts:101`）：**只按 `phase !== PEACE`**，与 `attack.ts` 的门槛同一口径（T-1 后所有模式都走阶段判定） |
| 调度 | `GameShell.vue:344 scheduleAI`（经典）、`:354 aiAct`；世界杯/联赛/团战的 AI 由各自控制器/Shell 调度（`GameShell.vue:345` 直接 return） |
| 团战 | 只有简单随机一档（用户要求暂时取消熟练/地狱；对应记录见 `KNOWN_BUGS`） |

### 6.13 view / 渲染字段

**结论：`buildView` 是唯一投影点；加一个「玩家身上要给 UI 看的状态」= 内核字段 → `view.ts renderPlayer` → 消费方三处同步。**

| 内核字段 | view 字段 | 消费方 |
| --- | --- | --- |
| `resources.skillUses/loadUses/holyWordUses/breakCount` | 同名扁平字段（`view.ts:243-246`） | `ActionBar` 按钮态、`PlayerTableSprite` |
| `hex.char.fightingSpirit/moonPhase/chorus/attackStreak` | 同名（`view.ts:247-251`） | `_updateStatus()` 徽标、AI |
| `char.targetUid` | `droneTargetIndex`（`view.ts:252`） | 无人机索敌显示 |
| `effects.frozenBy/stealTarget/dotTarget/savepoint/ignoreTrapThisTurn` | `statusEffects.*`（`view.ts:255-275`，uid 折成 index） | `PlayerTableSprite._updateStatus()`、`ActionBar` |
| `relations.*` | `relations.*`（:278-286，`allyUid → allyIndex`） | 同上 |
| `artifact.*` | `artifactId/Active/RoundsLeft`（:289-291） | 圣遗物面板 |
| `ai.enabled/difficulty` | `isAI/aiDifficulty`（:294-295） | AI 调度 |
| 派生 | `canUseSkill` / `canUseHolyWord`（:301-302） | 按钮置灰、AI |
| 塔/召唤物 | `towers`/`summons`/`units` 三段（:321-323, :358-361） | `BrawlShell` |

改 view 字段要同步：`pixi/entities/PlayerTableSprite.ts`、`bridge/usePixiSync.ts`（watcher 里手抄了字段名，:56-71）、`bridge/useAnimationFlow.ts`、`components/ActionBar.vue`、`game/ai/*`。

---

## 7. 模式 adapter 与控制器

**结论：模式差异**只**写在 adapter 的 `rules` 里；控制器只做「建房 / 接线 / 存档 / 把 mode 回调翻成 UI 阶段」。**

### 7.1 adapter 的 `rules` 字段

| 模式 | 文件 | `rules` 关键字段 |
| --- | --- | --- |
| 经典 | `modes/classic.ts:9` | `peaceRounds:4`、`attackGate:"phase"`、`alliance:true`、`allyMinPlayers:4`（:12-19） |
| 世界杯单场 | `modes/match.ts:185`（`modes/worldcup.ts:30` 只改 `id`） | `peaceRounds:4`、`attackGate:"phase"`、`attackMinRound:0`、`alliance:false`、`allyMinPlayers:99`、`besiege:false`、`forcePeace:true` |
| 联赛单场 | `modes/league.ts:23 LEAGUE_MATCH_RULES` | 同上 + `besiege:true`、`blockAllyAttack:false`；另带 `info{rules…}`、`cardBonus` |
| 团战 | `modes/brawl.ts:52 BRAWL_RULES` | 经典四项 + `teamSkills/supportDefense/supportGamble:true`、`maxRounds:60`、`respawnRounds:5` |

生命周期回调：`onNewRound(ctx, round)`（可返回 `"halt"` 中断）、`onRoundEnd`、`onPlayerDeath`、`checkGameOver`、`onAfterCheck`、`filterPending`（团战重写可选目标）、`serialize`。内核调用点：`turn.ts:99`（onRoundEnd）、`turn.ts:222`（onNewRound）、`damage.ts:212-213`（death + gameOver）、`context.ts:156`（filterPending）。

### 7.2 控制器职责

| 控制器 | 负责 | 不负责 |
| --- | --- | --- |
| `useGameController`（:12） | 选角/人数/AI 槽位/圣遗物槽位；`startGame()`（:82）建 session，按 `uid-1 = 槽位` 回写 AI 与圣遗物（:98-107） | 对局内一切（`GameShell` 直连 `dispatch`） |
| `useLeagueController`（:153） | 18 轮推进、选秀、卡牌加成表、死亡顺序、团灭/回合上限结算、附加赛、`saveLeague`/`restoreLeague`、`buildLeagueMode`（:718） | 单场规则（在 `modes/league.ts`） |
| `useWorldCupController`（:114） | 小组赛/淘汰赛路由、每命重启、换人（双步）、点球、圣遗物刷新（:491）、`routeAfterCheck`（:234） | 进球/加时/点球数值（在 `modes/match.ts`） |
| `useBrawlController`（:101） | Ban/Pick 10 步、开局建塔（:209）、AI 标记、`saveBrawl`/`restoreBrawl`、结果页 | 塔行动/复活/60 回合（在 `modes/brawl.ts`） |
| 骰子战争 | 无控制器 | `DiceWarShell.vue` 直接调 `diceWar.ts` |

### 7.3 `createSession` 接线

`createSession`（`api.ts:68`）→ `initGame`（`flow/setup.ts:83`：建玩家、按 speed 排序、铺天气、定 peace 相位）→ `createContext`（`flow/context.ts:46`）→ `attachTurnEngine`（`flow/turn.ts:38`）→ `attachCtx`（`view.ts:313`，用 WeakMap 绑定，不污染 state）→ `createGameLogger`（`api.ts:89`）→ 返回 `{state, ctx, mode, view}`。

控制器拿到 `mode.match` 作为响应式对象（世界杯 `wrap: reactive`，`useWorldCupController.ts:228`），因此比分/回合能驱动 UI；经典不需要。

---

## 8. 改动影响矩阵

**结论：改共享字段/优先级/pending 一律按 L 处理；下表给「必须同步的位置 + 必跑测试」。**

| 改什么 | 必须同步 | 必跑测试 / 必看文件 |
| --- | --- | --- |
| 新增 `player.char.*` 字段 | ① 角色 `stateSchema`（默认值）② `persistence/schema.ts:151 normalizeCharState` 白名单 ③ `view.ts renderPlayer` ④ `types.ts:137 CharState` ⑤ 若 UI 要显示：`PlayerTableSprite._updateStatus()` + `usePixiSync` watcher | `persistence/save.test.ts`（往返）、`core/core.test.ts`（JSON 往返不丢字段） |
| 改伤害优先级 / 取整 | `rules/modifiers.ts PRIORITY`（顺序即规则）→ 直接影响 `attack.ts` 与 `playDefenseCard` | `rules/rules.test.ts`（顺序用例 4 条）、`testing/next-replay.test.ts` 30 条（必绿） |
| 改 pending 形状 / 新 purpose | `flow/pending.ts stepOf`、`types.ts Pending`、`GameShell.onSkillTarget`、`BrawlShell` 的 purpose 分支、`ai/index.ts mapContext`、`modes/brawl.ts filterPending` | `flow/pending.test.ts` 6 条、`flow/flow.test.ts`、`api.test.ts`；三个 Shell 手测 |
| 改 mode `rules` | `types.ts ModeRules`、对应控制器传参、`attack.ts` 门槛判断、`ai/index.ts canAttackAi` | `flow/attack-gate.test.ts` 3 条、`modes/league.test.ts`、`modes/brawl.test.ts` |
| 改存档 schema | `schema.ts STATE_FIELDS` / `normalizePlayer` / `SAVE_VERSION`（改动即旧档作废）、`save.ts deserialize` | `persistence/save.test.ts` 8 条 |
| 改 view 字段 | §6.13 那张表的 5 个消费方 | `api.test.ts` ›「view 的玩家字段是内核字段的映射」、`pixi/layout/TableLayout.test.ts` 无关但渲染需手测 |
| 改角色技能 | 角色模块 + `characters/index.ts` 注册（新角色才需要）+ `view.ts`（若加状态）+ T-5 式死分支清理 | 该角色测试文件；无测试的角色改完必须补用例 |
| 改换人计数 | `modes/match.ts`（计数、加时 +1、存档字段）、`WorldCupShell.vue:552-593`（UI 读 match）、`useWorldCupController.ts` 双步流程、`worldCup.ts:83` 的 `substitutionsLeft` 残位 | `modes/match.test.ts` 4 条、`persistence/save.test.ts` 2 条、`useWorldCupController.test.ts` 2 条 |
| 改塔/单位 | `core/units.ts` 常量与查询 + `modes/brawl.ts` 塔行动 + `view.ts towers/summons` + `BrawlShell` | `modes/brawl.test.ts` 9 条、`v35-flow.test.ts`（目标解析） |

---

## 9. 测试地图

**结论：全量基线 36 文件 / 465 用例（`npm run test`，见 `CLAUDE.md` §二）；「改哪块先跑哪组」见下表，完整规则↔测试对照见 [`docs/GDD.md`](GDD.md) §13.3。**

| 改哪块 | 先跑 | 条数 |
| --- | --- | --- |
| 伤害链 / 加成顺序 | `rules/rules.test.ts` + `testing/next-replay.test.ts` | 24 + 30 |
| pending / step / 取消 | `flow/pending.test.ts` + `flow/flow.test.ts` + `flow/context.test.ts` | 6 + 10 + 10 |
| 牌张守恒 | `flow/deck-conservation.test.ts` + `flow/flow.test.ts` + `flow/context.test.ts` | 1 + 10 + 10 |
| 和平期 / 攻击门槛 | `flow/attack-gate.test.ts` + `ai/ai.test.ts` + `modes/league.test.ts` + 回放 | 3 + 2 + 15 + 30 |
| 普攻/防御/赌命/结盟命令 | `flow/flow.test.ts`、`v35-flow.test.ts`、`api.test.ts` | 7 + 11 + 6 |
| 某个角色 | 该角色测试（下表）；没有就补 | 见 §4 表 |
| 团战 | `modes/brawl.test.ts` + `composables/useBrawlController.test.ts` | 15 + 5 |
| 联赛 | `modes/league.test.ts` + `leagueKernel.test.ts` + `league.test.ts` + `useLeagueController.test.ts` | 17+14+6+3 |
| 世界杯 | `modes/match.test.ts` + `worldCup.test.ts` + `useWorldCupController.test.ts` | 24+11+7 |
| 存档 | `persistence/save.test.ts` + `core/core.test.ts`（JSON 往返） | 8 + 13 |
| 单机 | `solo/logic/solo.test.ts` + `soloCards.test.ts` + `soloCards.describe.test.ts` + `soloEnemies.test.ts` + `soloChapters.test.ts` + `soloCharacters.test.ts` + `soloCharMeta.test.ts` + `soloEvents.test.ts` | 27+29+7+24+7+22+5+24 |
| 骰子 | `diceWar.test.ts` | 34 |
| 分层 / 目标解析护栏 | `guard/layers.test.ts`、`guard/target-resolution.test.ts` | 4 + 4 |
| 版本号 | `version.test.ts` | 1 |

> 全量基线 36 文件 / 465 用例（2026-11）。`next-replay.test.ts` 的 30 条由 fixture 动态生成；静态 `it` 数量与运行条数不同，验收以 `npm run test` 输出为准。

---

## 10. 已知坑与结构债

**结论：先看 [`docs/KNOWN_BUGS.md`](KNOWN_BUGS.md) 的「关键陷阱」表；本节只补「代码里注释与事实不符」的地方与量化债务。**

### 10.1 注释过时 / 名不符实

| 位置 | 文档/注释说 | 代码是 |
| --- | --- | --- |
| `rules/modifiers.ts:3-6` | 顶部注释描述的旧顺序含「陷阱判定 → 角斗士 ×1.5 → 围攻 → 联盟」 | 现在 `artifact.boost` 在 `ATTACK_MODIFIERS`（陷阱前），`POST_TRAP` 只剩围攻（:184-187 已注明）；顶部注释是历史说明，别当现行顺序 |
| `flow/turn.ts:215-216` | 「3) 早期钩子(月相)」 | 所有角色 `roundStartPriority` 未声明 → 默认 60 → 早期带（`<50`）为空，月相与 DoT 都在晚期带执行（§2.4） |
| `flow/commands/attack.ts:405` | 「联盟击杀奖励插在斗志与风堇被动**之间**」 | 实际 priority 15，两个角色钩子都是 60 → 击杀奖励**先于**两者（:407-425） |
| `rules/weather.ts:25` | 常量名 `WEATHER_CYCLE` | 实际是**随机池**（:3-5 注释已澄清），不再 shift/push、不轮转 |
| `modes/league.ts:115` | 默认 `maxRounds = 20` | 控制器一律传 `LEAGUE_MATCH_CONFIG.maxRounds = 30`（`leagueConstants.ts:62`、`useLeagueController.ts:273`），默认值只在漏传时生效 |
| `modes/brawl.ts:449-455` | 意图「调查不能打塔」 | `:446` 已对 `attack:investigate` 返回，`:453-455` 不可达 → 团战调查实际可选塔 |
| `characters/helpers.ts:3` | 注释指向「docs/classic-refactor-plan.md §4.4」 | 该文档的 §4 是「状态模型」，无 §4.4；约定实际写在 `characters/index.ts` 顶部与本文 §4 |
| `modes/match.ts:137` | `onAfterCheck` 注释「运行时该属性从未被赋值」 | 工厂 `:184` 已赋值（VB-20 修复），注释是修复前的状态 |

### 10.2 结构债（量化）

| 项 | 数量 / 位置 | 说明 |
| --- | --- | --- |
| `state.step` 直写 | **0 处**（2026-11 已收口；原 7 处改为 `clearPending`） | 只有 `pending.ts:80,88` 是合法入口 |
| `state.*` 直写（modes + characters） | **约 27 处**：`modes/` 18 + `characters/` 8（口径不同会差 1；`state.pending = null` 等形态容易漏计） | 禁止新增 |
| 死文件（已删） | `src/game/modes/leagueConstants.ts`（228 行，2026-11 删除） | 与 `src/game/leagueConstants.ts` 重复且全库无 import；保留这条记录防止有人重写 |
| 重复常量 | `modes/constants.ts`（102 行）vs `worldCupConstants.ts`（171 行） | `GROUP_NAMES/KNOCKOUT_ROUNDS/KNOCKOUT_NAMES/MATCH_CONFIG/POINTS/AI_TEAM_NAMES/TEAM_EMOJIS` 两边都有且值相同（只有类型标注不同）；`worldCupConstants` 另含 `KNOCKOUT_OPPONENT_POOLS`。`match.ts` 与控制器用前者，UI 用后者 |
| 重复逻辑 | `computeDefenseReinforcement`：`league.ts:587` 与 `modes/league.ts:54` | 两份同逻辑实现 |
| 死常量 | `alliance.ts:11 BETRAYAL_PENALTY_TURNS` | 无人引用；`commands/ally.ts:104` 硬编码 10 |
| 角色名字面量 | 约 60 处（GB-1） | AI 分支、规则特判、单机主角、骰子选手重名；禁止新增 |
| UI 本地 index→uid | `LeagueShell.vue` / `WorldCupShell.vue` / `BrawlShell.vue` 各 1 处（GB-2） | 护栏只钉住 `GameShell`（`guard/target-resolution.test.ts:15`） |

---

## 11. 最近裁决落点（2026-11）

**结论：T-1 ~ T-8 全部落地；下表给「改了哪些文件 / 关键函数 / 测试名」，细节口径见 GDD §11.4/§11.6。**

| 裁决 | 改了哪些文件 | 关键函数 / 位置 | 测试 |
| --- | --- | --- | --- |
| **T-1** 和平期按阶段判定（禁攻 1–4，第 5 回合开战） | `modes/classic.ts`、`modes/league.ts`、`flow/commands/attack.ts` | `classic.ts:16 attackGate:"phase"`；`league.ts:26`；判定在 `attack.ts:46-49`（`gate==="phase" ? state.phase!==PEACE : round>=minRound`）；`initGame` 的 `forcePeace/peaceStartRound`（`setup.ts:175-177`） | `flow/attack-gate.test.ts` 3 条（含「不再声明 attackMinRound」）+ `modes/league.test.ts` 2 条 + 回放 30 条（16 条按 `startRound=5` 重录） |
| **T-4** 团战复活不重置圣遗物次数与击破，只取消激活 | `modes/brawl.ts` | `reviveHero`（:111-166）：保留 `resources.holyWordUses/breakCount`（:119 注释）、`artifact.active=false`/`roundsLeft=0`（:139-140） | `modes/brawl.test.ts` ›「复活不重置圣遗物次数与击破，但取消激活（T-4）」 |
| **T-5** 删除雷电「吃斗志」死分支 | `characters/raiden.ts` | `onAnswer` 只算 `27 + 烈日 2`（:55-62），无 `characterId===6` 分支、无 `fightingSpirit` 读取 | `characters/raiden.test.ts` 3 条（27 / 29 / 不随斗志变化） |
| **T-6** 可见版本号 3.6.0 | `package.json`、`src/version.ts`、`App.vue` | `APP_VERSION`（`version.ts:6`）；主菜单页脚 `App.vue:88` | `src/version.test.ts` 1 条（两处必须一致） |
| **T-7** 世界杯换人：每队常规 3 次、进加时 +1、**双方独立计数**、小组赛开放 | `modes/match.ts`、`composables/useWorldCupController.ts`、`components/WorldCupShell.vue`、`persistence/schema.ts`（match 段随存档） | `MatchState.substitutionsLeft` / `opponentSubstitutionsLeft`（`match.ts:53-55`）；`canSubstitute`/`executeSubstitution`（:244/:256）与 `canOpponentSubstitute`/`executeOpponentSubstitution`（:280/:288）各自扣减；`startExtraTime`（:431-439）双加 1；不再按 `isGroupStage` 禁用 | `modes/match.test.ts` 4 条（初始 3 / 加时 4 / 双方独立 / 小组赛可换）+ `persistence/save.test.ts` 2 条 + `useWorldCupController.test.ts` 2 条 |
| **T-8** 团战劣势补偿改为攻防加成 | `types.ts`、`core/player.ts`、`rules/modifiers.ts`、`modes/brawl.ts`、`characters/shalangbaizi.ts` | `PlayerEffects.brawlBonus`（`types.ts:96`）；`PRIORITY.DISADVANTAGE=5` + 攻击/防御两条 `brawl.disadvantage`（`modifiers.ts:14-24,101-110,226-233`）；`applyDisadvantageBonus`（`brawl.ts:191-218`）每回合重算；无人机 `kind:"drone"` 被排除（`shalangbaizi.ts:93-99`） | `modes/brawl.test.ts` 6 条（3v2 / 3v1 / 清零 / 攻击 / 防御 / 无人机）+ `save.test.ts` 旧档 `brawlBonus=0` |
| **T-9** 世界杯小组同分不做加赛 | `game/worldCup.ts`、`useWorldCupController.ts` | `calculateGroupStandings` 排序：积分 → 玩家优先 → 净胜球 → 进球 → 种子序；`checkGroupAdvancement` 删除 `needTiebreaker` | `worldCup.test.ts` 3 条（玩家同分优先 / AI 同分排序 / 3 队同分） |

配套遗留：`worldCup.ts:83,151` 的 `wcState.substitutionsLeft` 仍在写入（`useWorldCupController.ts:368,568`）并被 `WorldCupShell.vue:471` 当兜底读——**真正计数已迁到 `mode.match`**，改换人规则不要只看 `wcState`。

---

## 12. 附录

### 12.1 命令表（`dispatch` 的 `type`）

| type | 参数 | 处理函数 |
| --- | --- | --- |
| `attack` | — | `commands/attack.ts:36` |
| `attackTarget` | `targetUid` | `attack.ts:104` |
| `defense` | — | `commands/defense.ts:13` |
| `defenseTarget` | `targetUid` | `defense.ts:112` |
| `gamble` | — | `commands/gamble.ts:11` |
| `gambleSubmit` | `trapIdx, baitIdx` | `gamble.ts:81` |
| `gambleTarget` | `targetUid` | `gamble.ts:145` |
| `skill` | — | `commands/skill.ts:8` |
| `skillAnswer` | `answer: unknown` | `skill.ts:47`（转给发起者的 `onAnswer`） |
| `ally` | — | `commands/ally.ts:13` |
| `allyTarget` | `targetUid` | `ally.ts:51` |
| `betray` | — | `ally.ts:69` |
| `holyWord` | — | `commands/misc.ts:10` |
| `cancel` | — | `misc.ts:20` |

### 12.2 pending purpose 全表

| purpose | type | 发起处 | 作答者 |
| --- | --- | --- | --- |
| `attack` | TARGET | `attack.ts:91`；温迪 `venti.ts:58`（`data.source=venti`） | 攻击者 |
| `attack:investigate` | TARGET | `attack.ts:61` | 攻击者（橘雪梨） |
| `investigate:guess` | TARGET | `attack.ts:353` | 攻击者（options 1–13） |
| `defense.support` | TARGET | `defense.ts:43` | 防御者（团战） |
| `gamble` | GAMBLE | `gamble.ts:72` | 赌命者 |
| `gamble:trap` | TARGET | `gamble.ts:129` | 赌命者（团战转交） |
| `ally` | TARGET | `ally.ts:41` | 结盟者 |
| `skill:raiden` / `skill:fenjin` / `skill:furina` / `skill:aimiliya.freeze` / `skill:woyanisha` / `skill:shalang.summon` | TARGET | 各角色模块 | 施法者 |
| `skill:zhongli` | TARGET | `zhongli.ts:48`（仅团战） | 施法者 |
| `skill:nahida` | SCRY | `nahida.ts:32` | 施法者（牌序数组） |
| `skill:liniya` | LINIYA | `liniya.ts:48` | 施法者（`{targetUid, subSkill}`） |
| `skill:caiyueang` | SAVE_OR_LOAD | `caiyueang.ts:61` | 施法者（`{choice}`） |

### 12.3 关键常量速查

| 常量 | 值 | 位置 |
| --- | --- | --- |
| `PRIORITY` | DISADVANTAGE 5 / LEAGUE 10 / WEATHER 20 / MOON 30 / SPIRIT 40 / LINIYA 50 / ALLIANCE 60 / BETRAYAL 70 / ARTIFACT 80 / BESIEGE 90 | `rules/modifiers.ts:14-24` |
| `COMBO_PRIORITY` | 85 | `characters/weisina.ts:11` |
| `ROUND_START_PRIORITY` | MOON 20 / CHAR 60（MOON 无人使用） | `characters/index.ts:37-40` |
| `EARLY_HOOKS` | 50 | `flow/turn.ts:19` |
| `ALLIANCE_TURNS` / `BETRAYAL_PENALTY_TURNS` / `ALLIANCE_MIN_PLAYERS` | 5 / 10（未用）/ 4 | `rules/alliance.ts:9-11` |
| 圣言自明门槛 | 击破 ≥8、次数 ≥1 次、激活 2 回合 | `rules/artifacts.ts:69-72,89-92` |
| `TOWER_HP` / `TOWER_COUNT` | 10 / 5 | `core/units.ts:11-12` |
| `BRAWL_RULES` | maxRounds 60、respawnRounds 5、peaceRounds 4 | `modes/brawl.ts:52-67` |
| `MATCH_CONFIG` | 90 / 30 加时 / 120 总 / 换人 3 / 点球先 5 / 每方 2 张 | `modes/constants.ts:18-25` |
| `LEAGUE_MATCH_CONFIG` | maxRounds 30、deckCount 3、3 人/队 | `leagueConstants.ts:61-65` |
| `RANK_POINTS` | 1→6 … 6→1 | `leagueConstants.ts:68-75` |
| `TOTAL_ROUNDS`（联赛） | 18 | `leagueConstants.ts:85` |
| `TOTAL_ROUNDS`（骰子） | 30 轮、每 10 轮一段 | `diceWar.ts:18-19` |
| `SAVE_VERSION` | 4 | `persistence/schema.ts:16` |

### 12.4 存档键与入口速查

| 模式 | 存档键 | 读档分流点 |
| --- | --- | --- |
| 经典 | `dead13_save`（payload `gameMode:'normal'`） | `App.vue:784` |
| 世界杯 | `dead13_save`（`'worldcup'` + `wcSetup`） | `App.vue:792` |
| 联赛 | `dead13_save`（`'football'` + `footballSubMode:'league'`） | `App.vue:818` |
| 团战 | `dead13_save`（`'brawl'`） | `App.vue:837` |
| 单机 | `dead13_solo_save` | `useSoloController.ts:366` |
| 骰子 | `dead13_dicewar_save` | 键定义 `App.vue:621`；读档入口 `continueDiceWar`（`App.vue:750`） |
| 骰子解说设置 | `dead13_ai_settings` | `DiceWarShell.vue:574` |

### 12.5 文件规模速查（行数，2026-11）

| 层 | 最大文件 |
| --- | --- |
| 内核 | `types.ts` 719、`gameLogger.ts` 488、`modes/match.ts` 600、`league.ts` 597、`diceWar.ts` 595、`modes/brawl.ts` 473、`flow/commands/attack.ts` 432、`view.ts` 415 |
| 角色 | `shalangbaizi.ts` 229、`liniya.ts` 116、`caiyueang.ts` 114、`fenjin.ts` 101、`woyanisha.ts` 101 |
| 控制器 | `useLeagueController.ts` 864、`useWorldCupController.ts` 696、`useBrawlController.ts` 365、`useGameController.ts` 140 |
| UI | `WorldCupShell.vue` 1108、`App.vue` 957、`GameSetup.vue` 921、`ActionBar.vue` 900、`BrawlShell.vue` 898、`DiceWarShell.vue` 854 |
| 单机 | `SoloShell.vue` 762、`soloCombat.ts` 618、`useSoloController.ts` 439 |

---

## 本次核对说明

**读了哪些文件**

1. **代码（主体，按权威性第 1 位）**：`src/game/rules/{modifiers,damage,trap,alliance,artifacts,weather}.ts`；`src/game/flow/{pending,turn,setup,context}.ts` + `flow/commands/{index,attack,defense,gamble,skill,ally,misc,query,pending-data}.ts`；`src/game/characters/index.ts` + `helpers.ts` + 全部 15 个角色模块；`src/game/core/{player,units,constants}.ts`；`src/game/modes/{classic,match,worldcup,league,brawl,constants}.ts`；`src/game/{league,leagueConstants,worldCup,worldCupConstants,diceWar,diceWarCommentator,diceProbabilities,view,types,api}.ts`；`src/game/persistence/{schema,save,snapshot}.ts`；`src/game/ai/index.ts`；`src/game/guard/layers.test.ts`；`src/game/testing/next-replay.test.ts` + `fixtures/classic-v1.json.gz`（解包核对 30 例与 `startRound` 分布）；`src/solo/logic/{solo,soloCombat,soloConstants}.ts`；`src/solo/useSoloController.ts`；`src/composables/{useGameController,useLeagueController,useWorldCupController,useBrawlController}.ts`；`src/components/{GameShell,WorldCupShell,WorldCupSubstitution,BrawlShell}.vue`（关键段）；`src/App.vue`（模式分流与存档键）；`src/bridge/usePixiSync.ts`；`src/version.ts`；`package.json`。
2. 测试标题：27 个 `*.test.ts` 的 `describe/it` 全量枚举（用于 §4 与 §9 的条数）。
3. `docs/KNOWN_BUGS.md`（全文）、`docs/classic-refactor-plan.md`（全文）。
4. `docs/GDD.md`：§1 标题树、§3、§7.1、§11、§13.3 与文末核对说明。

**哪些结论来自代码（可直接信）**：所有行号、常量表（§12.3）、伤害 11 步与 priority、陷阱三态、联盟公式、天气随机抽取方式、圣遗物与圣言门槛、15 角色 HP/speed/次数/`char` 字段/优先级、pending purpose 全表、六模式 `rules` 字段、存档字段与 Infinity 编码、`state.step` 已收口（0 处直写）、约 20 处 `state.*` 直写、死文件与重复常量、T-1~T-9 的落点文件与测试名。

**哪些结论来自文档（需注意时效）**：§1 的工作流与更新规则（CLAUDE.md 约定）、§11 的裁决背景（GDD §11.4）、§10 的 GB-1/GB-2 数字（KNOWN_BUGS 记录，未逐条重数）。

**⚠ 待核清单（诚实说明，未编）**

1. `next-replay` 的 T-1 重录条数：测试注释与 GDD 写「16 条按 `startRound=5` 重录」，我实测 fixture 里 `config.startRound` 分布是 **5→19 条、缺省（=1）→9 条、4→1 条、10→1 条**。差异可能是「原本就是 startRound=5 的 3 条」不计入重录；**没有改注释**，只记录。
2. `state.*` 直写「约 27 处」：我按 `state.<x> =` 统计 modes+characters 得到 **26 处**（明细见 §10.2）。口径若含 `commands/` 里的 `state.pending = null` 则更多，**未确认原口径**。
3. `characters/helpers.ts:3` 注释指向「`docs/classic-refactor-plan.md` §4.4」——该文档没有 §4.4，**无法确认原意指向哪份文档**（可能已删除的旧版）。
4. 团战 `filterPending` 里 `attack:investigate` 排除塔的分支不可达（§5「14 橘雪梨」的坑）——按代码推断，**未写复现测试验证**「调查在团战确实能选塔」。
5. `modes/brawl.ts:145-147` 用 `Object.assign(p, { revivedThisRound: true })` 写布尔值，而 `types.ts:183` 声明成 `revivedThisRound?: boolean`、注释说「中心契约笔误」——我读到的 `types.ts` 是 boolean，与注释描述的「声明成 number」**不一致**，可能注释描述的是修好前的状态。
6. 骰子 `TB-2`（4 处 `rollDiceN` 传 rng 工厂）仍在 `KNOWN_BUGS` 里标"未修"，本次未逐行核对这 4 处是否已替换。
7. 测试基线：**29 文件 / 329 用例**（2026-11 实测）；草稿阶段的 303/302 口径已作废。
8. `src/game/gameLogger.ts` 只做了引用核对（`createGameLogger` 被 `api.ts:89`、`view.ts` 与单机使用），**未逐行阅读其 488 行实现**；§6.13 里关于 `devLog` 的断言只覆盖「注入点与空壳回退」。

**未做**：未运行 `npm run test` / `typecheck` / `build`（任务要求不跑构建）；未修改任何其他文件（`git status` 只显示新增 `docs/IMPL.md`）；未执行任何会改仓库状态的 git 操作。
