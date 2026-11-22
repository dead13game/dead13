# 原始需求归档索引

> 本目录存放**历史原始需求、实施记录与已下线设计**。原文一字不改（保留作者的原始措辞、错别字与自我矛盾），只作为「当时想要什么」的证据，**不是当前规则**。
>
> - 当前规则以 `src/` 代码为准；设计总纲 `docs/GDD.md` 待建（下一步）。
> - 已知修复与反转以 [KNOWN_BUGS.md](../KNOWN_BUGS.md) 与 [classic-refactor-plan.md](../classic-refactor-plan.md) 为准。
> - 读归档文档前先看本页状态列；标「已反转」的条目不要直接照做。

## 状态图例

| 状态 | 含义 |
| --- | --- |
| ✅ 已实现 | 需求已落地，代码可验证 |
| 🔁 已反转 | 后续版本明确改成相反做法，见「反转记录」 |
| ⚠️ 部分实现 | 主体已落地，仍有未回填/未实现条目 |
| ❓ 悬案 | 有需求，但找不到实现或修复记录 |
| 🗄️ 已下线 | 对应模式/系统已移除，仅留作重做参考 |

## 一、需求归档

| 文件 | 类型 | 覆盖 | 状态 | 说明 |
| --- | --- | --- | --- | --- |
| [2.8版本前瞻.txt](requirements/2.8版本前瞻.txt) | 原始需求 | 联盟/背叛、5–8 人、牌库丢牌、4 新角色、老角色改动、天气预报 | ✅ 已实现 | 牌库丢牌已在 2026-11 定位并修复（KB-18~22）；其余条目均已落地或裁决 |
| [v3.5/v3.5前瞻.txt](requirements/v3.5/v3.5前瞻.txt) | 原始需求 | 天气轮换、世界杯对手名单、联赛 6 项修复、4 新角色 | ⚠️ 部分实现 | 天气轮换已被 VB-21 反转（🔁）；其余已落地 |
| [v3.5/团战.txt](requirements/v3.5/团战.txt) | 原始需求 | 3v3 推塔完整规则 | 🔁 部分反转 | 塔伤、和平期、复活重置等被补充说明/实施记录覆盖，见「反转记录」 |
| [v3.5/补充说明(1).txt](<requirements/v3.5/补充说明(1).txt>) | 需求补丁 | 乘区、炮台数值、破陷阱判定、跨单位加成 | ✅ 已实现 | 对 `团战.txt` 的覆盖层，优先级更高 |
| [v3.5/实施记录.md](requirements/v3.5/实施记录.md) | 实施记录 | v3.5 全部落地项 + 验证 | ⚠️ 部分过时 | §一.1 天气轮换已反转；测试数字「446 条」为当时口径，现为 285 条 |
| [league/文本.txt](requirements/league/文本.txt) | 原始需求 | 10 队 18 轮、tier、3v3、积分、存档 | 🔁 部分反转 | 回合 60→30、名次积分、天气、胜率均被覆盖 |
| [league/联赛新机制.txt](requirements/league/联赛新机制.txt) | 需求增量 | 围攻、劣势补给、名次积分 6→1、30 回合 | ✅ 已实现 | 覆盖 `文本.txt` 的对应条目 |
| [league/上半程.csv](requirements/league/上半程.csv) | 数据表 | 第 1–9 轮对阵 | ✅ 现行 | 赛程数据，代码中的赛程与之对应 |
| [league/下半程.csv](requirements/league/下半程.csv) | 数据表 | 第 10–18 轮对阵 | ✅ 现行 | 同上 |
| [league/胜率表.csv](requirements/league/胜率表.csv) | 数据表 | 联赛模拟胜率 | ❓ 与需求冲突 | `文本.txt` 另有 65/80/65 一套，代码采用哪套需以 `leagueConstants.ts` 为准 |
| [worldcup/亡命十三街·世界杯之旅.txt](requirements/worldcup/亡命十三街·世界杯之旅.txt) | 原始需求 | 世界杯 32 队、90+30、点球、换人 | ⚠️ 部分实现 | 实际实现为**单组 A、4 队 6 场**（非 32 队 8 组）；换人名额等见代码 |
| [artifacts/圣遗物系统.md](requirements/artifacts/圣遗物系统.md) | 规则说明（近正式） | 击破计数 8→圣言自明、2 件圣遗物 | ✅ 已实现 | 规则最完整的一份；位置已归档，规则以 `rules/artifacts.ts` 为准 |
| [dicewar/骰子战争(1).txt](<requirements/dicewar/骰子战争(1).txt>) | 规则说明（近正式） | 16 人、30 轮、分段、加赛、双赛制、解说 | ⚠️ 部分实现 | 解说默认开关自相矛盾（八.3 vs 九）；现为「每 10 轮 AI 解说、需密钥、无本地兜底」 |
| [bugs/bug&change_1.txt](requirements/bugs/bug&change_1.txt) | Bug 单 | 世界杯 6 条 | ✅ 已修复 | 分组显示（KB-15/17）、90/120（KB-16）均已修；其余条目按实现记录 |
| [bugs/bug&change2.md](requirements/bugs/bug&change2.md) | Bug 单 | raiden 路由、天气消失、行动顺序 | 🗄️ 已被取代 | 由 pending/commands 重构与 KB-2/KB-3 取代；行动顺序需求与现行 speed 规则冲突 |
| [bugs/Feature-Add_1.md](requirements/bugs/Feature-Add_1.md) | 功能单 | 日志窗口、AI 难度、非 AI 换人 | ⚠️ 未回填 | 入口方式已变，未见落地记录 |
| [logging/prompt.md](requirements/logging/prompt.md) | 任务书 | 结构化 `[game]` 日志系统 | 🗄️ 已完成 | 事件表以 `classic-refactor-plan.md` §16 为准 |

