# 超星学习通小助手

> 把学习通里的「上课、考试、作业、课件、通知」整理出来，后台播放过任务点（**真实播放，不是刷课**），说一句「我要考试了」就出一份备考档案。
>
> 命令行 `cxa`（旧别名 `cxstudy`）· 也可作为 MCP server 被任何 AI 客户端调用。
>
> **授权**：个人自用免费；对外分发、机构部署、商业售卖、SaaS、白标/OEM 需作者书面授权。见 [`COMMERCIAL.md`](COMMERCIAL.md)。

---

## 版本与授权

| 版本 | 适合谁 | 费用 | 分发 / 商用 |
|---|---|---|---|
| 个人版 | 学生本人自用 | 免费 | 不可对外分发、不可商用 |
| 商业分发版 | 向客户/用户提供安装包或下载 | 按范围报价 | 需书面授权 + 授权编号 |
| 机构/白标版 | 机构内部、OEM、SaaS | 定制报价 | 需书面授权 + 保留署名 |

0.23.3 及之前以 MIT 发布的副本继续适用 MIT；0.23.4 起适用新的授权条款。

---

## ⚠️ 必须跑在你自己的电脑上

`cxa` 驱动的是**你本人电脑上的 Chrome/Edge**（临时 profile + CDP），它不会用任何云端内置浏览器。所以：

| 运行位置 | 支持 | 说明 |
|---|---|---|
| 桌面端客户端 · 本机执行端 | ✅ | 能起你本机 Chrome，cookie、扩展、设备环境都是真的 |
| 你自己电脑的终端（cmd/PowerShell） | ✅ | 最稳，登录态留在本机 |
| 手机 App | ❌ | 没有本机执行能力，只会在云端窗口里跑 |
| 网页版 / 云端虚拟桌面 | ❌ | 沙箱浏览器一回收，扩展和登录态全丢 |

判断方法：浏览器出现在**你自己任务栏**里＝本地；开在一个独立远程窗口里＝云端。

云环境里 `cxa play` 会在启动浏览器前直接报错拒绝（`DOUBAO_SANDBOX_TYPE` 非 `Local` 即判云），
`scripts/install-extension.ps1` 也会拒绝安装并提示"去你自己电脑上跑"。确实要在受控云端调试时，
才用 `CXA_ALLOW_CLOUD=1` 显式放行。

想知道自己现在在哪台机器上，先跑一行自检：

```powershell
.\scripts\check-env.ps1     # 退出码 0=本机可用 / 3=云端沙箱 / 4=本机但没装 Chrome
```

它会打印"系统 / 沙箱标记 / 浏览器 / 判定"四行，并在判定为云端时直接给出改法。

---

## 30 秒开始

