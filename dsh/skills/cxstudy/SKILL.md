---
name: cxstudy-toolkit
description: 超星学习通小助手。读课程/章节进度、后台静默播放过任务点、整理课件资料、导出手机日历与课表提醒、按考试生成备考档案、推送到微信/飞书、查四六级考研考公资讯。当用户提到学习通、超星、网课、刷课、任务点、课程进度、课件、资料区、考试安排、课表、课程表、今天有什么课、备考、复习、四六级、计算机二级、考研、考公、云盘、把课程挂后台播、提醒上课、"播放了但进度没涨" 时使用。**不用于**：通用 PDF 阅读/转换（用 pdf）、Office 文档编辑（docx/xlsx）、与超星无关的网页操作（agent-browser）、代写作业、考试中答题；**也不用于**在宿主自带的浏览器/虚拟桌面/沙箱/云桌面里执行浏览器动作——本项目只用用户本机真实 Chrome/Edge。
---

# 超星学习通小助手

**契约在 `AGENT-CONTRACT.md`**（边界、决策树、五个坑）。本文件只写**模型不知道的事**：
哪些场景不该接、命令怎么选、坏了怎么查、哪些数字编不出来。

---

## 零、什么时候**不该**用

| 用户说的 | 该用谁 | 为什么不是我们 |
|---|---|---|
| 「这个 PDF 讲什么」/「转成 Word」 | `pdf` / `pdfkit-py` | 我们只**下载**材料，不解析 |
| 「改这个 Excel / Word」 | `xlsx` / `docx` | 通用文档处理 |
| 「点这个网页的按钮」 | `agent-browser` | 通用浏览器自动化 |
| 「帮我写作业 / 写论文」 | **都不用** | 硬边界：只整理复习材料，不代写 |
| 「考试中帮我答题」 | **都不用** | 硬边界：作弊 |
| 「查个四六级政策」 | 先问清楚 | 只要常识就直接答，别为它装工具 |

**判据**：任务里有没有「超星/学习通这个平台」这一环。有 → 我们；没有 → 找专门技能。

---

## 一、先做这一步（永远）

**W0 登录工作流（只在本机）**：允许 `cxa auth login`（本机可见窗口）/ `auth save`（DPAPI 存密码）/ `auth keepalive`；禁止「云端虚拟桌面起浏览器」「用宿主自带浏览器登录」「让用户贴 cookie 当证据」。判定为云/沙箱时直接拒绝启动并提示切回本机（`CXA_ALLOW_CLOUD=1` 放行）。

```bash
cxa setup                 # 环境→登录→验证→（可选）提醒/推送；七步，每步说清要用户做什么
cxa setup --dry-run       # 只看计划，不动系统
cxa auth status           # 任何异常的**第一站**：90% 的「没数据」是登录态失效
cxa courses               # 拿 courseId / clazzId / cpi，后面几乎每个命令都要
```

登录后最主要的用途是**真实播放过任务点**（`cxa play --cid --clz`）：视频按真实时长播、平台按真实完成记账，**不是刷课**。课表 / 提醒 / 推送都是可选项，用户不要就别装。
**不要瞎猜课程名**，有重名课时用 `--cid --clz`。

### 七条硬约束（实测踩出来的，别绕）

