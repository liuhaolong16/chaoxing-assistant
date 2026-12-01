# 迭代报告 · 2026-11-29（第 1–50 轮）

> 本报告汇总**前 50 轮**的能力增量、修复、验证与未覆盖项。
> **50 轮之后的工作**见 [`CHANGELOG.md`](../CHANGELOG.md) 的 `[Unreleased]` 段与 [`STATUS.md`](STATUS.md)。
> 数字全部可在仓库里复核（`manifest.json` / `git log` / `npm test` / `npm run selftest` / `docs/VERIFY-STATUS.json`）。

## 一、起点 → 现在

| 项 | 起点（df3bf6f 之前） | 现在 | 变化 |
|---|---|---|---|
| CLI 命令 | 27 | **33** | +6（today / work / examlist / score / pbl / inbox） |
| MCP 工具 | 14 | **20** | +6（cx_today / cx_work / cx_examlist / cx_score / cx_inbox / cx_pbl） |
| 单测 | 515 | **547** | +32 |
| 自检 | 18 项全绿 | **19 项**全绿（新增「USAGE 参数接线」） | +1 |
| 只读命令 live 矩阵 | 无 | **21/21**（exit 0 + 形态对） | 新增 |
| CLI `--json` 契约探针 | 无 | **21/21**（合法 JSON） | 新增 |
| MCP 工具契约探针 | 无 | **18 个只读工具**（isError=false + 合法 JSON） | 新增 |
| 交付前验证 + 凭证 | 无 | `npm run verify` → `docs/VERIFY-STATUS.json`（带日期 + 提交号） | 新增 |

## 二、新增能力

| 命令 | 做什么 | live 证据 |
|---|---|---|
| `cxa today` | 今天课表 + 最近考试 + 待办/作业 +（给 id 时）签到 | 今天没课 + 8 条真实待办 |
| `cxa work` | 作业列表：状态/分数/截止；`--all` 跨课；`--ics` 进日历 | 现代仪器分析 10 条，有分 7（80/92/100/90/94.4/85.8/89.9） |
| `cxa examlist` | 课程考试列表：状态/时间/分数；`--all` 跨课；`--ics` 进日历 | 戏曲身段 1 条（待批阅） |
| `cxa score` | 成绩汇总（作业+考试，均值/最值，**不编绩点**）；`--all` 跨课 | 平均 90.3 · 最高 100 · 最低 80 |
| `cxa pbl` | 分组任务（只读；有任务输出原文，不假解析） | 课程甲课「暂无任务」 |
| `cxa inbox` | 收件箱/站内信（只读）：标题/时间/发件人/群发已读统计 | 20 条真实消息，含老师私信（「[李响] 《戏曲身段》 已读 39/40」） |
| `cxa today --inbox` | 今日聚合 + 最近站内信前 3 条 | 待办 8 条（+「还有 6 条未显示」）+ 站内信 20 条 |
| `cxa signin --watch [--push]` | 签到守卫：轮询 + 有新活动推手机（按 id 去重） | 轮询正常（无活动时未触发推送） |
| `cxa work/examlist --ics` | 作业截止（提前 24h）/ 考试开始（提前 1h）进手机日历 | 127 行 ICS（中文正常） |

**跨课汇总的定位策略**：不遍历 54 门课（26 分钟），先用通知里的作业/考试附件定位「有事的课」，`--limit` 默认 5。

## 三、修复的缺陷