**最省事的一条路**：去 [Releases](https://github.com/liuhaolong16/chaoxing-assistant/releases) 下载
`cxstudy-setup-<版本>.exe`，双击装完比走命令行少一半步骤（装完桌面会有 `Launcher.exe`）。

想用命令行的话（三行，Windows / macOS / Linux 都一样）：

```bash
git clone https://github.com/liuhaolong16/chaoxing-assistant.git
cd chaoxing-assistant
node src/cli.mjs setup        # 环境 → 登录 → 验证 →（可选）提醒/推送
```

> **注意 `main` 是开发线**，可能落后于最新发布。装完先看一眼版本：
> `node src/cli.mjs --version`。想跟发布版一致，就在 Releases 页面照版本号检出，
> 例如 `git fetch --tags && git checkout v0.23.8`（把版本号换成页面上最新的那个）。

登录后立刻能用的最主要功能是**后台播放过任务点**（真实播放，不是刷课）：

```bash
node src/cli.mjs courses                              # 拿 cid / clz
node src/cli.mjs play --cid <id> --clz <id>            # 默认 1x、后台 headless（屏幕看不见）；加 --rate 2 提速，加 --headed 把窗口显示出来
```

**新人只需读 [QUICKSTART.md](QUICKSTART.md)（70 行内）**；**完全不想碰命令行的人读 [docs/新手三步.md](docs/新手三步.md)**（双击装 → 窗口里点登录 → 装一次扩展，全程不开黑窗口）；提醒/推送都是可选项，不要也能用。
细节按需查：[命令手册](dsh/skills/cxstudy/SKILL.md) · [能力边界](AGENT-CONTRACT.md) · [提醒两条路](docs/REMIND-DELIVERY.md)

> **必须在本机跑**：`play` / `auth login` 用的是**你电脑上的 Chrome/Edge**，不用云端虚拟桌面。
> 在云/沙箱里执行会直接报错并让你切回本机——云桌面会被回收，播到一半断了还找不到原因。
> 规则与判断依据见 [`docs/LOCAL-BROWSER-POLICY.md`](docs/LOCAL-BROWSER-POLICY.md)。

---

## 它能做什么

| 想做的事 | 一句话 | 命令 |
|---|---|---|
| 看今天上什么课 | 几点、哪间教室、哪个老师，还有空闲时段 | `cxa schedule --today` |
| 到点提醒上课 | 导进手机日历，提前 20 分钟响，**离线也响** | `cxa schedule --ics <目录>` |
| 安排复习时间 | 未来 N 天的课 + 考试 + 各段空闲 | `cxa plan` |
| 备考一门课 | 课件按章归组 + 作业/课件证据分级 + 考试倒计时 + 老师通知，合成一份档案 | `cxa exam --course <名>` |
| 找课件 | 递归搜、批量下载；**存下来用资料区原名**（标题没扩展名时按 Content-Type 补 `.pdf/.pptx…`，同名不覆盖，加「 (2)」） | `cxa materials --find <词> [--download <目录>]` |
| 看考试安排 | 未结束的考试、倒计时 | `cxa exams` |
| 看作业 | 通知里的作业入口，每条都带可直接打开的链接 | `cxa notices --work` |
| 看老师通知 | 未读、按课程分 | `cxa notices` |
| 后台播放过任务点 | 真实播放视频任务点（不是刷课） | `cxa play` |
| 让 AI 帮你干 | 29 个 MCP 工具，或把简报粘给手机 AI | `cxa mcp` / `cxa brief` |
| 推到手机 | 企业微信 / 飞书 / 钉钉 / Server酱 / PushPlus | `cxa notify brief` |
| 查升学资讯 | 四六级 / 计算机等级 / 考研 / 考公 的官方入口与一般规律 | `cxa info cet` |
| 加自己学校的源 | 给模板 + 提示词，让**你的 AI** 去拆解并复刻 | `cxa info sources` |
| 看云盘 | 根目录列表（需浏览器，约 8 秒） | `cxa pan` |
| 看今天要做什么 | 今天课表 + 最近考试 + 待办/作业（给 id 还能查签到）；`--urgent` 额外算**还剩几小时**（只列「待做」，逾期与 24h 内会标出来） | `cxa today [--urgent]` |
| 看全部课程 | 每门课的 id / 名称 / 老师 | `cxa courses` |
| 看某门课进度 | 已完成任务点（如 2/117）+ 每章完成状态 | `cxa chapters --cid <id> --clz <id>` |
| 全部课进度一屏 | 每门课「已完成任务点 x/y」，**剩余多的排前面**；读不到的课单列原因（默认扫 20 门，约 2-4 秒/门） | `cxa dash [--limit 20] [--all]` |
| 错题本（复习用） | 记下做错的题 → `due` 说今天该看哪几道（1/3/7/15/30 天）；`review` 记结果 | `cxa wrongs add\|due\|list\|review\|stats` |
| 课件里抽题 → Excel | 从 `_text` 目录抽题成复习骨架；`--csv <文件>` 导成 Excel/WPS 能直接打开的表（带 BOM 不乱码，选项合并成一列） | `cxa digest --dir <_text> [--csv 题库.csv]` |
| 看进度统计 | 排名、讨论数、学习天数、学习次数 | `cxa stats --cid <id> --clz <id>` |
| 看作业（含分数） | 状态（待做/待批阅/已完成/已过期）+ 分数 + 截止 | `cxa work --cid <id> --clz <id>` |
| 跨课看作业 | 一次列出所有课的待处理作业 | `cxa work --all` |
| 看考试（含分数） | 状态 / 时间 / 分数 | `cxa examlist --cid <id> --clz <id>` |
| 跨课看考试 | 一次列出所有课的待处理考试 | `cxa examlist --all` |
| 看成绩 | 作业分+考试分汇总（平均/最高/最低，不编绩点）；加 `--csv <目录>` 导一份表格 | `cxa score --all` |
| 看分组任务(PBL) | 有没有小组任务（无数据时如实说「暂无任务」） | `cxa pbl --cid <id> --clz <id>` |
| 看签到/课堂活动 | 进行中 + 已结束；`--watch` 挂机、`--push` 有新活动推手机；`--next` 按课表算今天哪些时段值得查（不开浏览器）；`--watch --windowed` 只在这些时段里查 | `cxa signin --cid <id> --clz <id> [--watch]` / `cxa signin --next` |
| 作业截止进手机日历 | 每条截止前 24h 提醒（单课或跨课） | `cxa work --ics <目录>` |
| 考试时间进手机日历 | 每场开始前 1h 提醒（单课或跨课） | `cxa examlist --ics <目录>` |
| 自检 | 登录/课程/章节/统计/签到 各跑一次真实请求 | `cxa doctor` |
| 交卷留底（防崩） | 提交前自动把「答案 + 入口」存本地 → 崩了用 `--answers <留底>` 重放，不用重想 | `cxa quiz --submit ... --yes`（留底自动） |

> **表里是常用场景，不是全部命令**：完整清单看 `cxa --help` 与 `dsh/skills/cxstudy/SKILL.md`（这两处由代码生成，不会漂）。表里没出现、但常被问到的有：`setup`（环境+登录向导）、`remind`（提醒）、`inbox`（站内信）、`ai-card`（把「该跟 AI 说什么」打出来）、`mcp-config`（接入 AI 客户端的 JSON）、`audit`（文档一致性）、`heal`（自愈预演）、`library`（学校数据源）。

**46 个命令，29 个 MCP 工具，915 条单测，29 项自检。**

> **拉不下 GitHub？**（没有加速工具 / 公司网络 / 只想要个 zip）
> 看 [`docs/INSTALL-WITHOUT-GH.md`](docs/INSTALL-WITHOUT-GH.md) —— 三条路：离线包 / 镜像站 / jsDelivr 单文件。
> 有仓库的人跑 `node scripts/make-offline-zip.mjs` 能打一个 **约 2.44 MB** 的离线包传给别人；
> 跑 `node scripts/mirror-push.mjs --to <镜像地址>` 能推一份到 Gitee/GitCode。

---

## 安装

```bash
# 方式 A：全局装（推荐）
# 装「某个已发布的版本」而不是默认分支（默认分支可能落后）：
npm install -g github:liuhaolong16/chaoxing-assistant#v0.24.5

# 方式 B：clone 后直接用
git clone https://github.com/liuhaolong16/chaoxing-assistant.git
cd chaoxing-assistant
node src/cli.mjs      # 等价于 cxa

# 方式 C：Windows 一键
install.cmd
```

**要求**：Node >= 22。Windows / macOS / Linux 都行。路径里有空格也没问题（实测 `D:\my project\...`）。

---

## 桌面客户端：「超星小助手」

两种形态，**同一个引擎**（界面点「开始挂课」调的就是 `watch start`，和 AI 调用的是同一份 CLI、同一个守护）：

| 文件 | 怎么用 |
|---|---|
| `cxstudy-setup-<ver>.exe` | 双击 → 点「开始安装」→ 桌面/开始菜单出现「超星小助手」 |
| `cxstudy-launcher-<ver>.zip` | 便携版，解压双击 `Launcher.exe` |
| `chaoxing-assistant-<ver>-windows.zip` | **普通 Windows 一键包**：里面只有 `cxstudy-setup-<ver>.exe` + 说明，双击安装 |
| `chaoxing-assistant-<ver>-offline.zip` | **源码/CLI 包**，给 AI / 开发者 / macOS / Linux；不含 exe |

- 图标/名称：窗口、任务栏、桌面快捷方式统一叫「超星小助手」，自带书本+播放键图标（`launcher/assets/app.ico`）。
- 登录二选一：扫码（拉起浏览器用学习通 App 扫）或保存账号密码（密码只走 stdin，引擎用 DPAPI 加密存本机）。
- 静音默认开：后台挂课不出声，取消勾选才给引擎传 `--sound`。
- 给 AI 的回传：`%LOCALAPPDATA%\cxstudy\launcher-report.json`，另开只读接口 `http://127.0.0.1:8799/status` 与 `/log`。
- 回传通道（分发版默认可用）：
  - `launcher-events.jsonl`：动作/状态一变就追加一行，AI 直接 tail 即可，不依赖定时任务、不依赖某台机器的会话。
  - Webhook：功能中心「回传」页填地址才开启；每条事件 POST 一次 JSON，5 秒超时、不重试、不阻塞 UI；地址只存本机 `launcher.json`，不内置、不进报告。
  - **AI 可以自己配，不用人点界面**：`cxa push set <url>` / `cxa push off` / `cxa push test`，或 MCP 工具 `cx_push`（status/set/off/test）；客户端在线时立即生效，没开就写配置文件、下次启动生效。
- 固定入口：`cxa agent --json` 看现状（版本/pid/已选课/播放进度/cli/node/事件路径/推送主机），MCP 工具 `cx_launcher` 同源。

```bash
# 静默安装（AI 可驱动）；默认探测 D 盘 → E 盘，装到 <盘>:\DeepSeek\cxstudy-app
cxstudy-setup-<ver>.exe --silent --dest D:\某个目录
```

界面里用「课程」下拉点名选课（自动带 cid/clz/cpi），倍速、达标比例 → 点「开始挂课」；每 3 秒读 `state.json` 显示状态、PID、当前章节、完成/跳过/失败数。

**自己出包**：

```bash
node scripts/fix-cs-bom.mjs      # 改过 launcher/*.cs 后补 BOM
node scripts/build-launcher.mjs  # 出 zip + exe，自带 5 道产物门
```

细节（编译参数、产物门、踩过的坑）见 [`launcher/README.md`](launcher/README.md)。

> exe 没有代码签名，首次运行 Windows 会弹 SmartScreen —— 点「更多信息 → 仍要运行」。
> 默认装 D 盘；要装 C 盘必须显式 `--allow-c-drive`（本机规则：字节只落 D/E）。

---

## 第一次用：三步

```bash
cxa auth login      # ① 会开一个有头浏览器，你手动登录，cookie 落盘
cxa auth status     # ② 确认会话可用
cxa courses         # ③ 看看有哪些课
```

cookie 存在配置目录，**不会上传任何地方**：

| 平台 | 位置 |
|---|---|
| 默认 | `~/.cxstudy-toolkit/cookies.json` |
| 自定义 | 设环境变量 `CXA_HOME` 指到别处 |

### 登录两条线，自选

| 方式 | 命令 | 说明 |
|---|---|---|
| 扫码 / 手动（默认） | `cxa auth login` | 开浏览器你自己登，脚本只抄 cookie。**不存密码**，任何系统都能用 |
| 账号密码（可选） | `cxa auth save --user <账号>` | 密码走 stdin 或终端提示，**DPAPI 加密只存本机**；之后失效可自动重登 |

`auth save` 的用途是「中途被踢能自己爬回来」：`cxa play` 发现被赶到登录页时，会用本地保存的账号密码重登一次再续播（30 分钟冷却）；遇图形验证码、双因素、学校统一认证（SSO）一律停手，不会硬试。不想自动重登就加 `--no-relogin`，想撤销密码就 `cxa auth forget`。

```bash
echo "你的密码" | cxa auth save --user 138xxxxxxxx   # 管道喂，别写在命令历史里
cxa auth credential                                  # 看存了哪个号（只显示掩码）
cxa auth autologin                                   # 手动触发一次重登（有冷却）
```

---

## 最常用的一条：导手机日历

```bash
cxa schedule --ics D:\我的日历
```

生成本学期全部课程事件，**每个事件带提前 20 分钟提醒**。把 `.ics` 发到手机，日历 App 里「从文件导入」。

> **为什么这个最重要**：它是唯一**离线也会响**的提醒。手机 AI 的定时任务要电脑开机，`.ics` 不需要。

```bash
cxa schedule --ics D:\我的日历 --alarm 30    # 改成提前 30 分钟
cxa schedule --ics D:\我的日历 --no-alarm    # 不要提醒
```

---

## 备考档案：这个项目最想做的事

你说「我要考试了，考的是有机化学」，工具该去把这门课的东西全找出来。

```bash
cxa exam --course 有机化学 --out D:\备考
```

四个来源按课程聚合：

| 来源 | 拿到什么 |
|---|---|
| 资料区 | 课件 PDF/PPT，**按章号归组** |
| 考试 | 时间、时长、倒计时 |
| 通知附件 | 作业入口（带完整 url） |
| 通知正文 | 老师发的通知 |

实测输出（有机化学，37 份课件）：

```
## 一、课件资料
### 第 0 章
- 0.1有机化合物与有机化学.pdf
### 第 2 章
- 2.1 烷烃的结构.pdf
- 2.2 烷烃的卤代反应及反应机理.pdf
...
### 第 11 章
- 11.1β-二羰基化合物基础知识.pdf
```

**一眼看出老师讲到第 11 章。**

### 一条边界，写在档案里也写在代码注释里

**这份档案给的是「分级证据」，不是「复习重点」。**

哪些是重点取决于老师考纲和你自己的掌握程度，程序不知道。一个自称"自动生成复习重点"的工具，在没有考纲时**只能编**——编出来的"重点"会把复习方向带偏，**比没有更糟**。

但它也不是什么都不做。它把**能核对的事实**按可信度排好：

| 证据 | 为什么可信 | 权重 |
|---|---|---|
| **作业章节** | 老师布置作业 = 他觉得这章要练 | 5（有作业+有课件）/ 3（只有作业） |
| **教案 / 大纲** | 老师讲课的底稿，比 PPT 细得多 | 6 / 5 |
| **习题 / 练习题** | 直接对标题型 | 4 |
| **普通课件** | 兜底 | 2 |
| **视频总时长** | 近似"老师在这章讲了多少" | 参考列，**不改权重** |

**局限也写进档案**：区分度依赖「作业 + 教案 + 视频时长」。一门课只有课件 PDF 时，
档案会退化成"课件清单"、**排不出优先级** —— 这时它会明说，并给三条替代路径
（精读教案 / 把习题全做一遍 / 联网查考纲）。

档案末尾附一段**可粘给 AI 的提示词**，里面明确要求：

> 如果信息不够（比如不知道考纲、不知道我哪章最弱），**直接告诉我缺什么，不要编**

---

## 三条提醒路，自己选

| 路 | 命令 | 会不会响 | 前提 |
|---|---|---|---|
| **① 系统日历** | `cxa schedule --ics` | **会**（离线也响） | 无 |
| ② 粘给 AI | `cxa brief` | 不会 | 无 |
| ③ 推手机 | `cxa notify brief` | 会 | 电脑开机 |

**不能漏的（考试、交作业）走 ①。顺带看的走 ③。**

第 ③ 条支持 5 个通道，都不用装依赖：

```bash
cxa notify channels      # 看各自怎么拿 key
```

| 通道 | 怎么拿 |
|---|---|
| `wecom` | 企业微信群 → 群机器人 → 复制 Webhook |
| `feishu` | 飞书群 → 群机器人 → 复制 Webhook |
| `dingtalk` | 钉钉群 → 智能群助手 → 自定义 → Webhook |
| `serverchan` | sct.ftqq.com 微信扫码 → SendKey |
| `pushplus` | pushplus.plus 微信扫码 → token |

**后两个最省事**：不用装企业微信/飞书，微信扫码就能收。

```bash
cxa notify set --channel pushplus --key <你的token>
cxa notify test        # 发条测试消息确认真通了
cxa notify brief       # 每天推简报
```

> 这些 API **常返回 HTTP 200 但 body 里带错误码**。本项目验的是业务码，不是状态码——只看状态码会得出"推送成功"的假结论。

---

## 接入 AI

三种方式，按你的客户端挑：

### 已经支持 MCP 的（Claude Code / Cursor / WorkBuddy / 千问桌面端）

```json
{
  "mcpServers": {
    "chaoxing": {
      "command": "node",
      "args": ["<仓库绝对路径>/mcp/server.mjs"]
    }
  }
}
```

配好后的 29 个工具：

| 工具 | 干什么 |
|---|---|
| `cx_status` | 会话自检（**出问题先跑它**） |
| `cx_courses` | 课程列表 |
| `cx_schedule` | 课表（可导出 `.ics`） |
| `cx_exams` | 考试安排 |
| `cx_notices` | 通知中心（`onlyWork=true` 只看作业入口） |
| `cx_materials` | 资料区（列 / 搜 / 下载） |
| `cx_chapters` | 章节与任务点进度 |
| `cx_stats` | 进度统计（排名 / 完成数 / 讨论数 / 学习天数） |
| `cx_signin` | 签到 / 课堂活动状态（只读，不代签） |
| `cx_doctor` | 能力自检（pass / skip / fail 三态） |
| `cx_today` | 今日聚合（课表 + 考试 + 待办/作业 + 可选签到） |
| `cx_work` | 作业列表（状态 / 分数 / 截止） |
| `cx_examlist` | 课程考试列表（状态 / 时间 / 分数） |
| `cx_score` | 成绩汇总（作业分 + 考试分，不编绩点） |
| `cx_play` | 后台播放 |
| `cx_quiz` | 题库 / 做题相关 |
| `cx_inbox` | 个人空间收件箱（标题 / 时间 / 发件人 / 已读；`hasMore` 标明还有更多） |
| `cx_pbl` | 分组任务(PBL)：无任务如实说「暂无任务」 |
| `cx_gates` | 判据门 |
| `cx_library` | 学校数据源（library.json 的建与查） |
| `cx_handout` | **课件 → 给 AI 的材料包**：自动搜课件 + 下载 + 抽正文 + 组装，AI 说「帮我准备 XX 课的材料」时调它 |

> **已移除（0.9.1）**：~~`cx_http`~~ 曾是唯一一个「能发任意请求」的通道——模型拿到后可以绕过封装好的工具直接改平台状态，而用户看不见。真需要兜底时读源码自己写十几行，比长期挂着这个口子安全。

建议顺序：`cx_status` → `cx_schedule` → `cx_exams` → `cx_notices` → `cx_materials`。

### 手机端 AI（豆包 / WorkBuddy）

**能远程操控你的电脑**，所以能调用本项目的命令。

完整接入步骤与官方来源链接见 [`docs/AI-CLIENT-INTEGRATION.md`](docs/AI-CLIENT-INTEGRATION.md)。

要点：
- **WorkBuddy**：手机是桌面端的「远程控制台」，能远程配连接器、**遥控电脑建定时任务**、任务完成**主动通知手机**
- **豆包**：电脑装最新版 + 手机同账号，「工作任务」→「云电脑」→「添加新的本地电脑」授权
- 「到点提醒」靠**在手机上给电脑建定时任务**（如每天 7:30 跑 `cxa brief`），不是聊天 AI 主动推送

### 只有命令行没有 MCP 的

让 AI 执行 `cxa <子命令> --json`，输出是机器可读的。

### 什么都不支持的（纯网页版聊天）

让 AI 读 [`llms.txt`](llms.txt)，它就知道这个项目是干什么的、怎么装、边界在哪。你手动执行命令。

---

## 命令参考

### 查

```bash
cxa auth status                     # 会话可用吗
cxa courses                         # 有哪些课
cxa chapters --cid <id> --clz <id>  # 章节与任务点进度
cxa exams [--all] [--json]          # 考试（默认只要未结束的）
cxa notices [--work] [--all]        # 通知（--work 只看作业/考试入口）
```

### 课表与时间

```bash
cxa schedule                        # 当前周
cxa schedule --week 13              # 指定周
cxa schedule --today                # 今天 + 空闲时段
cxa schedule --tomorrow             # 明天
cxa schedule --ics <目录>            # 导出全学期日历（带提醒）
cxa plan [--days 14]                # 未来 N 天：课 + 考试 + 空闲
cxa brief [--days 7]                # 一段粘给 AI 的 Markdown
```

### 资料

```bash
cxa materials --course <名>                    # 根目录
cxa materials --course <名> --find <关键词>     # 递归搜（匹配完整路径）
cxa materials --course <名> --find <词> --download <目录>   # 搜到就下
cxa materials --cid <id> --clz <id>            # 多门同名课时指定
```

### 备考

```bash
cxa exam --course <名> [--out <目录>] [--json]
```

### 后台播放过任务点

```bash
cxa play --cid <id> --clz <id>
cxa play --dry-run          # 只看会播什么（什么都没改之前先看这个）
cxa play --rate 2           # 可选：2 倍速（默认 1x；平台会记录倍率，自己权衡）
```

### 推送

```bash
cxa notify channels
cxa notify set --channel <通道> --key <key>
cxa notify status
cxa notify test
cxa notify brief [--dry-run]
```

### 自检

```bash
cxa check                    # 判据门
node scripts/selftest.mjs    # 全量自检（语法/单测/密钥/命令/MCP/文档）
```

---

## 它**不**做什么

- **不做考试中的实时答题**（那是作弊；考前复习档案才是本工具做的事）
- **不伪造**任务点完成状态或学习时长
- **不绕过**验证码、设备指纹、行为风控（**交付面**如此：`cxa` 与 MCP 工具都不含；随包保留的早期脚本含相关代码但默认关闭，见 [DISCLAIMER.md](DISCLAIMER.md)）
- 不做多账号批处理
- 不维护题库服务器、不分发盗版教材
- **不编造"复习重点"**——没有考纲时只能编，编出来的会把复习方向带偏。给**分级证据**是另一回事（那是可核对的）

---

## 一个必须提前说清的事情：播放要记账，有四个条件

**`cxa play` 能记账**（2026-11-28 起）。不需要装扩展。

记账需要四个条件同时成立：

1. **从 `studentcourse` 章节列表点击进入** —— 直接跳 `cards` 不记账
2. **`enc` 必须用服务端 302 现生成的那个**（见 `src/browser/player.mjs` 的 `startPlayback`）。客户端那套 `MD5(courseid&puid&salt)` 是**另一个值**，拿来请求会得到「无效的参数」——`src/api/enc.mjs` 里的 `computeEnc` 只用于复刻客户端链接、生产取页面**不用**它
3. **真实 Chrome profile + cookies**（无痕/临时 profile 的 cookie 不完整）
4. **关掉后台节流**（否则后台标签页被降频到 1Hz）

`cxa play` 已实现这四条。**少了任何一条，视频会播但任务点不变绿。**

如果播了仍不涨，按顺序查：`cxa auth status` → `cxa check` → 看四条件缺哪条。

浏览器扩展（`extension/`）是另一条等价路径，**不是唯一路径**。
原因与实测证据见 [`docs/PROGRESS-FINDINGS.md`](docs/PROGRESS-FINDINGS.md)，
扩展原理见 [`docs/EXTENSION.md`](docs/EXTENSION.md)。

---

## 文档索引

### 交付层（给其他 AI 客户端看，互相引用）

| 文档 | 给谁 | 讲什么 |
|---|---|---|
| [`QUICKSTART.md`](QUICKSTART.md) | **人 + 任何 AI** | **入口**：70 行内跑通装→登录→验证→后台播放→（可选）提醒 |
| [`AGENT-CONTRACT.md`](AGENT-CONTRACT.md) | **所有 AI** | **契约**：能力边界、决策树、五个必踩的坑、演进规则 |
| [`manifest.json`](manifest.json) | **机器** | 能力清单（JSON）：命令、MCP 工具、参数、`kind`、弃用、边界 |
| [`dsh/skills/cxstudy/SKILL.md`](dsh/skills/cxstudy/SKILL.md) | **DSH** | 技能：46 条命令什么时候用、坏了怎么查 |
| [`docs/ERROR-SOLUTIONS.md`](docs/ERROR-SOLUTIONS.md) | **人 + 任何 AI** | **错误库**：按症状查、迭代以来的真实坑、报错收集模板 |
| [`llms.txt`](llms.txt) | **任何 AI** | 索引：想做什么 → 读哪份（不再复述操作细节） |

`CLAUDE.md` / `.cursorrules` / `GEMINI.md` 是三个客户端的导流文件（各一行，指向契约）。

**改了命令必须同步 `manifest.json`**，否则 `node scripts/selftest.mjs` 的一致性门会红。

### 人与开发者

| 文档 | 讲什么 |
|---|---|
| [`AGENTS.md`](AGENTS.md) | **给改代码的 Agent**：结构、改动节奏、硬约定、已知坑 |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | 模块划分与数据流 |
| [`docs/API.md`](docs/API.md) | 已验证的学习通接口清单 |
| [`docs/RECON.md`](docs/RECON.md) | 逆向过程记录（怎么找到这些接口的） |
| [`docs/PROGRESS-FINDINGS.md`](docs/PROGRESS-FINDINGS.md) | 任务点记账机制的实测结论（四条件链） |
| [`docs/EXTENSION.md`](docs/EXTENSION.md) | 浏览器扩展原理（另一条等价路径） |
| [`docs/AI-CLIENT-INTEGRATION.md`](docs/AI-CLIENT-INTEGRATION.md) | 豆包/WorkBuddy/千问接入（带官方来源） |
| [`docs/EXTERNAL-SOURCES.md`](docs/EXTERNAL-SOURCES.md) | **自己加外部数据源**的方法：模板、判断表、验真四件套 |
| [`docs/QUIZ-AI-HELP.md`](docs/QUIZ-AI-HELP.md) | 章节测验读图作答的文件协议 |
| [`docs/CAPTCHA-AI-HELP.md`](docs/CAPTCHA-AI-HELP.md) | 验证码转人工协助 |
| [`docs/TOOLCHAIN.md`](docs/TOOLCHAIN.md) | 本机工具链与调试手法 |
| [`docs/PEER-INSIGHTS.md`](docs/PEER-INSIGHTS.md) | 同类项目借鉴记录 |
| [`CHANGELOG.md`](CHANGELOG.md) | 版本变更 |

---

## 项目结构

```
src/
  api/        学习通接口（只读为主）
    client.mjs      HTTP + 不跟随重定向 + 鉴权失败判定
    courses.mjs     课程列表
    chapters.mjs    章节与任务点
    exams.mjs       考试安排（含时间解析）
    materials.mjs   资料区（列表/递归搜/下载 + 魔数校验）
    notices.mjs     通知中心（两处字符串套 JSON）
    schedule.mjs    课表（日期推算 + .ics 导出）
    quiz.mjs        章节测验
    job.mjs         任务点（含 enc 签名）
    heartbeat.mjs   真人属性心跳（**只有历史脚本用，cxa 与 MCP 都不 import**）
  auth/       凭据（cookie 落盘、交互登录）
  browser/    CDP、播放器、Chrome 定位
  gates/      判据门
  notify/     推送通道（5 个）+ 配置
  study/      备考档案（聚合 + 章节识别 + 证据分级）
  paths.mjs   配置目录解析（CXA_HOME）
  cli.mjs     CLI 入口（46 个子命令）
mcp/server.mjs  MCP server（stdio，  29 个工具）
scripts/        独立脚本（自检 / 开箱向导 setup / 装提醒 install-remind / 夹具生成 / 播放器 / 探测）
test/           单测 + fixtures（真实响应裁剪，不是手写理想 HTML）
docs/           文档

# 交付层（给其他 AI 客户端，改命令时必须同步 manifest.json）
QUICKSTART.md       入口（≤70 行，新人/AI 只读这一份就够）
manifest.json       能力清单（机器可读）
AGENT-CONTRACT.md   契约：边界 / 决策树 / 五个坑 / 演进规则
llms.txt            索引：想做什么 → 读哪份
CLAUDE.md / .cursorrules / GEMINI.md   三个客户端导流（各一行）
dsh/skills/cxstudy/SKILL.md            DSH 技能
extension/      浏览器扩展（另一条记账路径）
workbuddy/      跨客户端协作模板（含验证码/答题模板，需自填 API key，默认不工作）
```

**零第三方依赖**——只用 Node 22 自带能力。

---

## 开发

```bash
node scripts/selftest.mjs     # 全量自检（29 项，改完代码先跑这个）
node --test test/*.test.mjs   # 只跑单测
node scripts/scan-secrets.mjs # 只跑密钥扫描
```

改代码的规矩见 [`AGENTS.md`](AGENTS.md)。最重要的三条：

1. **夹具必须是真实响应裁剪**，不能手写理想 HTML——那样只能证明"正则匹配我编的结构"
2. **中文文本只用 edit/write 改**，不要用 PowerShell 回写（会双层破坏）
3. **改了命令必须同步 `manifest.json`**，否则自检第 29 项（交付层一致性门）会红

---

## 授权与商业使用

个人自用免费。对外分发、机构内部部署、收费服务、SaaS、白标/OEM、随商品或服务搭售，必须事先取得作者的书面授权，并展示授权编号和署名声明。

- 授权条款：[`LICENSE`](LICENSE)
- 商业授权与申请流程：[`COMMERCIAL.md`](COMMERCIAL.md)
- 版权与第三方说明：[`NOTICE.md`](NOTICE.md)
- 商业授权书模板：[`COMMERCIAL-LICENSE-TEMPLATE.md`](COMMERCIAL-LICENSE-TEMPLATE.md)
- 使用前必读：[`DISCLAIMER.md`](DISCLAIMER.md)

0.23.3 及之前以 MIT 发布的副本继续适用 MIT；MIT 许可证不可撤回。

