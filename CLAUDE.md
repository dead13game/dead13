# CLAUDE.md

亡命十三街 — 基于扑克牌的多人对战游戏。Vue 3 驱动 UI，PixiJS v8 渲染牌桌，GSAP 负责动画，Tauri 打包桌面端。
本项目使用中文与用户交流。

**当前形态：Vue 3 + PixiJS + Tauri 版（Godot 4.7 迁移已终止，`godot/` 已移除，git 历史可找回）。**

**线上地址：** `https://dead13game.github.io/dead13`（GitHub Pages，push `main` 触发 `deploy.yml`）

> **这份文件给谁看：** PM（lead）与实现 agent。
> 设计/实现文档（GDD、IMPL）只给用户与 PM 看；实现 agent 不读设计文档，只读任务单。
> 文档与代码冲突时**以代码为准**，并顺手修文档。

---

## 一、工作流（最重要）

### 1.1 角色分工

| 角色 | 由谁担任 | 职责 | 不做 |
| --- | --- | --- | --- |
| 用户 | 人 | 产品决策、方案审批、手动 push | — |
| PM / lead | 当前主 session | 澄清需求、**与用户共同定技术方案**、维护设计文档、拆任务单、分派 agent、合并 diff、验收、本地 commit | 不把整库读进上下文；不跳过测试 |
| 调研 agent | subagent（只读） | 定位文件、核对事实、出报告 | 不改文件 |
| 实现 agent | subagent | 按任务单改码 + 自测 | 不越界改文件、不 commit |
| 审查 agent | subagent（只读） | 对照规范与代码挑错 | 不直接改，只回报 |

**DSH 环境事实：** 所有 agent 共享同一工作区，没有 git worktree、没有沙箱隔离。并行只靠「文件域不重叠 + PM 最终审 diff」保证安全。

### 1.2 任务分级

| 级别 | 判定（满足任一） | 技术方案 | 文档 |
| --- | --- | --- | --- |
| S | 单文件/纯展示，不改行为契约 | PM 直接做 | 无 |
| M（轻） | 复用现有系统、跨 2+ 文件，但不碰接口/字段/共享规则 | PM 写 3 行技术简报，用户点头 | 无 |
| M（重） | M，且碰新 `player.char` 字段 / 新 pending / 新命令 / 共享规则 / 存档 / 回放基线 | **按 L 走完整技术方案** | 更新 IMPL |
| L | 新角色/新系统/新模式，或改共享公式、schema、回放基线 | **用户 + PM 完整技术方案 + 审批** | 更新 GDD + IMPL |

判定口径是**风险**，不是代码行数。不确定算哪级时，往上一级走。
L 与 M（重）的区别：L 会改「设计事实」（GDD 要动），M（重）只改「实现契约」（IMPL 要动）。

### 1.3 标准流程（8 步）

1. **澄清**：信息不足先追问（见 §五），不猜。
2. **产品方案**：M/L 必出，**先审批再动手**；写「改什么 / 不改什么 / 怎么验」。
3. **技术方案（用户 + PM）**：M（重）/ L 必做，按 §1.8 模板；确定数据模型、接入点、结算位置、交互链路、测试与兼容性。**agent 不参与这一步。**
4. **设计同步**：L 更新 `docs/GDD.md`；实现契约变化写进 `docs/IMPL.md`；bug 修复写进 KNOWN_BUGS。IMPL 建成前，实现约定暂记 `docs/archive/INDEX.md` 的「反转记录」。
5. **任务单**：自包含，附技术方案结论，agent 不需要读别的文档就能干活。
6. **分派**：按 §1.5 文件域并行；需要先摸清影响面时，先派只读调研 agent。
7. **验收**：PM 自己跑全量 `npm run test` + `npm run typecheck`，逐行看 diff，不把 agent 的「测试通过」当验收。
8. **汇报 + 回填 + commit**：PM 回填 IMPL 后本地 commit；**push 禁止**，完成后提醒用户手动 push。

