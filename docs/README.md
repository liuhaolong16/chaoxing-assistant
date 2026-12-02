# docs 索引

> **60 份文档**，按「你想知道什么」分组。**不知道读哪份就从这里进**。

## 一、想知道「现在能干什么 / 到什么程度」

| 文档 | 一句话 |
|---|---|
| [`新手三步.md`](新手三步.md) | **给电脑/AI 小白的三步**：双击装 → 窗口里点登录 → 装一次扩展，全程不开命令行；含「出问题先做这个」对照表 |
| [`STATUS.md`](STATUS.md) | **一页状态快照**：数字 / 验证链 / 能跑的功能 / 没做的 / 等你拍板 |
| [`ITERATION-REPORT.md`](ITERATION-REPORT.md) | **前 50 轮**的能力增量 / 修复 / 验证 / 未覆盖项（之后见 CHANGELOG 的 Unreleased 与 STATUS） |
| [`NOT-DONE.md`](NOT-DONE.md) | **没做的事**五类：等数据 / 未实现 / 成本不做 / 边界外 / 范围外，每项带理由与触发条件 |
| [`AI-NATIVE.md`](AI-NATIVE.md) | **这个项目是给 AI 的骨架，不是给人用的 App**：用户说大白话，AI 调工具；「要人补的数据」都改成「给 AI 的指引」 |
| [`AI-DISPATCH.md`](AI-DISPATCH.md) | **给用户 AI 的分诊表**：用户说 X → 调哪个工具 → 拿到结果怎么答（含「不接」的场景） |
| [`MULTI-SCHOOL.md`](MULTI-SCHOOL.md) | 多校适配：用一所学校打通，**差异点与探测方法交给用户的 AI** |
| [`BOUNDARY-CONFLICT.md`](BOUNDARY-CONFLICT.md) | **边界冲突**：代码里实际有什么 vs 声明里说什么（三处冲突 + 三种走法，待用户裁决） |
| [`VERIFY-STATUS.json`](VERIFY-STATUS.json) | 最近一次交付前验证的**凭证**（提交号 + 时间 + 四项结果） |

## 二、想验证「它真的能跑」

| 文档 | 一句话 |
|---|---|
| [`COMMAND-LIVE-MATRIX.md`](COMMAND-LIVE-MATRIX.md) | 21 条只读命令的 live 结果（exit + 数据形态 + 耗时），由 `npm run live:matrix:write` 生成 |

复跑入口：`npm run selftest`（29 项自检）· `npm run smoke`（覆盖 6 条高频命令的关键段）· `npm run verify`（四项合并 + 写凭证）· **`npm run verify:all`（CI 的全部判据，推送前跑这个）**

## 三、想查某个入口 / 功能的探针结论

| 文档 | 一句话 |
|---|---|
| [`LIVE-COVERAGE.md`](LIVE-COVERAGE.md) | **全部探针结论**：能读的页面、读不到的、否定结论、个人空间入口清单、截断审计 |
| [`PROGRESS-FINDINGS.md`](PROGRESS-FINDINGS.md) | 任务点完成判定的实测记录（**第 7 节是修正，先读它**） |
| [`RECON.md`](RECON.md) | 逆向笔记：这个工具怎么被摸出来的、哪些路走不通 |

## 四、想找竞品 / 文献 / 用户诉求

| 文档 | 一句话 |
|---|---|
| [`COMPETITORS.md`](COMPETITORS.md) | 8 个开源项目对比 + 我们的边界与差异化 |
| [`STUDENT-NEEDS.md`](STUDENT-NEEDS.md) | 学生诉求（核心是「漏交作业」）+ 提醒链三证核实 |
| [`LITERATURE.md`](LITERATURE.md) | 4 篇文献（**只能支撑方向，不能当参数依据**） |

## 五、想用起来

| 文档 | 一句话 |
|---|---|
| 根目录 `README.md` | 快速开始 + 能力表 |
| [`ERROR-SOLUTIONS.md`](ERROR-SOLUTIONS.md) | **错误解决方案库**：按症状查 + 迭代以来的真实坑 + 报错收集模板（遇到问题先读这份） |
| [`AI-CLIENT-INTEGRATION.md`](AI-CLIENT-INTEGRATION.md) | 各家 AI 客户端（Claude Code / Cursor / WorkBuddy…）怎么接 |
| [`INSTALL-WITHOUT-GH.md`](INSTALL-WITHOUT-GH.md) / [`AUTO-INSTALL.md`](AUTO-INSTALL.md) | 安装：无 GitHub / 自动安装 |
| [`REMIND-DELIVERY.md`](REMIND-DELIVERY.md) / [`REMIND-SCHEDULE.md`](REMIND-SCHEDULE.md) / [`PUSH-GUIDE.md`](PUSH-GUIDE.md) | 提醒与推送（定时、通道、消息格式） |
| [`CAPTCHA-AI-HELP.md`](CAPTCHA-AI-HELP.md) / [`QUIZ-AI-HELP.md`](QUIZ-AI-HELP.md) | 验证码 / 答题时的**人工协助**流程（不是自动绕过） |
| [`EXAM-PREP-PRIORITY.md`](EXAM-PREP-PRIORITY.md) | 备考优先级：课件证据分级规则 |
| [`RUNTIME-DIR.md`](RUNTIME-DIR.md) | 运行目录（默认 `~/.cxstudy-toolkit`，可用 `CXA_HOME` 改）里有什么、哪些能删、凭证在哪 |
| [`UNINSTALL.md`](UNINSTALL.md) | **怎么彻底卸载**：全局命令 / 计划任务 / 配置目录分别是什么、怎么删、删了什么后果 |
| [`RELEASE.md`](RELEASE.md) | **怎么发版**：`npm version` → `git push --follow-tags`；发布工作流做哪些门、Trusted Publishing 怎么配 |
| [`DISCUSS.md`](DISCUSS.md) | **课程讨论区**（`cxa discuss`）：三态返回、为什么先不解析条目字段、2026-11-30 的实测推翻记录 |

