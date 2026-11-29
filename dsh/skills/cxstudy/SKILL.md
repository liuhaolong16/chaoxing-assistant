---
name: cxstudy-toolkit
description: 超星学习通小助手。读课程/章节进度、后台静默播放过任务点、整理课件资料、导出手机日历与课表提醒、按考试生成备考档案、推送到微信/飞书、查四六级考研考公资讯。当用户提到学习通、超星、网课、刷课、任务点、课程进度、课件、资料区、考试安排、课表、课程表、今天有什么课、备考、复习、四六级、计算机二级、考研、考公、云盘、把课程挂后台播、提醒上课、"播放了但进度没涨" 时使用。**不用于**：通用 PDF 阅读/转换（用 pdf）、Office 文档编辑（docx/xlsx）、与超星无关的网页操作（agent-browser）、代写作业、考试中答题。
---

# 超星学习通小助手

**契约在 `AGENT-CONTRACT.md`**（能力边界、决策树、五个坑、演进规则）。
本文件是操作手册：告诉你每条命令什么时候用、怎么用、坏了怎么查。

---

## 零、什么时候**不该**用（先看这个，比看能干什么更重要）

| 用户说的 | 该用谁 | 为什么不是我们 |
|---|---|---|
| 「这个 PDF 讲什么」/「把它转成 Word」 | `pdf` / `pdfkit-py` | 我们没有 PDF 解析；`cxa materials` 只负责**下载**，不负责读 |
| 「帮我整理这个 Excel / 改这个 Word」 | `xlsx` / `docx` | 通用文档处理 |
| 「帮我点一下这个网页的按钮」 | `agent-browser` | 通用浏览器自动化；我们只用浏览器做学习通内部的事 |
| 「帮我写作业 / 写论文」 | **都不该用** | 硬边界：我们只整理复习材料，不代写 |
| 「考试中帮我答题」 | **都不该用** | 硬边界：作弊 |
| 「帮我查个四六级政策」 | 先问清楚 | 如果只是要**常识**，直接答就行，别为这个装工具；`cxa info` 是给「要官方入口」的场景 |

**判据**：**任务里有没有「超星/学习通这个平台」这一环**。有 → 我们；没有 → 找专门的技能。

---

## 一、先做这一步（永远）

**第一次在这台机器上用，或用户说「不知道怎么开始」** → 直接跑向导，别自己拼命令：

```bash
cxa setup                 # 环境→登录→验证→（可选）提醒/推送；七步，每步都说清要用户做什么
cxa setup --dry-run       # 只看计划，不动系统
cxa setup --json          # 机器可读：{steps,next,nextCommand,requiresConsent}
cxa setup --delivery none # 用户不要提醒时：只做登录+验证
```

登录通过后，**最主要的用途是真实播放过任务点**（`cxa play --cid --clz [--rate 2]`）——
它只是把「点开视频、等它播完」这件事自动化，**不是刷课**：视频按真实时长播放，平台按真实完成记账（见 DISCLAIMER 的「不刷课」）。
课表 / 提醒 / 推送都是**可选项**，用户不要就别装。

然后才是日常自检：

```bash
cxa auth status
```

**任何异常都先跑它。** 90% 的"没数据"是登录态失效，不是功能坏了。
未登录 → `cxa auth login`（开有头浏览器，你手动扫码/输账号）。

拿到课程坐标：

```bash
cxa courses          # 输出 courseId / clazzId / cpi —— 后面几乎所有命令都要用
```

**不要瞎猜课程名**。有重名课时用 `--cid --clz` 指定。

---

## 二、34 条命令，按场景分

### 查数据（只读，直接跑）