### 1.4 任务单模板（分派给 agent 必填）

```text
【目标】一句话，可验收
【背景】只给必要上下文；规则原文可摘录，不要让 agent 读全库
【已知】已确认的规则/字段/行为
【未知】无（非空不得派单；先问用户或先调研）
【假设】允许的临时假设；没有写「无」
【技术方案】只放结论（数据/接入/结算/交互），完整推演见 IMPL 或方案记录
【允许改】文件/目录清单（精确到路径）
【禁止改】边界：guard/、规则数值、存档 schema、其他域的文件
【验收】期望行为 + 必须新增/变绿的测试（文件 + 用例名）
【必跑】npm run test；必要时 typecheck / build
【阻塞】遇到未覆盖的决策点 → 先发 PM `QUESTION: 问题/已知/选项/默认建议`；拿不到答复则停止并回报 `BLOCKED`，禁止猜测
【回报】改动文件 / 摘要 / 测试结果 / 风险 / 未完成
```

### 1.5 并行与文件域

| 文件域 | 典型路径 | 备注 |
| --- | --- | --- |
| 内核 | `src/game/{core,rules,characters,flow,modes,persistence,ai,guard,testing}/` | 同一文件不能并行 |
| 渲染/桥接 | `src/pixi/`、`src/bridge/`、`src/animation/` | 动渲染字段先看 §15 |
| UI/控制器 | `src/components/`、`src/composables/`、`src/App.vue` | 大组件多，按组件切 |
| 单机 | `src/solo/` | 逻辑与 UI 同域 |
| 文档 | `CLAUDE.md`、`docs/` | **PM 独占**，不分派 |

规则：
- **同一文件同一时刻只能有一个写者。**
- 1–2 条独立任务用 `subagent`；4 条以上互不依赖的盘点/审计用 `workflow` 扇出；不要让子 agent 再套子 agent。
- 跨域任务先由调研 agent 给出文件清单，再拆成多条任务单。
- 合并后 PM 必须自己跑全量测试并看完整 diff；`bash`/格式化脚本可能覆盖别人的改动。
- agent 不 commit、不 push、不改 deny 配置。

### 1.6 agent 回报模板

```text
## 任务结果
- 改动：<文件列表>
- 摘要：<一句话>
- 测试：<命令 + 结果；红→绿说明>
- 风险/未完成：<没有写「无」>
```

### 1.7 上下文纪律

- agent 不读全库；**先调研、后实现**。影响面不清楚就派只读调研 agent。
- `docs/GDD.md`（设计事实）与 `docs/IMPL.md`（技术实现地图）**只给用户与 PM**；给 agent 的是任务单，必要时摘录规则或方案结论。
- 遇到不确定：**停下提问**，不要赌一个假设去改。
- 改完接口/字段，同步 §十一「接口契约」或对应 docs。

### 1.8 技术方案模板（用户 + PM 共同填，M 重 / L 必填）

```text
【目标】玩家可感知的行为变化（一句话）
【数据】新增/修改的 state 字段：player.char / resources / effects / relations / 新数组
【接入】canUse / canUseNow / use / onAnswer / hooks 的哪个钩子；在哪个 phase、谁的回合触发
【结算】落在伤害链哪一步（加法 / 圣遗物 / 角色倍率 / 陷阱 / 围攻 / 联盟 / 防御）；取整方式
【交互】pending.type / purpose / options；命令；UI 怎么问、AI 怎么答、取消怎么处理
【兼容】存档 schema、差分回放基线、模式差异、view 渲染字段、旧档怎么办
【测试】单测 / 流程测试 / 模式测试 / 回放；红→绿用例名
【文档】GDD 哪一节、IMPL 哪一节要更新
```

技术方案的产物是**结论**，不是代码。写完后由 PM 摘成任务单派给 agent；agent 无权改方案里的规则决策，遇到方案漏洞要停下来回报。

### 1.9 实现地图（`docs/IMPL.md`，用户 + PM 专用）