## 六、授权与商业

| 文档 | 一句话 |
|---|---|
| [`../LICENSE`](../LICENSE) | **授权条款**：个人自用免费；分发/商用需书面授权；0.23.3 前的 MIT 副本继续有效 |
| [`../COMMERCIAL.md`](../COMMERCIAL.md) | **商业授权说明**：授权类型、报价原则、申请流程、对外署名与商业包装建议 |
| [`../NOTICE.md`](../NOTICE.md) | 版权、第三方许可证、与超星/学习通无隶属关系 |
| [`../COMMERCIAL-LICENSE-TEMPLATE.md`](../COMMERCIAL-LICENSE-TEMPLATE.md) | 商业授权书模板（填写并双方签署后生效） |

## 七、开发向

| 文档 | 一句话 |
|---|---|
| [`API.md`](API.md) | 接口与数据形态 |
| [`ARCHITECTURE.md`](ARCHITECTURE.md) | 模块分层（cli / api / browser / gates…） |
| [`TOOLCHAIN.md`](TOOLCHAIN.md) | 工具链与依赖边界 |
| [`EXTENSION.md`](EXTENSION.md) | 扩展点（自己的学校 / library.json） |
| [`EXTERNAL-SOURCES.md`](EXTERNAL-SOURCES.md) | 外部数据源（`cxa info` 的来源） |
| [`ROADMAP.md`](ROADMAP.md) | 迭代路线与候选矩阵 |
| [`SKILL-EVAL.md`](SKILL-EVAL.md) / [`PEER-INSIGHTS.md`](PEER-INSIGHTS.md) | 技能评估 / 同行洞察 |

---

## 八、其余文档（索引补全 · 2026-12-02）

> 上面七节是「按你想知道什么」的主路径。下面是**剩下的全部文档**，
> 按用途分组补进索引——此前有 22 份文档在索引里找不到，陌生人只能靠翻目录。

### 上手与状态

| 文档 | 一句话 |
|---|---|
| [`AI-START-HERE.md`](AI-START-HERE.md) | **给 AI 的第一站**：它能做什么、怎么调 |
| [`AI-安装引导.md`](AI-安装引导.md) | 给 AI 照着装的步骤（含**必须带版本号**的坑） |
| [`STATUS-SNAPSHOT.md`](STATUS-SNAPSHOT.md) | 某一时刻的整体状态快照（会过期，看日期） |
| [`BACKLOG.md`](BACKLOG.md) | 欠账清单（唯一真源） |

### 产品与需求

| 文档 | 一句话 |
|---|---|
| [`FEATURE-MATRIX.md`](FEATURE-MATRIX.md) | 功能矩阵：已做 / 半做 / 没做 |
| [`FEATURE-IDEAS.md`](FEATURE-IDEAS.md) | 候选想法（未排期） |
| [`STUDENT-VOICES.md`](STUDENT-VOICES.md) | 学生真实诉求汇总 |
| [`COMPETITORS-2026-12.md`](COMPETITORS-2026-12.md) | 竞品对照（2026-12 口径） |
| [`COMMAND-COVERAGE-2026-12.md`](COMMAND-COVERAGE-2026-12.md) | 命令覆盖度盘点 |
| [`ROADMAP-STUDENT-COVERAGE-2026-12.md`](ROADMAP-STUDENT-COVERAGE-2026-12.md) | 面向学生的覆盖路线 |
| [`GOAL-AUDIT.md`](GOAL-AUDIT.md) | 目标与现状的差距审计 |

### 交付与验证记录

| 文档 | 一句话 |
|---|---|
| [`LIVE-VERIFIED-2026-12-01.md`](LIVE-VERIFIED-2026-12-01.md) | 真账号跑通的实测记录 |
| [`COURSE-COMPLETE-20261201.md`](COURSE-COMPLETE-20261201.md) | 一次完整课程的实测 |
| [`DELIVERY-2026-12-01.md`](DELIVERY-2026-12-01.md) | 某次交付的清单与结论 |
| [`DISCUSS-SCAN-RESULT.md`](DISCUSS-SCAN-RESULT.md) | 一次扫描/讨论的结果 |
| [`RELEASE-NOTES-0.23.0.md`](RELEASE-NOTES-0.23.0.md) | 0.23.0 的发布说明 |

### 排错与策略

| 文档 | 一句话 |
|---|---|
| [`TROUBLESHOOTING.md`](TROUBLESHOOTING.md) | **遇到问题先看这份** |
| [`LOCAL-BROWSER-POLICY.md`](LOCAL-BROWSER-POLICY.md) | 只用本机真实浏览器：为什么、怎么判 |
| [`WORKID-ENTRY.md`](WORKID-ENTRY.md) | 知识点/workid 的入口规则 |
| [`MULTI-VIDEO.md`](MULTI-VIDEO.md) | 一门课多个视频时的处理 |

### 历史快照（不再更新，别照抄）

| 文档 | 一句话 |
|---|---|
| [`HANDOFF.md`](HANDOFF.md) | 0.22.55 的交接快照（冻结；不进包） |
| [`MARKET-WATCH-2025-12.md`](MARKET-WATCH-2025-12.md) | 2025-12 的市场观察（一年前，结论可能已变） |
---

**维护约定**：同一事实只写在**一份**文档里，其他文档引用它（`[名字](文件.md)`）。
2026-11-29 的教训：评教结论曾同时写在 `LIVE-COVERAGE` 与 `ITERATION-REPORT`，结论被推翻后两份都过期。