| 想做什么 | 命令 |
|---|---|
| 有哪些课 | `cxa courses` |
| 这门课有哪些章、还差多少 | `cxa chapters --cid <id> --clz <id>` |
| 我的排名 / 完成数 / 讨论数 / 学习天数 | `cxa stats --cid <id> --clz <id>`（进度统计，不是分数） |
| 今天有没有签到 / 课堂活动 | `cxa signin --cid <id> --clz <id>`（只读状态，不代签）；加 `--watch [--push]` 持续轮询、有新活动推手机 |
| 今天要做什么 | `cxa today [--cid --clz]`（课表 + 最近考试 + 待办/作业 + 可选签到） |
| 有哪些作业 / 作业多少分 | `cxa work --cid <id> --clz <id>`（状态/分数/截止，只读）；加 `--all [--limit N]` 跨课汇总待处理，加 `--ics <目录>` 导出手机日历 |
| 有哪些考试 / 考试多少分 | `cxa examlist --cid <id> --clz <id>`（状态/时间/分数，只读，不代考）；加 `--all` 跨课，加 `--ics <目录>` 导出日历 |
| 这门课我多少分 / 平均分 | `cxa score --cid <id> --clz <id>`（作业分+考试分汇总，不编绩点）；加 `--all` 跨课总览 |
| 有没有分组任务(PBL) | `cxa pbl --cid <id> --clz <id>`（只读；有任务时输出页面原文，不假解析） |
| 有没有老师私信 / 站内信 | `cxa inbox`（收件箱：标题/时间/发件人；只读，不代发） |

### 跨课与导出（2026-11-29 新增）

| 想做的事 | 命令 |
|---|---|
| 一次看所有课的待交作业 | `cxa work --all [--limit 5]`（优先有作业通知的课，每门 10-30 秒） |
| 一次看所有课的待考考试 | `cxa examlist --all` |
| 跨课成绩总览 | `cxa score --all`（总平均按条数加权，不是各课平均再平均） |
| 作业截止进手机日历 | `cxa work --cid --clz --ics <目录>` → `work-deadlines.ics`（每条截止前 24h 提醒） |
| 考试时间进手机日历 | `cxa examlist --cid --clz --ics <目录>` → `exam-schedule.ics`（开始前 1h 提醒） |
| 跨课作业/考试日历 | `cxa work --all --ics <目录>` / `cxa examlist --all --ics <目录>`（标题带课程名） |
| 挂机防漏签 | `cxa signin --cid --clz --watch [--push]`（Ctrl+C 退出；有新活动按 id 去重推送） |
| 各入口现在通不通 | `cxa doctor [--cid --clz]`（逐项跑真实请求，skip ≠ 失败） |
| 有什么考试 | `cxa exams`（默认只要未结束的，`--all` 看全部） |
| 有什么通知 / 没交的作业 | `cxa notices` / `cxa notices --work` |
| **取作业题**（含截图） | `cxa quiz --cid <id> --clz <id> --kid <kid> --dump` |
| **交答案**（读文件，推荐） | `cxa quiz ... --answers <ANSWERS.json> --save-only` / `--yes` |
| 交答案（命令行直给） | `cxa quiz ... --submit '{"1":"B"}' --save-only` / `--yes` |
| 找课件 / 下载资料 | `cxa materials --course <名> --find <词>` |
| 云盘根目录 | `cxa pan` |
| **查一本书在哪个借阅区** | `cxa library where --class TP242`（中图分类号 → 楼层/方位/区名） |
| **第一次配图书馆** | `cxa library discover --school <学校名>`（输出搜索计划，**它不搜索**） |
| 图书馆地址变了 | `cxa library rediscover`（带上次记录对比，先确认再重抽） |

### 图书馆检索（`cxa library`）—— **自进化：一次贵，之后免费**

**它解决什么**：测验/作业里问「这本书在哪个借阅区」「共几卷」「过刊在哪室」——
这些答案在**学校图书馆网站**，不在超星里。`cxa` 原来的搜索只覆盖超星平台内部。

**三层，只有中间那层是每校一份**：

```
CLC 分类法  国标，内建（198 条：一级 22 类 + T 类二级 + TP 三级 + TP3 四级）
    ↓
library.json 每校一份（~/.cxstudy-toolkit/library.json，搬馆才改）
    ↓
guide        教你怎么从任意学校抽这张表
```

**完整生命周期**：

```bash
# 第一次（贵，但只做一次）
cxa library discover --school 某大学
  → 输出「搜这五条 / 认这三种页面 / 抽完这三道检查 / 落盘」
  → **它不搜索**（没有 web_search，那是调用方的活）
# AI 搜完、抽完，写 json，然后：
cxa library set --file school.json

# 之后每次（毫秒级，零网络）
cxa library where --class TP242

# 失效时
cxa library rediscover     # 带上次记录对比，先确认哪项变了
```

**`where` 的三条硬规矩**：