- 作用：把「角色/系统实际怎么实现」外置成文档，解决三件事——用户看懂实现、PM 上下文丢失后快速恢复、改 bug 时能定位影响面。
- 每条至少写：文件、状态字段、接入点、结算位置、交互链路、测试、坑。
- **由 PM 在任务完成后回填**（不是 agent 写），只记录实际实现，不写设计意图。
- 排障顺序：先读 IMPL 对应小节 → 再看 `KNOWN_BUGS` 关键陷阱 → 最后才读代码。
- 与 GDD 的分工：GDD 写「玩家应体验到什么」，IMPL 写「代码怎么做到」；两者用同一小节编号互链。

### 1.10 提问协议（subagent 时代）

subagent 没有面向用户的直接提问通道，但可以随时把问题发给 PM。**用户只面对 PM**，提问权集中、通道放宽：

- **PM 是唯一面向用户的提问入口。** agent 可以把问题发给 PM，但是否升级成「问用户」由 PM 判断；不让多个 agent 分别打扰用户。
- **双向通道（QUESTION）。** agent 遇到任务单没覆盖的决策点，先发 PM：`QUESTION: 问题 / 已知 / 选项 / 默认建议`。PM 能查文档或 IMPL 就直接答；答不了再用 question 问用户，然后回传给 agent。消息通道不可用或 PM 未回复时，停下并回报 `BLOCKED: 问题清单`。
- **派单前预提问。** 任务单必须写【已知】【未知】【假设】；【未知】不为空时**不得派单**。
- **BLOCKED 兜底。** 任何情况下都禁止自行假设；拿不到答案就停，不要带着猜测继续写。
- **先调研、后提问。** 影响面不清时先派只读调研 agent，用报告把问题问准，而不是凭感觉问。
- **同样的问题只问一次。** 答案写进 `docs/IMPL.md` 或决策记录，后续任务单直接引用。
- **不该派单的情况**：需求/设计未定、跨层架构决策、需要边看效果边调的手感/UI——由用户 + PM 先定，再派实现。

一句话：**subagent 负责「执行确定性」，PM 负责「消除不确定性」；通道可以随时开，但闸门在 PM。**

---

## 二、常用命令

```bash
npm run dev          # Vite 开发服务器
npm run build        # 生产构建（vite build → scripts/postbuild.mjs 内联 CSS/JS + 复制 images）
npm run preview      # 预览构建产物
npm run test         # vitest（含 src/game/guard/ 结构护栏）
npm run typecheck    # vue-tsc --noEmit
npm run tauri:dev    # Tauri 桌面开发（前置：可用 Rust 工具链 + cargo）
```

> 源码为 TypeScript。约定见 [docs/ts-migration.md](docs/ts-migration.md)：类型导入必须 `import type`，import 一律保留 `.js` 后缀，禁止裸 `any`。
> **注意：** 文中所有 `xxx.js` 是 import specifier 的写法，磁盘上的文件实体是 `xxx.ts`。

**基线（2026-11）：** `npm run test` = 36 文件 / 466 用例全绿（vitest Duration < 3s）；`npm run typecheck` = 0 错误；`npm run build` 通过。数字会随开发增长，验收以「全绿」为准，不以数字为准。

---

## 三、禁用操作

PR 以及 gh CLI 会导致用户 GitHub 账户封禁，禁止使用。
禁用 worktree 分支，修改直接作用在 main 里。
禁止自己 `git push`，更新完游戏提醒用户手动 push。
禁止批量拉代码（`git clone` / `git pull`），如确实需要先向用户确认。

> 以上 `git push` / `gh` / `git clone` / `git pull` 已写入 `reasonix.toml` 的 `[permissions] deny`。
> **允许本地 commit**：任务完成、测试通过后可自行提交。

---

## 四、核心设计原则（每次变更必须遵守）