| 缺陷 | 影响 | 修法 |
|---|---|---|
| `cmdToday` 内联 136 行、与 `today.mjs` 重复 | CLI/MCP 逻辑漂移 | 改调 `fetchToday`（净 -92 行） |
| `score` 三次导航（课程首页 ×2） | 38.2s 偏慢 | `findCourseTabs` 一次首页抓两入口 → 29.2s |
| doctor 注释错位 | 误导读者 | 归位到 `cmdDoctor` 前 |
| `chapters --json` 被忽略 | 调用方 `JSON.parse` 会炸 | 补 `{ok, progress, chapters}` |
| `materials/plan/pan/library` 忽略 `--json` | 同上 | 返回 `{ok:false, error, hint}`（**显式报不支持**） |
| `stateFile`/`loadState` 函数粘连 | 代码异味 | 补换行 |
| `today` 的 `[null]` 课程名 | 用户看不懂 | 从 url 解析 courseId → `[课程266357324]` |
| `today` 静默截断（work 8 条 / 考试 5 场） | 14 条只看到 8 条，用户不知被截断 | 加 `workTotal`/`examTotal` + 「还有 N 条未显示」 |
| `courses` 提示里补总数 | 「前 12 门」不知道总共几门 | 补「（共 N 门）」 |
| `brief` 考试列表 10 条无总数 | 同上 | 补「…还有 N 场未列（共 N 场）」 |
| **冷启动假成功**：未登录时 `today` 显示「今天没课」 | 用户以为真没课（根因是未登录） | 认证类失败返回 `{ok:false}`，CLI 报错 exit 1 |
| `courses` 失败时吐原始 JSON | 新用户看不懂 `{"result":0...}` | 只在 `--verbose` 显示 |
| 4 处提示写旧命令名 `cxstudy auth login` | 误导（现为 `cxa`） | 全部改 `cxa` |
| `doctor` 不覆盖新能力 | 自检说全绿但 pbl/inbox/today 没验过 | 加 `--full`（默认仍 6 项） |
| 过时注释「`remind --tick` 还没实现」 | 误导读代码的人 | 改成「已实现，装计划任务需拍板」 |
| `ics.mjs` 无单测（公共模块） | 转义/时间格式化没人守 | 补 6 条（含转义顺序敏感用例） |

## 四、探针与文档

| 工具 | 作用 | 入口 |
|---|---|---|
| `scripts/probe-commands.mjs` | 21 条只读命令真跑 + 形态检查 | `npm run live:matrix` / `live:matrix:write` |
| `scripts/probe-json-contract.mjs` | 21 条 `--json` 输出合法性 | `npm run json:contract` |
| `scripts/probe-mcp-contract.mjs` | 18 个只读 MCP 工具逐个真 call（isError + JSON） | `npm run mcp:contract` |
| `scripts/probe-issues.mjs` | 讨论/PBL 入口探针 | 手动 |
| `docs/COMMAND-LIVE-MATRIX.md` | 矩阵结果 | 生成 |
| `docs/LIVE-COVERAGE.md` | 各入口探针结论（含否定结论、个人空间入口清单、截断审计） | — |
| `docs/ROADMAP.md` | 候选矩阵与调研来源 | — |

## 五、未覆盖项与触发条件（不假装覆盖）

> **完整清单见 [`NOT-DONE.md`](NOT-DONE.md)**（三类：等数据 / 边界外 / 范围外，每项带理由）。
> 这里只列要点。

| 项 | 状态 | 触发条件 / 下一步 |
|---|---|---|
| 讨论区列表 | 页面可打开（tab + 编辑器），**列表区为空** | 找一门**有讨论**的课再验 |
| 分组任务(PBL) 任务条目 | 页面可读，两门课都「暂无任务」 | 找一门**有 PBL 任务**的课 |
| 小组 | 页面可读（「我的小组/新建小组/全部小组」），**暂无小组** | 加入小组后再验 |
| 笔记 | 页面可读，**仅 1 条**公开笔记 | 笔记多起来后再看 |
| 通讯录 | 页面可读（5 tab + 表头 邮箱/手机号/单位/描述），**点 tab 等 5 秒仍无数据行** | 学校导入通讯录后 |
| 章节逐条完成状态 | 平台不提供（165 条 `classes` 全是 `chapter_item`，只有总进度 2/117） | **不做**（要 165 次导航） |
| 收件箱「加载更多」 | 只取首屏 20 条，`hasMore` 已显形 | 需要时再实现翻页 |
| 签到推送的真实发送 | 代码就绪、通道已配（ggsuper） | 只在**有进行中活动**时触发；今天没有 |
| 评教 | **入口真实存在**：课程内页 `/mooc-ans/coursestar?courseId=&clazzId=&edit=false`（域名 mooc1）——**第 52 轮修正了此前「没有入口」的错误结论** | 唯一有意义的动作是「发布」= 写操作（禁止边界）→ **不做** |
| 直播任务点 | 不替人看直播（边界） | — |
| 多账号 | 禁止（边界） | — |

