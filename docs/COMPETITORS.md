# 竞品与开源项目调研 · 2026-11-29

> 目的：目标要求「去开源仓库与网上找资料、竞品、相关技能插件」。
> **来源限制（如实标注）**：本轮 `web_search` 可用，但 `web_fetch` 对 github.com 被本机网络策略拒绝
> （解析到非公网 IP），所以**只能依据搜索返回的摘要**，未逐篇读 README。下面的功能描述来自摘要，**未经二次核实**。

## 一、找到的 12 个相关项目

> **2026-11-29 补充（第 98 轮）**：又搜到 5 个新项目，其中 **2 个是 DSH 插件**（与本项目同形态）。
> 同样是**摘要级**（未逐篇读 README，见上方的来源限制）。

| 项目 | 形态 | 摘要里的核心功能 | 来源 |
|---|---|---|---|
| `xuexitong_addon` | 浏览器脚本 / 插件 | 学习通全能助手：**自动抓取、导出题库、自动答题** | [GitHub](https://github.com/dongfang281127/xuexitong_addon) |
| `QwQBiG/dsh-chaoxing` | **DSH 插件** | 读整份作业 → AI 答 → 填选项/填空 → **永不提交**（stops before Submit） | [GitHub](https://github.com/QwQBiG/dsh-chaoxing) |
| `weichen704/dsh-chaoxing-assistant` | **DSH 插件** | 真实 Edge/CDP、视频与文档任务、测验/作业、侧栏面板；**遇人验证就停**、**不交空白卷** | [GitHub](https://github.com/weichen704/dsh-chaoxing-assistant) |
| `pang-qin/chaoxing-toolkit` | 全自动刷课 | 任务点自动跳转、视频静音播放、**测验/作业/考试自动答题**、自建题库 + DeepSeek 解题 | [GitHub](https://github.com/pang-qin/chaoxing-toolkit) |
| `wjrmnc/chaoxing-auto-study` | 自动刷课 | 视频播放计时 + **AI 自动答题** | [GitHub](https://github.com/wjrmnc/chaoxing-auto-study) |
| `Kerxs/XueXiTong-Plus` | Windows 桌面客户端 | 基于 `Samueli924/chaoxing`（GPL-3.0） | [GitHub](https://github.com/Kerxs/XueXiTong-Plus) |
| `chaoxing-script-ai` | 脚本猫（Tampermonkey 系） | 自动化刷课答题，接 OpenAI 兼容接口，把付费题库改成自建 API 答题 | [GitHub](https://github.com/kukuqi666/chaoxing-script-ai) |
| `chaoxing-sign-app` | Electron + Capacitor | 全平台**签到**工具 | [AtomGit](https://atomgit.com/gh_mirrors/chao/chaoxing-sign-app) |
| `university-helper` | FastAPI + React + Postgres | **学习通签到与课程任务 + 智慧树扫码/密码登录刷课**；后端异步执行、关网页不中断；多租户；Docker 一键部署 | [GitHub](https://github.com/sweetcornna/university-helper) |
| `nonebot-adapter-chaoxing` | NoneBot 适配器 | 把学习通接进 QQ 机器人 | [PyPI](https://pypi.org/project/nonebot-adapter-chaoxing/) |
| 学习通全能助手（Firefox 扩展） | 浏览器扩展 | 自动抓取、导出题库、自动答题 | [Firefox Add-ons](https://addons.mozilla.org/zh-CN/firefox/addon/%e5%ad%a6%e4%b9%a0%e9%80%9a%e5%85%a8%e8%83%bd%e5%8a%a9%e6%89%8b/) |
| `flutter_chaoxing` | Flutter 库 | 类型化的学习通 API 绑定 | [pub.dev](https://pub.dev/api/packages/flutter_chaoxing) |

## 二、它们的共同点

**几乎全部集中在三类「代替人操作」的功能**：
1. **签到**（chaoxing-sign-app、university-helper）——自动或半自动签到；
2. **刷课**（chaoxing-script-ai、university-helper）——自动播完任务点；
3. **答题 / 题库**（xuexitong_addon、chaoxing-script-ai、Firefox 全能助手）——导出题库、接 AI 代答。

## 二·五、同形态竞品的边界选择（2026-11-29 补充，直接关系到我们的 P0-1）

两个 **DSH 插件**（与我们同形态）在「提交」与「人验证」上的默认选择值得并列出来：

| 项目 | 对「提交」的默认 | 对「人验证」的默认 |
|---|---|---|
| `QwQBiG/dsh-chaoxing` | **永不提交**（填完就停，等人来交） | — |
| `weichen704/dsh-chaoxing-assistant` | 不交空白卷 | **遇到人验证就停** |

**为什么记这个**：这两条都是「**把不提交 / 不绕验证做成默认**」，而不是「默认开、留个开关关」。

对照我们现在的 `quiz --submit`（有 `--yes` 确认，但能力存在）与 `auto-play-cdp` 的 **OCR 默认开**——
**同形态竞品的默认选择比我们更保守**。这为 [`BOUNDARY-CONFLICT.md`](BOUNDARY-CONFLICT.md) 的 **B 方案（保留能力但默认关）** 提供了外部参照，**不代替用户裁决**。

## 三、我们的定位与边界（有意不同）

本项目**主动不做**上面三类里的「代替人」部分，这是已写进 `manifest.json` 的边界，不是遗漏：

| 能力 | 竞品 | 我们 | 原因 |
|---|---|---|---|
| 签到 | 自动签到 | **只读状态 + 挂机提醒 + 推送**（不代签） | 签到是教师在场的真实性验证，代签等于作弊 |
| 刷课 | 脚本自动刷 | **后台播放 `cxa play`**（真实播放，平台侧记账） | 不伪造任务点，只把「开着播」自动化 |
| 答题 | 导出题库 + AI 代答 | **做题页只读 + 不代做作业/代考** | 代答 = 学术不端 |
| 题库导出 | 有 | 无 | 与代答同源，不提供 |

**我们的差异化在哪**（这些竞品都没做或做得很浅）：
- **只读聚合**：今日一屏（课表 + 作业 + 考试 + 签到 + 站内信）；
- **证据分级备考档案**：作业章节 5 分 / 教案 6 分 / 习题 4 分 / 普通课件 2 分（`cxa exam`）；
- **日历导出**：课表 / 作业截止 / 考试时间进手机日历，**离线也响**；
- **跨课汇总**：`--all` 一次看所有课的待办与成绩；
- **MCP 20 工具**：任何 AI 客户端（Claude Code / Cursor / WorkBuddy）可直接调；
- **可分发**：零依赖 + 一条命令装（竞品多为 Docker / 多租户服务端，个人用偏重）。

## 四、可借鉴但不照抄的点

| 竞品做法 | 是否值得借鉴 | 判断 |
|---|---|---|
| `flutter_chaoxing` 的类型化 API 绑定 | 我们已有 `src/api/*.mjs` 分层 + `manifest.json` 契约，方向一致 | 不搬（形态不同） |
| `university-helper` 的「关网页不中断」（后端异步） | CLI 本身就是前台进程，天然具备 | 无需 |
| `university-helper` 支持**智慧树** | 超出「超星学习通」范围 | 不做 |
| `nonebot-adapter-chaoxing` 接入 QQ 机器人 | 与我们的 MCP 入口重叠（都是「让别的 AI 调我们」） | MCP 已覆盖 |
| 多租户 / Docker 一键部署 | 个人工具用不到 | 不做 |

## 五、结论

1. 开源生态里学习通工具的主流形态是**浏览器脚本 / 移动端签到 App / 服务端多租户平台**，功能集中在签到、刷课、答题；
2. 我们选择的是**另一条路**：把「信息整理 + 学习辅助 + 可被 AI 调用」做深，**不碰代签/代答/伪造任务点**；
3. 本轮调研**没有发现「我们缺了某个正当功能」**——竞品多出来的能力恰好都在我们的禁止边界内；
4. 来源限制已如实标注（github.com 不可达，只用摘要）；若要逐条核实功能，需先解决本机对 github.com 的解析问题。