1. **`src/game/` 分层且零依赖。** `core/ rules/ characters/ flow/ modes/ persistence/` 不引用 Vue、PIXI、GSAP 或浏览器 API（例外：控制器传进来的 `reactive`；`gameLogger` 的 `window.__GAME_LOG_LEVEL__` 调试开关，guard 已豁免）。规则在 `rules/`，角色在 `characters/`，动作写入集中 `flow/`。**由 `src/game/guard/` 机器守护。**
   - 已知例外：`modes/` 与 `characters/` 的钩子有约 20 处直接写 `state.*`（顶层字段 + `state.turn.*`，如 `gameOver`/`phase`/`pending`）。这是结构债，**不要新增**，也别据此认为「分层已破坏」。
2. **单向数据流：** `state`(Vue reactive) → `buildView(state)` 只读视图 → `usePixiSync` / 组件 → 渲染。**UI 不直接写 state**，所有动作走 `dispatch(state, command)`。控制器只在建房/重置/读档时写 state。
3. **`pending` 是唯一的「等待玩家作答」载体。** 新建待决必须走 `setPending`；`state.step` 只是 `pending` 的派生字符串，仅供 UI 模板兼容。2026-11 已把原有 7 处直写收口到 `clearPending`，**新增代码一律不得直写 `state.step`**。
4. **PixiJS 对象用 `shallowRef`，不用 `ref()`。** Vue 深度响应式代理会破坏纹理引用。GSAP 动画用 `sprite.scale.x` 不是 `scaleX`。
5. **伤害计算链：** 基础值 → 加法加成（联赛/天气/月相/斗志/莉奈娅/联盟/背刺）→ 圣遗物倍率 → 角色倍率（如薇斯纳连击 priority 85）→ 陷阱判定 → 围攻减半 → 联盟平摊 → 防御牌吸收 → 扣血。顺序写在 `rules/modifiers.ts` 的 priority 常量里，**顺序即规则**。
   - 联盟平摊：`reduced = value - 2`；`盟友 = floor(reduced / 3)`；**目标拿余数**。
6. **角色数据用 `getCharData(player)` / `CHARACTERS` 查表。** 角色专属状态放 `player.char`（由插件 `stateSchema` 声明），通用状态放 `resources/effects/relations`。
   - **新增角色 = 新建角色模块 + 在 `characters/index.ts` import + 注册进 `CHARACTER_DEFS`**，不是「只改角色表」。
   - 新代码按 `characterId` 判断，不写角色名字面量。
7. **Player 字段分区写完整路径。** 资源 → `player.resources.xxx`，效果 → `player.effects.xxx`，关系 → `player.relations.xxx`，圣遗物 → `player.artifact.xxx`。
8. **行动顺序：** 经典/世界杯/联赛按 `CHARACTERS[id].speed` 降序，开局排序一次（同速按创建序）。**团战例外**：每回合按当前 HP 升序重排，复活者优先，同血随机。`player.uid` 是稳定身份，`index` 只是渲染序。

---

## 五、行为准则 — 信息不足时必须追问

**绝对禁止在信息不完整时猜测或假设。** 以下情况必须停下来追问用户，不继续执行：

1. **Bug 报告太模糊** — 只说「XX 有 bug」但没给错误日志、复现步骤、预期/实际行为。追问：「请提供控制台报错或 `[game]` 日志，并描述预期行为 vs 实际行为」
2. **功能需求不明确** — 说「加一个新角色」但没给技能名称、效果、数值。追问：「技能是什么？效果数值？次数限制？目标类型？」
3. **多个可能原因时** — 有 2 个以上可能原因时，不要赌一个去改。列出假设，追问或读日志排除后再改。
4. **第一次听说的问题** — 不在 `docs/KNOWN_BUGS.md` 或你的认知范围内，先追问细节。
5. **不确定影响范围** — 先派只读调研 agent 拿文件清单，再决定方案；不要凭感觉改。

**好的提问示范：**

> 「你说的『攻击伤害不对』，具体是哪个角色攻击哪个目标？伤害值预期多少、实际多少？控制台 `[game]` 日志里 `damage_calc` 那行输出是什么？」