1. **登录只认 `cxa auth login` 的返回值。** 不许让用户贴网址/截图当证据——那是页面文本不是凭据；判不了就等它超时。
2. **技能装宿主的 `.user_skills\`**，不装 `.skills\`（后者是内置目录，宿主升级会被覆盖/清掉）。
3. **装技能只需 5 个文件**（`SKILL.md` + 它引用的 4 个），别把整个 `docs\` 塞进去——技能槽有条目上限，塞满会让下次安装失败。
4. **用户说「我看不见 / 屏幕是空的」→ 加 `--headed` 重跑**，别回答「这是正常的」。`cxa play` 默认 headless，屏幕上没有窗口。
5. **扩展和 CLI 是两条不通的路**：扩展用浏览器自己的登录态；CLI 用临时 profile + `~/.cxstudy-toolkit/cookies.json`。**扫码只对扩展有用**，对 `cxa play` 没帮助。
6. **进度只认 `cxa chapters` 的平台计数。** 不许用浮窗读数、页面数字或自己算——浮窗是本地 `video.currentTime`，跟服务端记账不是一回事（"播了不记账"是本项目已知问题）。
7. **改宿主/浏览器的设置属于持久副作用**（加白名单、关休眠、改默认项…），先说清改了什么、怎么撤、要同意，别顺手做。

---

## 二、命令分诊（用户说 X → 跑 Y）

### 只读，直接跑

| 用户说 | 命令 |
|---|---|
| 我有哪几门课 | `cxa courses` |
| 这门课还差多少 / 有哪些章 | `cxa chapters --cid --clz` |
| 我的排名 / 完成数 / 学习天数 | `cxa stats --cid --clz`（进度统计，非分数） |
| 这门课有没有讨论 | `cxa discuss --cid --clz`（只读） |
| 今天有没有签到 | `cxa signin --cid --clz`（只读，不代签）；`--watch --push` 持续轮询并推手机 |
| 今天要做什么 | `cxa today [--cid --clz]`（课表 + 最近考试 + 待办 + 可选签到） |
| 有哪些作业 / 多少分 | `cxa work --cid --clz`（只读）；`--all --limit N` 跨课；`--ics <目录>` 导日历 |
| 有哪些考试 | `cxa examlist --cid --clz`（只读，不代考）；`--all`；`--ics <目录>` |
| 我多少分 / 平均分 | `cxa score --cid --clz`（作业+考试汇总，不编绩点）；`--all` 跨课 |
| 有没有分组任务 | `cxa pbl --cid --clz`（只读；给页面原文） |
| 有没有老师私信 | `cxa inbox`（只读，不代发） |
| 有什么通知 / 没交的作业 | `cxa notices` / `cxa notices --work` |
| 有什么考试（简版） | `cxa exams`（默认只要未结束的） |
| 各入口现在通不通 | `cxa doctor [--cid --clz]`（逐项真实请求，skip≠失败） |
| 找课件 / 下载资料 | `cxa materials --course <名> --find <词>`（**搜完整路径**，只列根目录会漏子目录） |
| 云盘根目录 | `cxa pan` |
| 查一本书在哪个借阅区 | `cxa library where --class TP242` |
| 第一次配图书馆 | `cxa library discover --school <校名>`（输出搜索计划，**它不搜索**） |
| 图书馆地址变了 | `cxa library rediscover`（带上次记录对比） |
| 本周课表 / 指定周 | `cxa schedule` / `cxa schedule --week 13` |
| 今天 / 明天 + 空闲时段 | `cxa schedule --today` / `--tomorrow` |
| 未来 N 天：课+考试+空闲 | `cxa plan --days 14` |
| 一段粘给 AI 的简报 | `cxa brief --days 7` |
| 四六级 / 考研考什么 | `cxa info`（给官方入口和一般规律；**不猜院校政策**） |
| 还剩哪些任务点 / 哪些要我自己答 | `cxa jobs --cid --clz [--json]`（只读；三态：可自动过 / 需作答 / 需人工） |

### 会写盘 / 会改平台状态（**必须先问用户**）

| 命令 | 做什么 | 为什么先问 |
|---|---|---|
| `cxa play --cid --clz` | 后台静默连播视频 | 会改观看进度 |
| `cxa notify set/test/brief` | 推到微信 / 飞书 / 钉钉 / Server酱 / PushPlus | 向外部服务发请求 |
| `cxa mcp` | 启动 MCP server | 起一个常驻进程 |
| `cxa quiz ... --submit` | 交作业答案 | 会改平台记录（`--dump` 只取题，安全） |

`manifest.json` 里这些标 `kind=write`。**用户没说「帮我播」，就不要自己跑 `cxa play`。**

### 自检与资讯

| 命令 | 做什么 |
|---|---|
| `cxa check` | **6 道判据门**，红项带 `evidence`。查**运行时环境** |
| `cxa audit` | **交付面审计**：文档数字/清单 vs 实现 + Skill 健康。查**仓库自洽性** |
| `cxa heal` | **自愈**：按配方改自己代码（默认预演；`--apply --yes` 才真改，验证不过自动回滚） |
| `cxa feedback ok\|bad [理由]` | 标记这次用得对不对。**Skill 健康的唯一半自动数据源** |
| `cxa ext` | status 装没装、id 目录 ID、doctor 悬空修法 |
| `cxa info sources` | 列外部源模板 + 加自己的源提示词 |
| `cxa --version` | 版本 |

**分工**：`check` 现在能不能用；`audit` 对外说的对不对；`heal` 自动改。

---

## 三、图书馆检索（`cxa library`）—— 自进化：一次贵，之后免费

**为什么有这个**：测验/作业问「这本书在哪个借阅区」「共几卷」，答案在**学校图书馆网站**，不在超星；`cxa` 原来的搜索只覆盖超星内部。

三层，只有中间那层每校一份：**CLC 分类法**（国标，内建 198 条）→ **`library.json`**（每校一份，搬馆才改）→ **guide**（教你怎么从任意学校抽表）。

```bash
cxa library discover --school 某大学   # 输出「搜哪五条 / 认哪三种页面 / 抽完怎么验」
#   ↑ 它不搜索（没有 web_search，那是调用方的活）
cxa library set --file school.json    # AI 搜完、抽完、写 json → 落盘
cxa library where --class TP242       # 之后每次：毫秒级、零网络
cxa library rediscover                # 失效时：带上次记录对比，先确认哪项变了
```

**`where` 的三条硬规矩**：
1. **最长前缀优先** —— `TP242` 同时命中 `T` 与 `TP` 时取 `TP`
2. **歧义必须报** —— 同一号命中两个区时**不静默取第一个**
3. **没命中就说没命中** —— 不猜「大概在三楼」

**输出必带来源**——没有来源的配置就是「不知道哪来的数字」：

```
「TP242」= 工业技术 › 自动化技术、计算机技术 › 自动化技术及设备
✓ 3楼东 · 工业技术借阅Ⅱ区　（依据 TP）
  来源：https://lib.example.edu.cn/info/...（2026-11-28 抽取）
