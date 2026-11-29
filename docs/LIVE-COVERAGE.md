# 实跑覆盖表（21 条命令 × 真账号）

> 这张表的唯一用途：回答「哪些链路**真的在学生账号上跑过**」。
> 判据来源分三级，表里逐条标注，不混算：
> **A = 今天在真账号上跑过（本轮实测）** · **B = 历史 usage.jsonl 有成功记录** · **C = 从未实跑**

生成依据：`~/.cxstudy-toolkit/usage.jsonl`（158 条）+ 本轮 live 复跑。
最近更新：2026-11-29（本轮）。

## 一、本轮实跑结果（A 级，2026-11-29）

| 命令 | 结果 | 证据 |
|---|---|---|
| `auth status` | ✓ | 19 个 cookie，`✓ 会话可用` |
| `courses` | ✓ | 12 行（11 门课，思想道德与法治 两个班） |
| `brief` | ✓ exit 0 | 12-04 周五 4 节，含教室「博学楼B区b401」 |
| `info` | ✓ exit 0 | 6 个子项（cet/ncre/kaoyan/gongkao/school…） |
| `schedule --next` | ✓ | 4 节，教师名与课表一致 |
| `notices` | ✓ | 作业通知带课程名与时间 |
| `exams` | ✓ | 「没有未结束的考试」（该账号确无） |
| `materials --course 大学计算机基础2024` | ✓ | 实验 8-2 海报制作.docx 等 8 件 |
| `chapters --course 大学计算机基础2024` | ✓（修复后） | 15 个知识点，kid 908958411… |
| `exam --course 高等数学（下）2024级` | ✓ exit 0 | 输出备考档案模板五段（未写盘，需 `--out`） |
| `audit` | ✓ | 通过 14，跳过 2（跳过不算通过） |
| `heal`（预演） | ✓ | 3 个配方，0 处可自动修 |
| `library where --class TP242` | ✓ | 3 楼东·工业技术借阅Ⅱ区，来源 lib.ustl.edu.cn |
| `library zones` | ✓ | 见「数据缺口」第 3 条 |
| `remind --days 7` | ✓ | 7 天内 1 条作业截止（12-02 22:23）+ 每天的上课时间与楼栋；3 条无时间作业进 undated 明细 |
| `remind --sync`（连跑两次） | ✓ | 第一次新增 20 条、第二次新增 0 条（按 id 去重生效） |
| `remind --ics --days 30` | ✓ | 85 个事件 / **85 个 VEVENT / 85 个 UID / 85 个互不相同**；超 75 字节的行 0 条 |

## 二、未在本轮复跑（B 级：历史有成功记录）

`play`（10 次成功，2026-11-28）· `quiz`（10 次成功 / 11 次失败，失败均是「已批改」正确拒绝）·
`check`（19 次，2 成功）· `library` 其余子命令 · `feedback` · `heal --apply`

## 三、从未实跑（C 级）—— 0 条

| 命令 | 现状 |
|---|---|
| `notify` | **已实跑**（2026-11-29 02:0x）：新增 `file` 通道端到端成功（写入 outbox.jsonl 并读回校验）；`wecom` 走本地回声服务验了正控（errcode=0 → ✓）与负控（errcode=93000 → ✗ `errcode-93000`）。**5 个推送通道的「真送达」仍需用户给凭据**——传输层已证，投递目标未定。 |

**2026-11-29 02:0x 补掉的**：`play --dry-run`（exit 0，扫了 15 个知识点）、
`mcp` 的 11 个工具（见第九节，10 个真调用 + 1 个结构化拒绝）、`notify`（见上）。

## 四、本轮找到并修掉的三个缺陷

1. **`cxa library` 不在 `cxa --help` 里**（0.10.0 起就藏了）。加了第 18 项判据
   「USAGE 覆盖全部命令」，先证红（`cxa --help 里看不到：library`）再修绿。