**善用 question** — 不确定就问，有疑问无上限问，不要担心问太多。

---

## 六、改动完成前的自检（逐项确认，不允许沉默跳过）

1. **修 bug → 先写一条会失败的复现测试**；完成 = 它变绿 + 全量测试全绿。
   - 例外：CSS / 视觉 / 文案类可豁免，但必须在 `docs/KNOWN_BUGS.md` 条目里注明「视觉类，无自动化测试」。
2. 修 bug → `docs/KNOWN_BUGS.md` 加一条，写明测试文件 + 用例名。
3. 新增角色 → 新建模块 + `characters/index.ts` 注册；不写角色名字面量。
4. 新增数据 → 放对应模块的 `*Constants.ts`（`src/data/` 只有 `epic.ts` 展示文本，**不是**数据目录）。
5. 改完跑 `npm run test`（含结构护栏 `src/game/guard/`：分层依赖 + 目标解析单一入口）。
6. 改类型 → `npm run typecheck`；改构建配置/静态资源 → `npm run build`。
7. 改规则/接口 → 同步 `docs/GDD.md` / `docs/IMPL.md`（建成后）、`docs/archive/INDEX.md` 的「反转记录」、`docs/classic-refactor-plan.md`，或 §十一 契约表。
8. **L / M（重）任务完成后，PM 必须回填 `docs/IMPL.md` 对应小节**（文件、状态、接入点、结算、测试、坑）。
9. **任务结束必须报告**：读 N 文件 / N 行、补读 N 次、测试 N 次（红→绿）、返工 N 次。

---

## 七、护栏规则

- 结构护栏与功能测试冲突时，**以功能测试为准 + 立即上报**；两边都不许自行改。
- 新增豁免需用户批准。
- 禁止删除 / skip / 弱化 `src/game/guard/` 下的测试。

---

## 八、架构

| 层 | 目录 | 职责 |
| --- | --- | --- |
| 纯逻辑 | `src/game/` | `core`(牌/随机/玩家/单位) + `rules`(加成/伤害/陷阱/联盟/天气/圣遗物) + `characters`(15 角色插件) + `flow`(ctx/pending/turn/commands) + `modes`(经典/1v1/联赛/世界杯/团战) + `persistence` + `ai` + `guard` + `testing`；根级 `api.ts`/`view.ts`/`types.ts`；零依赖 |
| 桥接 | `src/bridge/` | 监听只读 view → 驱动 PIXI + GSAP + 音效 |
| 渲染 | `src/pixi/` | PixiJS v8 Application + 精灵 + 布局 + 粒子 |
| 控制器 | `src/composables/` | `useGameController` / `useLeagueController` / `useWorldCupController` / `useBrawlController`（骰子战争无独立控制器，状态在 `DiceWarShell.vue`） |
| 单机 | `src/solo/` | `logic/` 纯逻辑 + `useSoloController` + `SoloShell` |
| 音频 | `src/audio/` | SoundManager（由 `src/game/soundEvents.ts` 触发） |
| UI | `src/components/` | Vue 3 组件（ActionBar、League*/WorldCup*/Brawl*/DiceWar* 等；单机 Shell 在 `src/solo/SoloShell.vue`） |

**渲染形态：** 经典、世界杯、**联赛对局**走 PIXI 牌桌（`GameShell` → `GameCanvas`）；团战、单机、骰子战争是 DOM Shell（联赛的选秀/积分榜等外围也是 DOM）。

**数据：** `src/data/epic.ts` 是展示文本；规则数值在 `rules/` 与各 `*Constants.ts`（`leagueConstants.ts`、`worldCupConstants.ts`、`soloConstants.ts` 等）。

---

## 九、游戏模式