1. **最长前缀优先** —— `TP242` 同时命中 `T` 与 `TP` 时取 `TP`
2. **歧义必须报** —— 同一号命中两个区时**不静默取第一个**
3. **没命中就说没命中** —— 不猜「大概在三楼」

**输出必带来源**，因为**没有来源的配置就是「不知道哪来的数字」**：

```
「TP242」= 工业技术 › 自动化技术、计算机技术 › 自动化技术及设备
✓ 3楼东 · 工业技术借阅Ⅱ区　（依据 TP）
  来源：https://lib.example.edu.cn/info/...（2026-11-28 抽取）
```

**三种常见写法怎么处理**（`guide` 里有详述）：

| 馆藏页写的 | 转成 |
|---|---|
| 「TP—TV 类」 | `["TP","TQ","TS","TT","TU","TV"]`（**TU 在 TP 之后，别漏**） |
| 「T 类除外」 | 给那个区加 `"exclude": [...]` |
| 「A、B、D、E、F、G 类」 | 直接是数组 |

**诚实边界**（必须主动告诉用户）：

- **OPAC 常在校内网**，外网打不开 → 明说「需要连校园网」，**不假装查过**
- 楼层示意图如果是**图片**，如实说「需要人工看那张图」，不猜
- 过刊/特藏常在另一个室（如「311室-过刊2001」= 2001 年前的过刊），写进 zone 的 `note`

**`set` 会拒绝真重叠**（同一分类号落在两个区）—— 一份错的数据比没有数据更危险。

### 课表与时间

| 想做什么 | 命令 |
|---|---|
| 本周课表 | `cxa schedule` |
| 指定周 | `cxa schedule --week 13` |
| 今天 / 明天 + 空闲时段 | `cxa schedule --today` / `--tomorrow` |
| **导到手机日历（带提前提醒）** | `cxa schedule --ics <目录>` |
| 未来 N 天：课 + 考试 + 空闲 | `cxa plan --days 14` |
| 一段粘给 AI 的简报 | `cxa brief --days 7` |

`.ics` 是**唯一离线也会响**的提醒方式。每个事件带提前 20 分钟 `VALARM`，
`--alarm N` 改提前量、`--no-alarm` 关掉。

### 推到手机（`cxa notify`）—— 用户要「手机弹一下」时走这条

```
cxa notify guide pushplus                        # 分步指南（扫码地址、关注哪个公众号、排错表）
cxa notify setup --channel pushplus --key <token> # 保存 + 立即真发一条 + 报服务端回执
```

- **成功码陷阱**：PushPlus 是 `code === 200`，企微是 `errcode === 0`，Server酱是 `code === 0`。
  抄错一个数字，"发失败"会显示成 ✓。已抽成纯函数 `judgePushplus` / `judgeServerchan` 并有负控测试。
- **判据是接收方签发物**：命令返回 ✓ 只代表服务端受理，**以用户手机真的收到为准**。
- 本机实测过：假 token → `code-903: Invalid user token`（证明请求格式对、业务码被解析）。
- 零凭据的替代：`--channel file` 写 `~/.cxstudy-toolkit/outbox.jsonl`，任何 AI 客户端都能读，但不会响。
- 完整手册：`docs/PUSH-GUIDE.md`。

### 复习手册骨架（`cxa digest`）

```
cxa digest --dir <_text 目录> --course "课名" --out 手册骨架.md --docx 手册.docx
```

前置：`cxa materials --course <课名> --download <目录> --extract` 会产出 `<目录>\_text\*.txt`。

- **`--docx` 是给学生的那份**：markdown 是给机器/终端看的，学生不会开终端。
  .docx 用自己拼的 OOXML + 自己写的 ZIP 生成（零依赖），实测 python-docx 可读回。
- **`--extra <外部题库.md>`**：网上抓的题先跟老师题去重（题干归一化 + Dice 相似度 0.8），
  报「重复 N / 新增 M + 最高相似度」。`重复 0` 时必须看最高相似度——0.47 说明真不重，
  接近 0.8 却说 0 才说明判据可能死在半路。

