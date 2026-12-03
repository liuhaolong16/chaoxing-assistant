# 一页看全：超星小助手 · 2026-12-03 收尾快照

> 用途：你问的那 9 件事，逐条对应「做了什么 + 证据在哪」。
> 版本 **0.24.5** · 自检 **29 项** · 已验证链路见 `npm run verify:all -- --list` · 发布包 dist/release/0.24.5/
> 0.24.5 加的是扩展磁盘版本自探测 + 无视频时自动 reload：扩展 0.3.7，详见 `CHANGELOG.md` 与 `docs/EXTENSION.md`。
## 一、你点名的四项

| 你的要求 | 现状 | 证据 |
|---|---|---|
| **静音选项** | 已做（默认静音，接线到 `--sound` 反向开关） | `cxa agent` 输出里 `已选课：… · 静音` |
| **登录方式二选一**（存密码 / 自己扫码） | 已做（密码走本机 DPAPI 加密） | `cxa agent` 输出 `登录方式：扫码`；客户端有 `rbPwd`/`rbScan` 二选一 |
| **exe 与脚本信息回传 AI** | 已做（本地事件队列 + 可选 webhook + 客户端 `/status`） | `cxa agent` 可读版本/pid/端口/已选课；`launcher-events.jsonl` |
| **AI 能不能收到** | 能：MCP 29 工具 + `cxa agent --json`（含 `pushCli`/`pushApi` 自描述） | `cx_launcher` / `cx_push` 真调通（R77） |

## 二、迭代完善（这几轮做了什么）

- 版本走到 **0.24.0**（0.22.x 那条线之后接着做的，逐版变更见 `CHANGELOG.md`）
- 0.23.7 补分发侧推送装载：README-FIRST / INSTALL 加手机提醒段，新增 `AI-START-HERE.md`，
  `AI-安装引导.md` 与 `SKILL.md` 加「选通道 → 配 token → test → 装调度」决策树
- 新增能力：**笔记**（`cxa notes` + MCP `cx_notes`）、**进度心跳**、**首启引导**、**端口范围补齐**
- 修掉的真实缺陷：候选端口少探 3 个、打包版本门假绿、个人信息 11 处泄漏、SKILL 副本陈旧

## 三、「没跑过的链路全部跑一遍」（条数见下表的行数，别在标题里抄一份）

平台数据类：`score` / `work` / `examlist` / `inbox` / `stats` / `today` / `pbl` / `dash` / `signin` / `notes`
本地功能类：`wrongs` / `library` / `feedback` / `doctor` / `audit`
播放类：`play --dry-run`（演练）、`watch status`
客户端类：`agent` / 发布包端到端（装→跑→`/status` 报版本→清理）

明细见 `docs/LIVE-VERIFIED-2026-12-01.md`（且已被 `live-matrix` 判据盯着，命令改名会红）。

**仍未真跑**：`cxa play` 真播放（会改平台学习记录，等你点头）。

## 四、竞品与文献（网上找的）

| 类 | 代表 | 它们的问题 |
|---|---|---|
| 破解派 | [qcxs/chaoxing](https://github.com/qcxs/chaoxing) | 拖进度条 / 考试切屏 / 多签 —— 全是绕过限制 |
| 自动化派 | [sweetcornna/university-helper](https://github.com/sweetcornna/university-helper) | 5 种代签到 + 8 源题库代答 |
| 通用学生 App | My Study Life / 课程精灵 / 准点课表 | **要用户自己录** |

学生诉求的媒体共识（[新浪财经 2025-12-09](https://finance.sina.cn/2025-12-09/detail-inhafmix1226488.d.html)）：**校园 App 太多要瘦身**。

→ 我们走第四条：**不新增管理动作，从学习通自动读**（`today`/`work`/`remind` 不用手填）。

## 五、学习通还有什么没开放（三态，不混）

- **已接 26 项**（`docs/FEATURE-MATRIX.md`）
- **没接 8 项**：代签 5 种 / 题库代答 / 破解类 → **不做**；课堂活动 / 课程评价 / 小组 / 通讯录 → 暂未做（前两者该课无入口，后两者页面数据为空）
- **未探测**：0 个（直播已查明）

## 六、还剩什么（2026-12-01 22:35 复核）

1. ~~上传~~ **已完成**：GitHub Release `v0.22.55` 已发，4 个资产；两个产物的 digest 与本地
   `SHA256SUMS.txt`、与本地文件实算 SHA256 **逐字一致**（zip `3e2646d0…`、exe `60e45abd…`）
2. ~~装一次~~ **已完成**：客户端已装 **0.22.55**（`Launcher.exe` 2026-12-01 21:37:24 /
   `BUILD-INFO.json` 21:37:22，时间戳自洽 ≠ 假升级）；`cxa agent` 报 0.22.55、pid 在线
3. **仍需要你点头的两件**：
   - `cxa play` **真播**：本账号已无「视频待办」（171/173），要验只能等新课或对已完成点跑
   - 签到提醒（需常驻/定时 = 持久副作用，`scripts/install-remind.mjs` 是唯一入口）

## 七、顺带看到的实况

`cxa watch status` 显示另一门课 **平台进度 51/117**、队列 8 个知识点、守护已停 19.8 小时。
说明这套播放链路**历史上真跑过**，不是纸面功能。