| 模式 | 入口（`App.vue`） | 逻辑 | 要点 |
| --- | --- | --- | --- |
| 经典对战 | `gameMode='normal'` + `gameStarted` | `flow/` + `modes/classic.ts` | 2–8 人；前 4 回合和平期；≥4 人可结盟；PIXI；存档 `dead13_save` |
| 世界杯 | `gameMode='worldcup'` + `wcStarted` | `worldCup.ts` + `modes/match.ts` + `modes/worldcup.ts` | 单组 A、4 队 6 场 → R16/QF/SF/Final；常规 90 回合 + 加时 30；点球先得 5 分、每方抽 2 张；PIXI；`dead13_save` |
| 联赛 | `gameMode='league'` + `leagueStarted` | `league.ts` + `leagueConstants.ts` + `modes/league.ts` | 10 队 18 轮，tier 1–3；3v3 名次积分 6→1；每场 30 回合、4 回合和平期；围攻 + 劣势补给；对局 PIXI（外围 DOM）；`dead13_save` |
| 3v3 团战 | `gameMode='brawl'` | `modes/brawl.ts` + `core/units.ts` | 6 英雄 + 每队 5 塔（10 HP，按 1→5 拆）；前 4 回合和平期；每队 Ban 2 + Pick 3（合计 4 ban / 6 pick，15 角色池）；阵亡 5 回合复活；60 回合判定；DOM；`dead13_save` |
| 单机 · 纯净模式 | `gameMode='solo'` | `solo/logic/` | 3 章 26 节点（9/9/8）；5 角色 / 4 流派；37 张技能卡；12 敌人 / 12 事件；死亡整局重开；DOM；存档 `dead13_solo_save` |
| 单机 · 剧情模式 | 同上（子模式入口） | 待实现 | 奥比斯双线；章末检查点；3 章约 34 节点 + 演出/首领对话/线索卡 |
| 骰子战争 | `gameMode='dicewar'` | `diceWar.ts` + `diceWarCommentator.ts` | 16 人淘汰；每局 30 轮、每 10 轮一段；**双赛制**：经典世锦赛（决赛 BO7）/ 登神长阶（BO1/BO5/BO11/BO19）；DOM；`dead13_dicewar_save` |

> **存档：** 经典/世界杯/团战按 payload 的 `gameMode`（`normal`/`worldcup`/`brawl`）分流；**联赛是 `gameMode:'football'` + `footballSubMode:'league'`**。四种共用 `dead13_save` 一个槽；单机、骰子各自独立键。同一时刻只能存一个。

模式差异全部写在各自 adapter 的 `rules` 字段里（`peaceRounds / attackGate / alliance / besiege` 等），不靠 context 是否存在隐式切换。

---

## 十、状态机与命令

```
PHASE: SETUP → PEACE(前N回合禁攻) → NORMAL(战斗) → GAME_OVER
PENDING:  action | target(purpose) | gambleSetup | scryOrder | liniya | saveOrLoad
STEP:     由 pending 派生 = pickAction / attackShowCard / skillPickTarget / gamblePick /
          skillNahida / liniyaPick / caiyueangPick / allyPick
```

- `pending.asker` 是 uid，`pending.options` 是可选目标 uid 列表，`pending.purpose` 是语义标签（`attack` / `ally` / `skill:aimiliya.freeze` …），UI/AI 都读它。
- 取消待决 = `dispatch({ type: "cancel" })`。
- `state.step` 只应由 `flow/pending.ts#setPending` / `clearPending` 写；2026-11 已收口原 7 处直写。

命令一览（`dispatch` 的 `type`）：

| type | 参数 | 说明 |
| --- | --- | --- |
| `attack` | — | 摸攻击牌，进入待决 |
| `attackTarget` | `targetUid` | 选目标并结算 |
| `defense` / `defenseTarget` | `targetUid`（团战支援） | 抽防御牌；团战可选自己/队友/己方塔 |
| `gamble` / `gambleSubmit` / `gambleTarget` | `trapIdx, baitIdx` / `targetUid` | 赌命；团战可把陷阱布置给队友/塔 |
| `skill` / `skillAnswer` | `answer`（目标 uid 或 `{targetUid, subSkill}` / 排序数组 / `{choice}`） | 技能与作答 |
| `ally` / `allyTarget` | `targetUid` | 结盟 |
| `betray` | — | 背刺 |
| `holyWord` | — | 圣言自明 |
| `cancel` | — | 取消待决 |