- 做的是**可判定的部分**：按页切、按章归、抽题（选择/判断/计算/问答）、按题数排复习顺序。
- **它不写手册**。写手册要讲原理、补例子、押题，交给模型；它只保证「老师自己给过的题」一道不漏地摆出来。
- 认不出的页**不猜**，进末尾「缺口」清单。
- 真账号实测：大学计算机基础 15 份课件 → 108 页 / 77 题（选择 47 / 判断 19 / 计算 8 / 问答 3），0 道有题无答案。

### 给 AI 的材料包（`cxa handout`）

**项目不配任何 key**——把课件整理成「**指令 + 正文 + 题目 + 材料边界**」的 Markdown，
用户**粘给自己的 AI 客户端**（豆包 / DeepSeek / ChatGPT）就能问这门课。

```bash
cxa handout --dir <_text 目录> --course "课名" --out 材料包.md
```

- **和 `digest` 的分工**：`digest` 产**给人看的**复习手册骨架（题目密度排序）；
  `handout` 产**给 AI 吃的**材料包（含「怎么答」的指令与「没依据就说没写」的边界声明）。
- **为什么不做内置问答**：不同学校的模型、不同客户端的偏好都不一样，替用户选模型是错的。
  项目只负责**把材料整理干净 + 写清让 AI 怎么答**。
- 正文超长会截断，**截断一定在产物里写出来**，不会静默丢后半段。

**用户问「这门课怎么复习」时**：先 `materials --download --extract` 拿 `_text`，
再 `handout` 出材料包，让用户把 MD 粘进自己的 AI。

### 提醒（`cxa remind`）—— 学生真正会漏的那件事

```
cxa remind                      未来 7 天：上课（几点、哪个楼）、作业截止、考试、老师消息
cxa remind --days 30            看远一点（作业 DDL 常常隔几天才到）
cxa remind --sync               把老师消息记进本地台账 inbox.jsonl（按 id 去重，append-only）
cxa remind --ics ./日历         导出 .ics → 手机日历导入后自己弹提醒，不用开后台
```

- **默认只读**：不写文件、不发消息。只有 `--sync` 与 `--ics` 会写盘，且都写在本机配置目录。
- **作业三态都处理**：有截止 → 提前 3 小时提醒；只有开始时间 → 也提醒，并标「未标注截止时间」；
  两个都没有 → 末尾列进 `undated` 明细，**不会静默消失**。
- 不想看某一路就关掉：`--no-schedule` / `--no-exams` / `--no-notices`。
- **它不是常驻进程，也不会自己推到微信**。要「到点弹到手机」，走 `--ics` 导入手机日历；
  要定时推送属于持久副作用，需用户明确同意后另做（目前没做）。

### 备考（本项目最想做的事）

```bash
cxa exam --course <课程名> [--out <目录>] [--json] [--no-video]
```

生成一份 Markdown，包含：
- **资料分级**：教案/大纲/习题（权重 6/5/4）优先于普通课件（2）
- **章节证据**：作业章节（权重 5/3）+ 课件 + **视频总时长**（参考列）
- 考试倒计时、老师通知、给 AI 的提示词

`--no-video` 跳过视频时长采集（省一次浏览器启动 + N 次请求，约 10 秒）。

### 会改平台状态的（**必须先问用户**）

| 命令 | 做什么 | 为什么要先问 |
|---|---|---|
| `cxa play --cid --clz` | 后台静默连播视频 | 会改观看进度 |
| `cxa notify set` / `notify test` / `notify brief` | 推送到微信/飞书/钉钉/Server酱/PushPlus | 会向外部服务发请求 |
| `cxa mcp` | 启动 MCP server | 起一个常驻进程 |

`manifest.json` 里这些标 `kind=write`。**用户没说"帮我播"，就不要自己跑 `play`。**

### 自检与外部资讯

| 命令 | 做什么 |
|---|---|
| `cxa check` | **6 道判据门**（env/auth/target/reachable/progress/authentic），红项带 `evidence`。**查运行时环境** |
| `cxa audit` | **交付面审计**：文档数字/清单/过时结论 vs 实现 + **Skill 健康**。**查仓库自洽性** |
| `cxa heal` | **自愈**：按配方改自己代码（默认预演）。`--apply --yes` 才真改，验证不过自动回滚 |
| `cxa feedback ok\|bad [理由]` | 标记这次用得对不对。**Skill 健康的唯一半自动数据源**——不调就永远「样本不足」 |
| `cxa info` | 四六级 / 计算机等级 / 考研 / 考公的官方入口与一般规律 |
| `cxa info sources` | 列外部源模板 + 打印"加自己的源"的提示词 |
| `cxa --version` | 版本 |