```

**馆藏页的三种非常规写法**（`guide` 有详述）：`TP—TV 类` → 展开成 6 个号（**TU 在 TP 之后，别漏**）；`T 类除外` → 加 `exclude`；`A、B、D…类` → 直接数组。
**`set` 会拒绝真重叠**（同号落两区）——一份错数据比没有数据更危险。

**诚实边界**：OPAC 常在校内网 → 明说「需要连校园网」，**不假装查过**；楼层图是图片 → 说「需人工看那张图」，不猜；过刊/特藏常在另一室（如「311室-过刊2001」= 2001 年前），写进 `zone.note`。

---

## 四、作业代答（协议已定，别自己发明）

题目文字被私有字体混淆，**只能看截图**，所以这条链是**文件协议**而不是文本：

**workid 先解入口**（`workId=` 拼不出，全 3004）：

```
cxa jobs --cid --clz --kind workid
cxa quiz --cid --clz --kid <kid> --resolve
cxa quiz --url "<URL>" --dump
```

坑见 `docs/WORKID-ENTRY.md`。

```
cxa quiz --cid --clz --kid <kid> --dump
  ↓ 写 .cxstudy-questions/quiz-<kid>/
      q1.png … qN.png      每题一张（不会缺题）
      HELP.json            题目结构 + 截图路径 + 答案格式
  ↓ 你的 AI 读图，写同目录的 ANSWERS.json
      { "by": "客户端名", "answers": [{ "no": 1, "letters": ["D"] }] }
  ↓