## 六、本轮提交（26 条，从旧到新）

```
f790aad docs(roadmap)    作业/考试入口探通 + 学生诉求调研
26cbb07 feat(today,work)  cxa today + cxa work（含分数）
e5052aa feat(examlist)    cxa examlist
616a8f4 feat(mcp)         cx_today/cx_work/cx_examlist（14→17）
da60c2b feat(score)       cxa score
7fec273 feat(mcp)         cx_score（17→18）
2d24732 perf(score)       score 38.2s→29.2s + doctor 注释
00037ac feat(work)        work --ics
23c0de2 feat(examlist)    examlist --ics + ics.mjs
53543df feat(signin)      signin --watch
8b4503c feat(work)        work --all
05ea14a feat(examlist)    examlist --all
48bb01b refactor(cli)     cmdToday 合并
d43497a feat(work,examlist) --all --ics
73888b4 feat(score)       score --all
69a192e feat(signin)      --watch --push
4257e80 docs(probe)       讨论/PBL 探针 + 修正旧判断
39c9866 docs(coverage)    命令 live 矩阵 19/19
68f26f7 docs(skill)       SKILL 补新能力 + live:matrix
9c704e1 feat(pbl)         cxa pbl
c8941ab docs(coverage)    矩阵加 pbl + 评教结论
cd146c5 docs(readme)      能力表补 13 条
4809a23 docs(readme)      MCP 工具表补 9 个
76bde2c fix(cli)          --json 契约修复
d96b869 docs(contract)    --json 契约清单 + json:contract
e60d03c test(coverage)    矩阵升级为形态检查
6059b10 docs(report)      第 1–30 轮迭代报告
977cc10 fix(today)        today 截断显形（workTotal/examTotal）
18a2bde fix(cli)          截断审计（courses/brief 补总数）
a1c6d1c test(mcp)         MCP 契约探针（16/16）
a36f86f feat(inbox)       cxa inbox（20 条真实消息）
aaeb33b docs(probe)       个人空间入口清单
214269d feat(today)       today --inbox
5f3e2e9 feat(mcp)         cx_inbox（18→19）
da1e706 feat(mcp)         cx_pbl（19→20）+ README 重复行
69110c5 docs(report)      报告与矩阵同步到第 39 轮
431d058 docs(competitors) 竞品调研（8 个开源项目 + 边界）
ebec32a docs(needs)       学生诉求调研 + 提醒链三证核实
99620ec fix(remind)       过时注释（--tick 已实现）
08c3758 feat(doctor)      doctor --full（纳入 pbl/inbox/today）
c5fedf8 fix(probe)        mcp-probe 的 --full 参数冲突
61a01d9 test(verify)      交付前验证 + 凭证书
f7e90ad test(ics)         ics.mjs 单测 6 条
91d5bfc docs(coverage)    chapters 无逐条完成状态的实证
eb2dc54 docs(selftest)    USAGE 覆盖检查的负控证据
a110970 fix(cold-start)   冷启动 3 个缺陷
```

## 七、结论

- 学生日常五件事（**课表 / 作业 / 考试 / 签到 / 站内信**）现在都有只读命令 + 跨课汇总 + 日历导出；
- 成绩（作业分 + 考试分）可查，且**明确不编绩点**；
- 所有新增能力同时进了 **CLI 与 MCP**（AI 客户端可用）；
- 覆盖证据是**可复跑的探针**（live 矩阵 + JSON 契约），不是口头声明；
- 未覆盖项都有**明确的触发条件**，没有把「没数据」说成「已完成」。
