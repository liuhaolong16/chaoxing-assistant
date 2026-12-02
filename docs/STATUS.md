# 项目状态 · 2026-12-02（0.23.7）

> 一页看清：能干什么、验到什么程度、什么没做、哪件事等你拍板。

## 一、数字（都可复核）

| 项 | 值 | 复核方式 |
|---|---|---|
| CLI 命令 | **46** | `node src/cli.mjs` / `manifest.json` |
| MCP 工具 | **29** | `scripts/selftest.mjs` 第 5 项 |
| 单元测试 | **878 条** | `npm test` |
| 自检 | **29 项** | `npm run selftest` |
| 测试覆盖率 | **72.45% 行 / 81.86% 分支 / 87.33% 函数**（0.12 时实测，**此后未复测**） | `node --test --experimental-test-coverage test/*.test.mjs` |

> **低覆盖集中在「网络 / 浏览器 / 安装」类，是有意为之**，不是漏测：
> `today.mjs` 18%（要真实课表/作业页）、`quiz-flow.mjs` 15%（要真实做题页）、`login.mjs` 28%（要扫码登录）、
> `install-remind.mjs` 35%（注册计划任务有副作用）、`cli.mjs` 14%（命令分发层，逻辑在 `api/*` 里已被覆盖）。
> 给这些写单测只能靠 mock 造页面，**测的是 mock 不是平台**——所以宁可留低覆盖，也不产假测试。
| 版本 | 0.23.7 | `package.json` |

## 二、验证链（什么时候跑哪个）

| 命令 | 查什么 | 耗时 | 什么时候跑 |
|---|---|---|---|
| `npm test` | 878 条单测 | ~30s | 每次改动 |
| `npm run selftest` | 29 项（语法/单测/密钥/命令表/MCP/文档/路径/交付层/**USAGE 参数接线**） | ~40s | 每次提交前 |
| `npm run smoke` | 6 个高频命令的**关键段齐全**（专治「跑通但缺段」） | ~45s | 改了命令输出后 |
| `npm run live:matrix` | 21 条只读命令真跑 + 形态校验 | ~3.5min | 改了 API 层 |
| `npm run json:contract` | 21 条 `--json` 输出合法 | ~3.5min | 改了 `--json` |
| `npm run mcp:contract` | 18 个只读 MCP 工具契约 | ~3min | 改了 MCP |
| **`npm run verify`** | 上面四项合并 + 写 `docs/VERIFY-STATUS.json` 凭证 | **~10.5min** | 交付/发版前 |
| **`npm run verify:all`** | **CI 的全部判据**（自检 / 断链 / 本地路径 / 分层 / 文档参数 / 打包 / 陌生人安装 / 双入口对账 / help 不执行动作 …）。**步骤清单以 `npm run verify:all -- --list` 为准**（不在文档里抄一份） | ~45s | **推送前 / 发版前** |

**凭证**：重的四项（命令矩阵 / JSON 契约 / MCP 契约 / 输出完整性）跑完会写 `docs/VERIFY-STATUS.json`，**里面记着那次的 commit 与时间**——要看「最近一次」就读那个文件，不要在这张表里看。
（凭证只代表跑的时刻；之后再有提交就过期，发版前重跑一次 `verify`。）

## 三、能跑通的功能（按场景）

- **今天**：`today`（课表+考试+作业+可选签到/站内信）、`brief`（简报：课表+作业+未来 7 天）、`plan`（14/30 天计划+空闲+作业）
- **作业**：`work`（单课）/ `work --all`（跨课，区分「待做」与「待批阅」）、`--ics` 导日历
- **考试**：`exams` / `exams --all`（历史）、`examlist`（课程考试）、`--ics` 导日历
- **成绩**：`score` / `score --all`（跨课，**不编绩点**）
- **提醒**：`remind`（窗口内事件、幂等、推送/ICS）+ 计划任务 `cxa-remind`（已装，工作日 07:00 起每 30 分钟）
- **课程内容**：`chapters`（165 个知识点）、`play`（真实播放；被踢/被切断自动断点续播，被赶到登录页会用本地账号密码重登一次再续播）、`materials`（资料/搜索/下载）、`pan`（云盘）
- **登录**：`auth login`（交互式扫码/手动，默认、不存密码）、`auth keepalive`（只读保活，可挂计划任务）、`auth save` + `auth autologin`（可选：账号密码 DPAPI 加密存本机，30 分钟冷却，遇验证码/双因素/SSO 停手）、`auth forget`（删密码）
- **备考**：`exam`（备考档案，由 `buildDossier` 生成）、`quiz`、`digest`（课件→复习手册）
- **校园**：`notices`（通知）、`inbox`（站内信）、`pbl`、`schedule`（课表/导出）
- **资讯**：`info`（四六级/考研/考公）
- **诊断**：`doctor`（**6 项；`--full` 加 1 项 `today` 共 7 项**）、`check`（**5 项；带 `--cid/--clz` 时多一项 `target` 共 6 项**，跳过会写明理由）、`audit`（文档一致性）、`feedback`（标记用得对/错，写本机 `usage.jsonl`，**不上报不联网**）、`heal`（自愈**预演**，默认不碰文件）

## 四、没做的（完整清单见 [`NOT-DONE.md`](NOT-DONE.md)）

三类：**等数据**（讨论/PBL/小组/笔记/通讯录——页面通、无数据）· **边界外**（代签/代刷/代答/代评教，都有 `boundaries[]` id）· **范围外**（智慧树/论文检测/教务，用户明确要求才考虑）。

## 五、等你拍板的两件事

1. **要不要推远端？** 当前本地 `main` 领先远端 **93 个提交**（2026-11-29 `git rev-list --count origin/main..HEAD` 实测；从 `df3bf6f` 起的能力都在本地）。推仓库属持久副作用，**等你点头**。
2. **提醒链要不要扩到「全天」？** 现在计划任务是**工作日 07:00–19:30，每 30 分钟一次**（窗口 70 分钟）。扩到 `--all-days` / 提高频率会改计划任务（持久副作用），也取决于你想什么时候被打扰。

## 六、怎么读这个仓库

- **[docs/README.md](README.md)** —— 30 份文档的导航索引（按「你想知道什么」分六组）
- **[ITERATION-REPORT.md](ITERATION-REPORT.md)** —— 迭代全过程与修复清单
- **[LIVE-COVERAGE.md](LIVE-COVERAGE.md)** —— 所有探针结论（含否定结论）