cxa quiz ... --answers .cxstudy-questions/quiz-<kid>/ANSWERS.json --save-only
```

**三条**：
1. **`--answers` 优先于 `--submit`** —— 前者读文件（不受 shell 引号影响、能写 20 题）；PowerShell 传 `'{"1":"B"}'` 会被吃掉引号。
2. **缺题不会自动补** —— 只提交你写的那几题，其余保持原样。
3. **先 `--save-only` 再决定** —— 暂存不评分、可撤回。答案质量由你的 AI 负责；**本项目不内置 LLM**（实测这类图题正确率 60-70%，成绩敏感的课别全自动）。

---

## 五、失败了怎么查

| 现象 | 先跑 | 再判断 |
|---|---|---|
| 任何异常 | `cxa auth status` | 未登录 → `cxa auth login` |
| 列表为空 | `cxa check` | 哪道门红，红项有 `evidence` 照着修 |
| 播放了但进度没涨 | `cxa check` | 看四条件链缺哪条（见 §6.2） |
| 推送没收到 | `cxa notify test` | 看**业务码**，不是 HTTP 状态 |
| MCP 连不上 | `node mcp/server.mjs` | 手发一个 `initialize` 看有无回包 |
| 怀疑项目坏了 | `node scripts/selftest.mjs` | 21 项（含交付层一致性门），**空输出算失败** |
| 档案里视频时长全是 `—` | 正常 | 那门课没做成视频，不代表那章不重要 |

---

## 六、三条必须主动告诉用户的诚实边界

**1. 备考档案给的是「分级证据」，不是「复习重点」**
区分度依赖三样：**作业章节**（最准）+ **教案/大纲/习题** + **视频时长**。三者都没有的课（只有课件 PDF）→ 档案会退化成「课件清单」，**排不出优先级**，这时必须明说，并给替代路径（精读教案 / 把习题全做一遍 / 联网查本校考纲）。
**别把「课件份数多」当「这章重要」**：资料区常有 `教案PDF/` `课件PDF/` `课件PDF版/` 三个并列目录，拍平后同一内容算三份，**份数本身是重复计数**。

**2. 播放要记账，四个条件同时成立**：①从 `studentcourse` 章节列表点击进入（带对 `enc`）②`enc` 是客户端 MD5 签名（不是服务端发的）③真实 Chrome profile + cookies ④关掉后台节流。
`cxa play` 已实现这四条；少一条就会「播了不涨」，先查 `cxa check` 再下结论。

**3. 云盘的 `enc` 不可逆推**：服务端严格校验、绑定参数，43 种 md5 组合全试过都不对。**只能用 CDP 从真实页面现取**（`cxa pan` 约 8 秒）。这不是慢，是唯一可行路径。

---

## 七、绝对不做（三条，都是本项目的真坑）

> 只列**模型不知道**的。「不绕过验证码」「不做多账号」「不分发盗版」这类常识已删——写它只是给归纳头多递一份抄写样本。

1. **不伪造任务点完成状态、不伪造学习时长**（具体到：不构造 `multimedia/log` 上报）。文献/文档任务点走真实完成接口是合规的（一个 GET 就记账），**伪造成交数据不是**。
2. **`enc` 不可逆推**（见 §6.3）——谁想「算出来」都是白费。
3. **不编造「复习重点」**——没有考纲时给证据 + 让用户的 AI 结合证据推断。

**另附 2026-11-28 实测**（作业 iframe 的两种 DOM，模型绝对编不出来）：

| 页面 | 选项结构 | 点选方式 | 答案落在 |
|---|---|---|---|
| 独立作答页（`/work/dowork`） | `.Zy_ulTop li` + `.num_option` | `li.click()` 有效 | `input[hidden name=answer<qid>]` |
| cards 里的作业 iframe | `li > label > input[type=radio]` | **`li.click()` 无效**，必须点 `input`/`label`/`a` | `input:checked` |

**搞混的后果**：抓不到选项、或点了没反应，**且都不报错**。

---

## 八、其余命令的一句话（细节看 `--help` 或 `docs/`）

| 命令 | 一句话 |
|---|---|
| `cxa digest --dir <_text>` | 课件 → **复习手册骨架**（切页/归章/抽题）。`--docx` 给学生；`--extra` 跟老师题去重。**它不写手册** |
| `cxa handout --dir <_text>` | 课件 → **给 AI 的材料包**（指令+正文+题目）。**不配 key、不内置 AI**，让用户粘给自己的客户端 |
| `cxa remind [--days N]` | 未来 N 天：上课 / 作业截止 / 考试 / 老师消息。`--sync` 记台账、`--ics` 导日历。**非常驻进程，不自推微信**；作业三态都处理 |
| `cxa exam --course <名>` | 备考档案（资料分级 + 章节证据 + 倒计时 + 给 AI 的提示词）。`--no-video` 省约 10 秒 |
| `cxa notify guide <通道>` / `setup --channel X --key K` | 分步指南 / 保存 + **当场真发一条**。**成功码陷阱**：三家成功码各不相同，抄错就把「失败」显示成 ✓ |

---

## 九、给其他 AI 客户端

- **支持 MCP** → `node mcp/server.mjs`，23 个工具：`cx_status` `cx_ext` `cx_courses` `cx_chapters` `cx_exams` `cx_notices` `cx_materials` `cx_schedule` `cx_play` `cx_quiz` `cx_library` `cx_gates` `cx_stats` `cx_signin` `cx_doctor` `cx_today` `cx_work` `cx_examlist` `cx_score` `cx_inbox` `cx_pbl` `cx_handout` `cx_install`（装/修：CLI·扩展·技能；需解压包）
- **有 shell** → `cxa <子命令> --json`（37 个命令，`--json` 出机器可读）
- **只能读写文件** → `.captcha-tmp/`、`.cxstudy-questions/` 里的 JSON
- **只能读文档** → `llms.txt`（一份自包含的完整说明）

机器可读的能力清单在 `manifest.json`。**改命令时必须同步它**，否则自检会红。