2. **`command 白名单在 selftest 里手抄了第二份**，`library` 没进白名单 → 「有处理器」这项
   永远不会查它。改为从 `manifest.json` 派生，单一真源。
3. **`cxa chapters` 不认 `--course`**，而 `exam` / `materials` 都认。同一类操作三种写法的
   链路不一致，实测 `chapters --course 大学计算机基础2024` → exit 2。改用同一个
   `resolveCourseArg()`；修复后 exit 0、15 个知识点。
   - `play` 仍只认 `--cid/--clz`，这是**有意的**：写类命令要求显式目标，不许按名字猜。

## 五、数据缺口（平台侧真实数据的问题，不是解析失败）

1. **`chapters` 的课程进度显示「(页面未给出，可能该课无任务点)」**——该课确实可能没有
   任务点，但这一句是**猜测**。要拿一门有任务点的课复核，否则「进度为空」与「解析失败」
   分不清（三态：无数据 / 值为 0 / 解析失败）。
2. **备考档案 `exam` 只出模板**，把「要读哪几章」留给模型填。模板本身不构成交付物，
   下一轮要验证 `--out` 写盘后的文件是否可读、章节识别是否命中。
3. **`library zones` 自报：L / M / W / Y 四个一级类没有任何区间覆盖**，且 6 处
   「大区间+细分区间」需要复核 `exclude`（否则「T 类」会看上去也覆盖 TP）。
   这是数据完整性问题，`where` 对这些类会给出错误落区——目前应是「查不到」而不是「猜」。

## 六、下一轮的扩展候选（来自外部资料，待排序）参考：[Yatori](https://yatori-dev.github.io/yatori-docs/yatori-go-core/v3/capabilities.html) 的能力位设计
（CapLogin/CapCookieLogin/CapCourses/CapTree/CapStudy/CapWorks/CapExams/CapSignIn/CapQRCodeLogin），
以及 [MiXue-ChaoXing](https://github.com/MiXue-Lo/MiXue-ChaoXing)、
[Razewang/chaoxing-web](https://github.com/Razewang/chaoxing-web)、
[dsh-chaoxing-assistant](https://github.com/weichen704/dsh-chaoxing-assistant) 的功能面。

| 候选 | 为什么 | 状态 |
|---|---|---|
| 签到（位置/二维码/手势） | Yatori 矩阵里 XUEXITONG **签到为「不支持」** → 说明这条不是「没做」，而是**接口形态不同**，必须先探针再决定 | 探针未做 |
| 讨论区 / 话题回帖 | 同上，Yatori 归到 ErrUnsupported；我们连能力声明都没有 | 探针未做 |
| 直播 / 回放任务点 | 与视频任务点不同源，`play` 可能记账失败 | 探针未做 |
| 成绩 / 绩点 | 学生最高频诉求之一，且**纯只读**，风险最低 | 探针未做 |
| 能力位（capability bits） | 借 Yatori 的三段区分：**能力位 ≠ 当前账号有数据 ≠ 已登录**。我们目前用「返回空数组」表达其中两种 | 设计未做 |

**纪律**：候选进实现前先做**探针**（一次真实请求 + 存 fixture），探针失败就写「平台不支持」，
不要用空数组假装「没有数据」。

## 七、0.11.0 落地：`cxa remind`（上课 / 作业 / 考试 / 老师消息）

需求来自用户原话：「提醒签到、提醒上课（时间和地点）、提醒作业、提醒考试、提醒并记录老师发的信息」。

**怎么落地的**：不新增任何平台接口，而是把已有的三路只读数据（课表 / 通知 / 考试）合成为事件表。
- 上课 → 课表 occurrence（时间 + 楼栋 + 老师），提前 10 分钟
- 作业 → 通知正文里的「结束时间」，提前 3 小时；只有开始时间的也提醒；都没有的进 undated
- 考试 → exams 里未结束的，提前一天
- 老师消息 → 没有时间点的通知，进当日清单并可按 `--sync` 记进本地台账

**签到提醒的降级做法**：不依赖「待签到」接口（Yatori 矩阵里学习通签到是「不支持」，
我们也没探过），而是**按课表在课前提醒**——学生看到「08:00 明德楼C205」就不会漏签。
这是有意的降级，不是遗漏；真要「老师发起签到时弹一下」，得先探 `/work/` 侧有没有可读的签到状态。

**明确没做的**：常驻进程 / Windows 计划任务 / 自动推送。这三样都是持久副作用，需用户拍板。
现在的替代是 `--ics` 导出 → 手机日历自己提醒，零后台、零权限。

## 八、0.11.0 之二：`--download` 与课件正文提取（`src/dig/`）

**修掉的缺陷**：`cxa materials --download <目录>` 以前**只在 `--find` 时生效**，单独给会被静默忽略
（帮助里写着能用，跑起来一个文件都不下）。现在单独给就递归下载整门课。

**新能力**：`--extract` 把每份课件抽成 `_text/<名>.txt`（零依赖：自写 ZIP 中央目录解析 + XML 抽字）。

真账号实测（大学计算机基础2024，2026-11-29）：

| 指标 | 数 |
|---|---|
| 递归扫描到可下载文件 | 25 |
| 下载成功 | **19**（6 张图片返回 `unrecognized-content`，如实报失败） |
| 正文提取成功 | **15/19**，产物 **15 个 .txt、15 个互不相同的大小** |
| 最大一份 | `网络技术和信息安全.pptx` 1.69 MB → **12,748 字**（第 1 页含任课教师姓名，与课程列表一致——已脱敏） |
| 明确不支持 | 4 个 `.zip` 素材包、`.doc/.ppt/.xls`、图片；PDF 依赖本机 `pdftotext` |

**这一步是「出速记手册」的前置条件**：只有文件名和章号拼不出复习手册，必须读得到正文。

## 九、MCP 11 个工具的 tools/call 探针（2026-11-29 02:0x）

之前只有自检握过手（`tools/list == 11`）——那只证明**注册了**，不证明**能跑**。
真发一次 `tools/call`，结果：

| 工具 | 耗时 | 结果 |
|---|---|---|
| `cx_status` | 289ms | ✓ |
| `cx_courses` | 184ms | ✓ 16.5 KB |
| `cx_exams` | 282ms | ✓ |
| `cx_notices` | 251ms | ✓ 4 KB |
| `cx_schedule` | 284ms | ✓ |
| `cx_gates` | 308ms | ✓ |
| `cx_materials` | 516ms | ✓（courseId=246352580） |
| `cx_library` | **17ms** | ✓ 纯查表，零网络 |
| `cx_chapters` | 8.4s | ✓（开浏览器） |
| `cx_play` | 8.4s | ✓ `dryRun:true, limit:1`（**没真播**） |
| `cx_quiz` | 47s | ✓ 结构化 `{ok:false, reason:"遍历 num=0..12 没找到作业 iframe"}` —— kid 908958411 是 Word 练习不是测验，**拒得对** |

**负控**（证明校验真的在跑）：给 `cx_quiz` 传 `action:"__probe__"` →
`rpc_error: action 只能是 dump 或 submit`，1.2s。说明入参校验不是摆设。

**工具**：`node scripts/mcp-probe.mjs list` / `call <工具> @args.json`。
⚠️ 内联 JSON 会被 PowerShell 吃掉引号（`'{"a":1}'` 到 node 变成 `{a:1}`），**一律走 `@文件`**。

## 十、2026-11-29 13:2x 全量只读回归（特意从非项目目录跑）

13 条：11 条 exit 0；`check` exit 3（progress 门 fail——没给目标时这是「判不了」，应改 skip）；
`audit` 修前 exit 1「找不到 manifest.json」。

**修掉的缺陷**：`audit` / `heal` 都用 `process.cwd()` 读 `manifest.json`，用户从任意目录跑就失败。
改为按 `cli.mjs` 所在位置解析仓库根（`src/../`）；修后从 `D:\deep seek工作区3` 跑
`cxa audit --json` → `ok:true`。逐条结果见 `docs/ROADMAP.md` 第 1 节。

## 十一、2026-11-29 17:35 讨论 / 分组任务入口探针

**脚本**：`node scripts/probe-discuss.mjs <courseId> <classId> <personId>`

**讨论区真实 URL**（此前残缺，缺 `clazzid` 与 `showChooseClazzId`）：
```
/mooc-ans/bbscircle/grouptopic?courseId=&clazzid=&showChooseClazzId=&ut=s&enc=&cpi=&openc=
```

**探针结果**：页面可打开（title「XX-讨论」），bodyText 有
`回复我的 / 我的话题 / 全部话题` 三个 tab 与编辑器（添加图片/添加附件/添加录音），
但氢能燃料电池课**列表区为空**。

**结论修正**：此前记「讨论列表 JS 异步渲染抓不到」→ 更可能是**该课本来就没有讨论**。
要判定「抓不到」必须找一门**有讨论的课**再验；在拿到反例前，不把「抓不到」当事实。

**分组任务(PBL) 入口**（顺带抓到）：
```
//mobilelearn.chaoxing.com/page/renwuNew/stuRenwuList?courseid=&clazzid=&fid=&cpi=
```

**评教入口**（2026-11-29 探）：个人空间 `i.mooc.chaoxing.com` 只有
「课程 / 联盟课程 / 笔记 / 专题创作 / pbl / 收件箱 / 小组 / 通讯录 / 云盘 / 论文检测」，
**没有「教学评价」**；课程页也没有独立评价 tab（只在考试页 bodyText 里出现过「课程评价」字样）。
→ **评教因校而异**（很多学校在教务系统），不在本项目假设范围内；要做得先确认学校有学习通评教入口。

## 十二、2026-11-29 20:10 截断审计（22 处 slice）

扫 `src/*.mjs` 的 `.slice(0, N)`，逐处判断「用户可见列表截断是否显形」：

| 位置 | 结论 |
|---|---|
| `today` 的 work/exams | **修**：加 `workTotal`/`examTotal` + 「还有 N 条未显示」 |
| `courses` 的「前 12 门」 | **修**：补「（共 N 门）」 |
| `brief` 的考试倒计时（10 条） | **修**：补「…还有 N 场未列（共 N 场）」 |
| `plan` 的考试倒计时（10 条） | 已有总数（汇总「未结束考试 N 场」） |
| `signin` 的已结束（10 条） | 已有总数（「已结束活动 N 个」） |
| `undated`（5 条） | 已有总数（「N 条读到了但没有可用时间」） |
| `dup`（8 条） | 已有总数（「另有 N 道重复」） |
| `pendingQuiz`（20 条） | 已有总数（「还有 N 个没做」） |
| 诊断类（错误提示 / URL 截断 120-300 字符） | 合理截断，非列表 |

**结论**：22 处里只有 3 处缺总数（today / courses 提示 / brief），已修；其余或已有总数、或属诊断输出。

## 十三、2026-11-29 21:00 个人空间入口清单与数据状态

个人空间 `i.mooc.chaoxing.com` 把全部入口暴露在链接里（都是 `javascript:switchM('图标','<真实URL>')` 形式，
需从 href 里正则提取 http 地址）：

| 入口 | 真实 URL | 状态 |
|---|---|---|
| **收件箱** | `https://notice.chaoxing.com/pc/notice/myNotice?s=<签名>` | ✅ **已实现 `cxa inbox`**（20 条真实消息，含老师私信） |
| 消息 API | `http://msg.mooc.chaoxing.com/message/getList.json` | ❌ **502**（后端不可达），改走收件箱页面 |
| 小组 | `https://groupweb.chaoxing.com/pc/circle/circleIndex?s=<签名>` | 页面可读（「我的小组/新建小组/全部小组」），**暂无小组** |
| 笔记 | `https://groupyd2.chaoxing.com/pc/activity/activityList?s=<签名>` | 页面可读，**仅 1 条公开笔记**；详情 `noteyd.chaoxing.com/pc/<uuid>`，我的笔记本 `noteyd.chaoxing.com/pc/note_notebook/myNotebooksLatest/<id>`。价值低，未实现 |
| PBL | `http://fanyapbl.fy.chaoxing.com/pbl?s=<签名>` | 页面可读；课程内 PBL 见第十一节（两门课都「暂无任务」） |
| 通讯录 | `https://contactsyd.chaoxing.com/pc/contacts/home?s=<签名>` | 页面可读（tabs：单位通讯录/团队/关注/我关注的/关注我的）；**点「单位通讯录」后等 5 秒仍无联系人**，但能读到表头字段（邮箱/手机号/单位/描述）→ 表格结构在、数据为空（可能学校未导入或权限限制）。**不做 `cxa contacts`** |
| 云盘（新前端） | `https://pan-yz.cldisk.com/pcuserpan/index?s=<签名>` | 与 `cxa pan` 用的 **`pan-yz.chaoxing.com` 是不同域名**；疑为同一云盘的新前端。`cxa pan` 走旧域（`/opt/listres` 接口）已验证，新域未验 |
| 论文检测 | `https://dayauser.chaoxing.com/passport/login?s=<签名>` | 独立产品 + 需登录 + 付费，不做 |

**共同模式**：这些 PC 端页面都是「服务端渲染 + 列表首屏」，`protocol.goto + innerText` 就能读；
入口链接统一是 `javascript:switchM(...)`，**不能直接 goto**，必须先正则提取 http 地址。

**两个无效/未验证入口**（2026-11-29 补）：
- 「体验新版」`/mooc-ans/mycourse/studentcourse?courseId=&clazzid=&ut=s&cpi=` → 实测**重定向回个人空间**（`i.mooc.chaoxing.com/space/index.shtml`），该入口当前无效；
- 「任务」PC 入口 `//mobilelearn.chaoxing.com/widget/pcpick/stu/index?courseId=&jclassId=` → 未探（与 `cxa chapters` 的章节任务点同类）。

## 十四、chapters 的逐条完成状态：平台不提供（2026-11-29 实证）

想加 `cxa chapters --todo`（只列没做完的知识点）前先探了数据源，结论是**做不了**：

`cxa chapters --cid 267033648 --clz 154532263 --json` 实测：
- 165 个知识点，每条只有 `knowledgeId / title / classes`；
- `classes` **165 条全部是 `chapter_item`**——没有 `done / finished / complete` 之类标记；
- 全课只有一个总进度 `progress: { done: 2, total: 117 }`；
- 标题形如 `1.1 新能源的范畴 1` / `1.2 … 区别 0`——末尾的 0/1 是**该节任务点数**，不是完成状态。

→ 要拿到逐条完成状态，只能**逐章打开任务点页**（165 次导航，几分钟且极易被风控）。
**成本远高于收益**：用户看「已完成 2/117」已足够判断「还差很多」，`--todo` 不做。

**取证方式**：`node .probe/inspect-ch.mjs`（临时脚本，跑完即删；PowerShell 的 `>` 重定向是 UTF-16，不能直接用来存 JSON）。

## 十五、评教入口真实存在（**修正第十一节的旧结论**，2026-11-29 22:xx）

> **旧结论错了**：第十一节写过「课程页没有独立评价 tab → 评教因校而异，不在假设范围」。
> 用「抓课程内页全部可点元素」的方式重探，**入口真实存在**，只是不在首页 tabs 里。

**入口**（课程内页底部，不是首页 tab）：
```
/mooc-ans/coursestar?courseId=<cid>&clazzId=<clz>&edit=false
完整地址 = https://mooc1.chaoxing.com + 上面这个相对路径
（注意：域名是 mooc1，不是 mooc-ans——写成 mooc-ans.chaoxing.com 会 DNS NXDOMAIN）
```

**页面内容（戏曲身段，2026-11-29 实测）**：
```
某大学 某学生 某课程 课程门户 课程评价 平均评分：0.0
知识量   1 2 3 4 5 （课程内容是否充实，有价值）
趣味性   1 2 3 4 5 （教学过程是否有趣，吸引人）
教师参与 1 2 3 4 5 （教师是否积极参与交流和互动）
课程设计 1 2 3 4 5 （课程是否合理，形式丰富）
[发布]
```

**为什么仍然不做 `cxa evaluate`**：
1. **唯一有意义的动作是「发布」= 提交评教**——这是**写操作**（改变教师评价），属本项目禁止边界；
2. **只读信息只有一个「平均评分 0.0」**，页面上**没有「我是否已评过」的状态**——无法回答学生真正关心的「哪门课还没评」；
3. 结论：入口存在但**只读无价值、写操作被禁** → 不做，记录在此供以后翻案。

**顺带发现的另一个入口**（未实现）：
```
任务 (PC 端任务选择) //mobilelearn.chaoxing.com/widget/pcpick/stu/index?courseId=&jclassId=
```
它与 `cxa chapters` 的章节任务点是同一类东西的不同入口，暂不做（已有 chapters 覆盖）。

**方法学**：这次用「抓全部可点元素（a/button/[onclick]）而不是按关键词过滤」才发现的——
**按关键词搜会漏掉没预料到的入口**。

## 十六、ICS 导出的端到端验证（2026-11-29）

`--ics` 是把作业截止 / 考试时间写成手机日历文件，属「真实用户会做」的路径，本轮做了全链路检查：

| 命令 | 产物 | 实测 |
|---|---|---|
| `cxa work --cid --clz --ics <目录>` | `work-deadlines.ics` | **3932 B / 10 个 VEVENT**；每个事件带 `VALARM` + `TRIGGER:-PT24H`（提前 24 小时提醒） |
| `cxa examlist --cid --clz --ics <目录>` | `exam-schedule.ics` | 166 B——该课 0 场未结束考试，**只写头尾**（不是坏文件） |

**结构合规（逐项验过）**：
- `BEGIN:VCALENDAR` … `END:VCALENDAR` **成对出现**（各 1 处，VEVENT 10 处）；
- **无 BOM**：首三字节 `66,69,71` = `BEG`；
- **CRLF 行尾**——RFC 5545 要求，**这是对的**（不是 Windows 坏习惯）；
- `DTSTART:20261202T222300` **不带 Z = 本地时间**，与 `icsLocal` 的设计一致（见 `src/api/ics.mjs`）；
- `UID` 由 `simpleHash` 生成（如 `cx-work-7qpzk1-20261202T222300@chaoxing-assistant`），中文标题不进 UID。

**没验证的（不许混说）**：**没有真导入手机日历**——需要真机/日历软件。
所以只能说「文件结构合规」，**不能说「导入可用」**。

## 十七、digest（课件 → 复习手册骨架）验证（2026-11-29）

用临时课件目录（2 份 `.txt`：1 份含 2 道选择题 + 1 道判断题格式）实跑 `cxa digest --dir <目录>`：

```
扫了 2 份课件 → 2 页 / 2 道题（选择 2 / 判断 0 / 计算 0 / 问答 0）
```

**抽题链路通**，且几处「拒绝编造」值得记：
- **缺答案时不编**：`答案：课件未给答案（第 1 页）`；
- **缺口段自动列出**：「只读课件正文，不含联网的历年真题；也没 OCR 图片里的字」；
- **定位声明**：「这是骨架，不是手册——写手册、讲原理要模型来做」；
- 概况表里专设一行 **「有题无答案 0（课件本身没给，不是抽丢了）」**——把「没抽到」和「本来就没有」分开。

**一个踩到的限制**：`digest` **只认 `.txt`**，目录里只有 `.md` 时会报
`没有 .txt（应该指向 _text 目录）`——所以要先把课件正文转成 `.txt`。

**未验**：真实 _text 目录（`materials` 提取的正文）里的复杂排版——本轮用简化样本，不代表真实课件能全抽对。

## 十八、materials 下载验证（2026-11-29）

`cxa materials --course 现代仪器分析` 列 2 项 → 加 `--download <目录>` 实测：

```
递归扫描 1 个目录，可下载文件 2 个 → D:\DeepSeek\_tmp\mat-test
  ✓ 第一节高效液相特性-色谱仪.ppt  4094976 字节
  ✗ 第四节气相色谱法的分析及应用-定性与定量  http-404

✖ 下载完成：1/2
```

**几个可复用的结论**：
- 下载链路通（4.0 MB 的 ppt 完整落盘）；
- **部分失败时退出码非 0**（`✖ 下载完成：1/2`）——**不把「1 个成功」报成成功**；
- 失败的「第四节…」在**列表里就没有扩展名**，下载 404 → 疑为平台侧坏链接，不是工具问题；
- **未验**：`--extract`（PPT/PDF → `_text/*.txt` 的正文提取链路）。

## 十九、旧版 Office 格式（.doc/.ppt/.xls）不提取——已知限制（2026-11-29 实测）

`cxa materials --extract` 遇到 `.ppt` 的真实反应：

```
✓ 第一节高效液相特性-色谱仪.ppt  4094976 字节
  ✖ 正文提取失败：legacy-office-unsupported（97-2003 二进制格式（.doc/.ppt/.xls）不解析；
    请老师导出为 .docx/.pptx/.xlsx，或自己另存一份）
✖ 下载完成：1/2；正文提取 0 份 → ...\_text
```

**为什么不做**：`.ppt/.doc/.xls` 是 **OLE2 复合二进制**，文本藏在 `TextBytesAtom`（Latin-1）与 `TextCharsAtom`（UTF-16LE）里、还夹杂大量非文本结构。零依赖下强行扫可读序列，**误提取率很高**——出来的乱码会污染 `digest` 的抽题（它会把乱码当题干）。**宁可明确说不支持，也不产一份假文本。**

**现状已经给了可执行解法**（就在错误信息里）：让老师导出 `.pptx`，或**自己用 PowerPoint / WPS 打开 → 另存为 `.pptx`** → 重跑 `--extract`。

**这是文件格式限制，不是缺功能**；真要支持得引入专门的 OLE2 解析库，与「零依赖」的定位冲突——**留给用户裁决**。