---

## 十一、接口契约（改这些必须同步）

| 契约 | 位置 | 谁依赖 |
| --- | --- | --- |
| `createSession / dispatch / buildView / save / load` | `src/game/api.ts` | 所有控制器、AI |
| `pending` 形状与 `purpose` 命名 | `src/game/flow/pending.ts` | UI、AI、桥接 |
| 模式 adapter `rules` 字段 | `src/game/modes/*.ts` + `types.ts` | 控制器、测试 |
| 角色插件接口（`meta/stateSchema/canUse(Now)/use/onAnswer/hooks`） | `src/game/characters/index.ts` + `types.ts` | 角色模块、AI |
| view-model 字段 | `src/game/view.ts` | PIXI、DOM、AI |
| 存档 schema v4 | `src/game/persistence/schema.ts` | 存档/读档 |

改上述任一接口：跑全量测试；同步本表或对应 docs；跨层改动通知相关域。

---

## 十二、调试工具

| 工具 | 用途 |
| --- | --- |
| `npm run test` | 466 用例 / 36 文件（含 guard + 差分回放 + 单机 8 组） |
| `window.__PIXI_APP__` | 浏览器控制台访问 PIXI Application 内部状态 |
| `[game]` 日志 | 结构化 JSON；`window.__GAME_LOG_LEVEL__` 动态调级；事件表见 [classic-refactor-plan.md](docs/classic-refactor-plan.md) §16 |
| `npm run build` | CI/发布前必须过；postbuild 负责内联与图片复制 |

---

## 十三、文档地图

| 文档 | 内容 |
| --- | --- |
| [docs/GDD.md](docs/GDD.md) | 游戏设计总纲（用户与 PM 专用）：定位/通用规则/伤害链/六模式/15 角色/机制/路线图/12 条决策记录 |
| [docs/IMPL.md](docs/IMPL.md) | 技术实现地图（用户与 PM 专用）：命令生命周期、15 角色实现、系统落点、影响矩阵、坑与裁决落点 |
| [docs/classic-refactor-plan.md](docs/classic-refactor-plan.md) | 内核速查：分层/状态模型/加成顺序/加角色步骤/常见坑 + §13 文件地图 · §14 PIXI 桥接 · §15 渲染字段 · §16 日志事件表 |
| [docs/KNOWN_BUGS.md](docs/KNOWN_BUGS.md) | 修复记录 + 回归测试索引 + 关键陷阱 + 结构债 |
| [docs/archive/INDEX.md](docs/archive/INDEX.md) | 原始需求归档索引：状态、反转记录、悬案；**写到旧规则前先看这里** |
| [docs/solo-roguelike-design.md](docs/solo-roguelike-design.md) | 单机玩法设计 |
| [docs/solo-story-design.md](docs/solo-story-design.md) | 单机剧情设定 |
| [docs/solo-story-text-points.md](docs/solo-story-text-points.md) | 单机剧情文本落点清单 |
| [docs/ts-migration.md](docs/ts-migration.md) | TypeScript 约定：`import type` / `.js` 后缀 / 禁止 `any` / 断言清单 |
| [docs/archive/simuniverse/](docs/archive/simuniverse/) | 模拟宇宙（**已下线**，仅重做参考） |

**文档分层规则：**
- 设计意图 → [docs/GDD.md](docs/GDD.md)；实现契约 → [docs/IMPL.md](docs/IMPL.md)。
- 工程事实 → `classic-refactor-plan.md`、`KNOWN_BUGS.md`、代码注释。
- 历史需求 → `docs/archive/requirements/`（原文不改，状态见 INDEX）。

---

## Notes

- 拟定方案后先由用户审批。
- 尽可能避免硬编码。
- 本文件的事实性断言应可被代码验证；发现过期直接改，不要留着。