## 二、已下线设计

| 文件 | 覆盖 | 状态 | 说明 |
| --- | --- | --- | --- |
| [simuniverse/simuniverse-design.md](simuniverse/simuniverse-design.md) | 模拟宇宙玩法设计 | 🗄️ 已下线 | `src/simuniverse/` 已删除；重做时只取玩法设计，不要照抄实现建议 |
| [simuniverse/模拟宇宙(1).txt](<simuniverse/模拟宇宙(1).txt>) | 模拟宇宙原始需求 v1 | 🗄️ 已下线 | 被「最新修改」部分覆盖 |
| [simuniverse/模拟宇宙最新修改.md](simuniverse/模拟宇宙最新修改.md) | 模拟宇宙内容库 v2 | 🗄️ 已下线 | 原文声明「以这一版本为准」 |
| [simuniverse/视觉升级目标清单.md](simuniverse/视觉升级目标清单.md) | 模拟宇宙视觉升级 27 项 | 🗄️ 已下线 | 唯一一份玩家视角 UI 目标清单，可作未来 UI 文档素材 |
| [requirements/v3.5/assets/](requirements/v3.5/assets/) | 角色立绘补充图（2 张 jpg） | ✅ 素材 | 白子/沃雅妮莎等补充图，未跟踪文件 |

## 三、反转记录（照做会写错，务必先看）

| # | 主题 | 旧说法（归档文档） | 现行做法（代码/修复记录） |
| --- | --- | --- | --- |
| 1 | 天气 | v3.5 前瞻、实施记录：固定 6 天气循环 | **每回合完全随机**，可连续重复；下回合天气在上一回合已掷好，预览即结果（VB-21） |
| 2 | 联赛回合上限 | `league/文本.txt`：60 回合 | **30 回合**（`联赛新机制.txt` 四） |
| 3 | 联赛名次积分 | `league/文本.txt`：0/2/3/4/5/7 | **6/5/4/3/2/1**（`联赛新机制.txt` 三） |
| 4 | 联赛天气 | `league/文本.txt`：无天气 | 与经典/世界杯/团战一样有天气（VB-21 明写「所有模式」） |
| 5 | 团战塔伤害 | `团战.txt`：不管几座塔都是 2 点 | **≥3 塔 2 点 / <3 塔 3 点**（`补充说明(1).txt` 4） |
| 6 | 团战和平期 | `团战.txt`：无和平期 | **前 4 回合和平期**，塔群待命（VB-12） |
| 7 | 行动顺序 | `bug&change2.md`：不按血量，用行动顺序索引 | 经典/世界杯/联赛：**speed 降序，开局排一次**；团战：**每回合按当前 HP 升序**（复活者优先，同血随机） |
| 8 | 联盟平摊示例 | `2.8版本前瞻`：7 点 → 目标 5 /「攻击方」2（文字写错） | 先 −2，再 `盟友 = floor(剩余/3)`，**目标拿余数**；7 点 → 盟友 1 / 目标 4（`rules/alliance.ts`） |
| 9 | 单机出牌次数 | `solo-roguelike-design.md` §5.3 无限制 vs §12.7 每回合 3 张 | 两处自相矛盾，**以代码 `solo/logic` 为准**（GDD 待裁决） |
| 10 | 模拟宇宙状态 | 设计文档同时写「已下线」与「核心闭环已实现」 | **已下线**（2026-10-22，`src/simuniverse/` 删除） |

## 四、悬案与未实现（不能当成已实现引用）

| 主题 | 出处 | 状态 |
| --- | --- | --- |
| 牌库丢牌（104→70→50 张） | `2.8版本前瞻.txt` | ✅ 70/50 是牌停在防御区/陷阱；4 条真丢牌已修（KB-18~22） |
| 世界杯分组显示与实际对手不符 | `bugs/bug&change_1.txt` bug2 | ✅ 同角色命名/重名已修（KB-15/17）；索引语义仍偏脆弱 |
| 世界杯小组赛 90 回合却 120 回合结束 | `bugs/bug&change_1.txt` bug3 | ✅ 正常小组赛不进加时；旧档缺 `isGroupStage` 已修（KB-16） |
| 2.8 老角色改动落地状态（温迪/雷电 10 回合、芙宁娜 3 次、少女弦月 +4） | `2.8版本前瞻.txt` | ✅ 代码已实现；雷电补测试，其余无专项测试 |
| 骰子战争解说默认开关 | `dicewar/骰子战争(1).txt` 八.3 vs 九 | ✅ 裁决保持现状（T-3） |
| 圣遗物次数在团战复活后是否重置 | `团战.txt` 九 vs `圣遗物系统.md` 五 | ✅ 裁决不重置（T-4） |
| 世界杯小组第 2/3 同分 | `worldCup.ts` 旧 `needTiebreaker` 只算不执行 | ✅ 改为同分确定性规则（T-9），不做加赛 |

## 五、现行文档入口

| 想找什么 | 去哪 |
| --- | --- |
| 内核架构、文件地图、加成顺序、日志事件表 | [classic-refactor-plan.md](../classic-refactor-plan.md) |
| 已修 bug、关键陷阱、结构债 | [KNOWN_BUGS.md](../KNOWN_BUGS.md) |
| 单机玩法设计 | [solo-roguelike-design.md](../solo-roguelike-design.md) |
| 单机剧情设定 / 文本落点 | [solo-story-design.md](../solo-story-design.md) / [solo-story-text-points.md](../solo-story-text-points.md) |
| TypeScript 约定 | [ts-migration.md](../ts-migration.md) |
| 游戏设计总纲 | `docs/GDD.md`（待建） |