**`check` / `audit` / `heal` 的分工**：`check` 问「我现在能不能用」；`audit` 问「我对外说的对不对」；`heal` 是「发现不对之后，能自动改的改掉」。

**`feedback` 是这套评估里最弱也最关键的一环**：触发准确率、一次通过率、返工率
**在宿主层根本测不了**（详见 `docs/SKILL-EVAL.md`），只有「用对了没有」能靠人/AI 标。
所以用着觉得对或不对，顺手 `cxa feedback ok` / `cxa feedback bad 理由`。

---

## 三、典型用户意图 → 命令序列

```
"我有哪几门课"
  → cxa auth status → cxa courses

"这门课还差多少"
  → cxa courses（找 cid/clz）→ cxa chapters --cid --clz

"帮我看完这门课"
  → 先问用户确认 → cxa play --cid --clz
  （播放的记账条件见 AGENT-CONTRACT.md 第五节 5 条，四条齐了才会变绿）

"我下周要考什么 / 怎么安排"
  → cxa exams → cxa plan --days 14

"给我一份备考档案"
  → cxa courses → cxa exam --course <名> --out <目录>
  → 读完档案后**主动说诚实边界**（见第五节）

"课表导到手机上"
  → cxa schedule --ics <目录>
  → 告诉用户去手机日历导入 .ics

"找找有没有讲义 / 课件"
  → cxa materials --course <名> --find 讲义
  （搜的是完整路径，不是只匹配文件名）

"有作业要交吗"
  → cxa notices --work

"四六级怎么准备 / 考研考什么"
  → cxa info（给官方入口和一般规律）
  → 注意：不猜具体院校政策，让用户查官网或问学长
```

---

## 三点五、作业代答怎么走（协议已定，别自己发明）

题目文字被私有字体混淆，**只能看截图**。所以这条链是「文件协议」而不是「文本」：

```
cxa quiz --cid --clz --kid <kid> --dump
  ↓ 写 .cxstudy-questions/quiz-<kid>/
      q1.png … qN.png      每题一张（不会缺题）
      HELP.json            题目结构 + 截图路径 + 答案格式
  ↓ 你的 AI 读图，写同目录的 ANSWERS.json
      { "by": "你的客户端名", "answers": [{ "no": 1, "letters": ["D"] }] }
  ↓
cxa quiz ... --answers .cxstudy-questions/quiz-<kid>/ANSWERS.json --save-only
```

**三个要点**：

1. **`--answers` 优先于 `--submit`** —— 前者读文件（不受 shell 引号影响、能写 20 题），
   后者只适合命令行手试 1-2 题。PowerShell 传 `'{"1":"B"}'` 会被吃掉引号。
2. **缺题不会自动补** —— 只提交你写的那几题，其余保持原样。
3. **先 `--save-only` 再决定** —— 暂存不评分、可撤回。答案质量由你的 AI 负责，
   本项目**不内置 LLM**（实测这类图题正确率 60-70%，成绩敏感的课别全自动）。

---

## 四、失败了怎么查

| 现象 | 先跑 | 再判断 |
|---|---|---|
| 任何异常 | `cxa auth status` | 未登录 → `cxa auth login` |
| 列表为空 | `cxa check` | 看哪道门红，红项有 `evidence` 照着修 |
| 播放了但进度没涨 | `cxa check` | 看四条件链缺哪条 |
| 推送没收到 | `cxa notify test` | 看**业务码**，不是 HTTP 状态 |
| MCP 连不上 | `node mcp/server.mjs` | 手发一个 `initialize` 看有无回包 |
| 怀疑项目坏了 | `node scripts/selftest.mjs` | 21 项（含交付层一致性门），空输出算失败 |
| 档案里视频时长全是 `—` | 正常 | 那门课没做成视频，不代表那章不重要 |

**搜不到课件**：确认用的是 `--find`（递归搜索）。只列根目录会漏掉子目录里的。

---

## 五、三条必须主动告诉用户的诚实边界

### 1. 备考档案给的是「分级证据」，不是「复习重点」

区分度依赖三样：**作业章节**（最准）+ **教案/大纲/习题** + **视频时长**。

**三者都没有的课**（只有课件 PDF）→ 档案会退化成"课件清单"，**排不出优先级**。
这时必须明说，并给替代路径：精读教案 / 把习题全做一遍 / 联网查本校考纲。

**不要把"课件份数多"当成"这章重要"**：资料区常有 `教案PDF/` `课件PDF/`
`课件PDF版/` 三个并列目录，拍平后同一内容算三份，**份数本身是重复计数的**。

### 2. 播放要记账，需要四个条件同时成立

1. 从 `studentcourse` 章节列表点击进入（带对 `enc`）
2. `enc` 是客户端 MD5 签名（不是服务端发的）
3. 真实 Chrome profile + cookies
4. 关掉后台节流

`cxa play` 已实现这四条。**少了任何一条，视频会播但任务点不变绿。**
如果用户说"播了但没涨"，先查 `cxa check`，别急着说功能坏了。

### 3. 云盘的 `enc` 不可逆推

服务端严格校验、绑定参数，43 种 md5 组合全试过都不对。
**只能用 CDP 从真实页面现取**（`cxa pan` 约 8 秒）。这不是慢，是唯一可行路径。

---

## 六、绝对不做（三条，都是本项目的真坑）

> 只列**模型不知道**的。「不绕过验证码」「不做多账号」「不分发盗版」这类常识已删 —— 写它只是给归纳头多递一份抄写样本。

1. **不伪造任务点完成状态、不伪造学习时长**（具体到：不构造 `multimedia/log` 上报）。
   文献/文档任务点走真实完成接口是合规的（一个 GET 就记账），**伪造成交数据不是**。
2. **`enc` 不可逆推** —— 43 种 md5 组合全试过都不对，只能 CDP 现取。
   谁想"算出来"都是白费，这是本平台签名机制的实测结论。
3. **不编造"复习重点"** —— 没有考纲时给证据 + 让用户的 AI 结合证据推断。

**另附一条 2026-11-28 实测**（作业 iframe 的两种 DOM 结构，模型绝对编不出来）：

| 页面 | 选项结构 | 点选方式 | 答案落在 |
|---|---|---|---|
| 独立作答页（`/work/dowork`） | `.Zy_ulTop li` + `.num_option` | `li.click()` 有效 | `input[hidden name=answer<qid>]` |
| cards 里的作业 iframe | `li > label > input[type=radio]` | **`li.click()` 无效**，必须点 `input`/`label`/`a` | `input:checked` |

**搞混这两套的后果**：抓不到选项、或点了没反应，且都不报错。

---

## 七、给其他 AI 客户端

本项目的入口有四种，按你的环境选：

- **支持 MCP**（Claude Code / Cursor / WorkBuddy / 千问桌面端）→ `node mcp/server.mjs`， 20 个工具：
  `cx_status`（登录态）、`cx_courses`（课程列表）、`cx_chapters`（章节与进度）、
  `cx_exams`（考试）、`cx_notices`（通知与作业）、`cx_materials`（资料区）、
  `cx_schedule`（课表）、`cx_play`（后台播放，**会改进度**）、`cx_quiz`（作业取题/交答案）、
  `cx_library`（**图书馆：分类号 → 借阅区，纯查表零网络**）、`cx_gates`（判据门）
  `cx_stats`（进度统计：排名/完成数/讨论数/学习天数）、`cx_signin`（签到/活动状态，只读，不代签）、
  `cx_doctor`（能力自检：pass/skip/fail 三态）、`cx_today`（今日聚合）、
  `cx_work`（作业列表：状态/分数/截止）、`cx_examlist`（考试列表：状态/时间/分数）、
  `cx_score`（成绩汇总：作业分+考试分，不编绩点）、`cx_inbox`（收件箱/站内信，只读）、`cx_pbl`（分组任务）
- **有 shell** → `cxa <子命令> --json`（34 个命令，`--json` 出机器可读）
- **只能读写文件** → `.captcha-tmp/`、`.cxstudy-questions/` 里的 JSON
- **只能读文档** → `llms.txt`（一份自包含的完整说明）

机器可读的能力清单在 `manifest.json`。**改命令时必须同步它**，否则自检会红。
