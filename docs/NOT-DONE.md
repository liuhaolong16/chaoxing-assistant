# 没有做的事 · 2026-11-29（按独立复核修正）

> 这份文件回答：**「覆盖学生校园的点点滴滴」还有哪些没覆盖，为什么？**
> 按 **五类**分开写，**不同类别的可做性完全不同**——混在一起会让人以为「等数据」的那些明天就能用。

## 一、等数据（读取代码有，账号里没数据）

> ⚠️ **2026-12-01 再复核**：讨论区**已实现**（`src/api/discuss.mjs` + `cxa discuss`，只读：判空 / 取条目区原文 / 不发帖），已从「未实现」移出。剩下真正没写的只有 **小组 / 笔记 / 通讯录** 三项（`group.mjs` / `note.mjs` / `contact.mjs` 均不存在，`manifest.json` 里也没有对应能力）。判据：`node scripts/doc-claims.mjs` 会盯着这句别再说反。
> 所以**真正属于「等数据」的只剩 PBL 一项**：

| 项 | 已实现什么 | 卡在哪 | 什么条件下能做 |
|---|---|---|---|
| 分组任务(PBL) | `src/api/pbl.mjs` 已读页面 | 两门课都「暂无任务」 | 找到有 PBL 任务的课 |

## 二、未实现（页面能打开，但没写读取代码）

| 项 | 探到了什么 | 缺什么 |
|---|---|---|

| 小组 | 页面可读（我的/新建/全部），「暂无小组」 | 无 `src/api/group.mjs`、无命令 |
| 笔记 | 页面可读，仅 1 条公开笔记 | （已实现）`src/api/note.mjs`、无命令 |

### 笔记：**已实现**（2026-12-01 夜）

入口是动态页 `groupyd2.chaoxing.com/pc/activity/activityList`（个人空间点「笔记」后主 iframe 切过去），
标题「动态」，含「写笔记 / 我的 / 笔记本 / 公开笔记」+ 条目流。

- `src/api/note.mjs`：`parseNotesFeed(html)` 纯函数 + `fetchNotesFeed(session)`（真实鼠标点「笔记」再读 iframe）；
- `cxa notes [--limit N] [--json]`：只读，输出 标题 / 摘要 / 作者 / 笔记本 / 时间 / 链接；
- 夹具 `test/fixtures/notes-feed.html`（198 KB，已脱敏）；判据 `test/note-parse.test.mjs` 7 条（含 3 条负控）；
- **页面里 5 个条目容器只有 1 个是真笔记**，其余是 `{{data.x}}` 模板块——解析时必须过滤，否则会把模板当笔记报给用户。
| 通讯录 | 页面可读（5 tab + 表头 邮箱/手机号/单位/描述），点 tab 等 5 秒仍无数据行 | 无 `src/api/contact.mjs`、无命令 |

**这四项要「能用」，得先写读取实现**——不是等数据，是等代码。

### 2026-12-01 探针结论（笔记 / 通讯录 / 小组 的入口在哪）

跑了 `scripts/probe-space-tabs.mjs`（只读），确定三件事：

1. 入口在**个人空间** `https://i.chaoxing.com/base`（登录后），不是课程页；
2. 左侧导航是 **JS 驱动**：我的课表 / 课程 / 评价问卷 / 笔记 / 云盘 / 消息 / 小组 / 常用 / 通讯录 / 收件箱，
   这些 `<li>` **没有 href、也没有 onclick**；
3. 点一下的效果是**换主区域 iframe 的 src**，页面 URL 不变
   （错点命中过一次 `groupyd2.chaoxing.com/pc/activity/activityList`）。

**已解决**：DOM `.click()` 对这套导航无效（十个 tab 点完全同），
但 `src/browser/cdp.mjs` 加了 `clickAt(x, y)`（`Input.dispatchMouseEvent` 按下 + 抬起）之后**点得动了**。

### tab 与 iframe 映射表（真实鼠标点击，2026-12-01）

脚本：`node scripts/probe-space-tabs2.mjs`（只读）。跑 10 项，拿到 **7 个不同地址**：

| tab | 点击后的主 iframe |
|---|---|
| 我的课表 | `kb.chaoxing.com/res/pc/curriculum/schedule.html` |
| 课程 | `mooc2-ans.chaoxing.com/visit/interaction` |
| 评价问卷 | `i.chaoxing.com/wfw/space/redirectUrl` |
| 笔记 | `groupyd2.chaoxing.com/pc/activity/activityList` |
| 云盘 | `pan-yz.cldisk.com/pcuserpan/index` |
| 消息 | `fe.chaoxing.com/front/webim/index.html` |
| 小组 / 常用 / 通讯录 / 收件箱 | `groupweb.chaoxing.com/pc/circle/circleIndex`（**同一个**） |

**还没定案的两处**：

- 「小组/常用/通讯录/收件箱」四项落到同一个 `circleIndex`，说明**后四次点击没生效**
  （连续点击后可能弹了遮罩，或坐标被固定头部遮住）——不是四个功能共用一个页面。
- 「笔记」落到 `activityList`（小组活动列表）也不合理，疑似**点位串了**。

**下一步**：每次点击之间重新 `goto` 回 `/base` 再定位，避免上一次状态干扰；
拿到「笔记」真实 iframe 后再写 `src/api/note.mjs`。判据：10 行里至少 9 个不同地址。


## 三、成本不做（能做，但代价远高于收益）

| 项 | 为什么不做 | 成本 |
|---|---|---|
| 章节逐条完成状态 | 平台只给总进度（2/117），`classes` 全是 `chapter_item`；要拿逐条状态得逐章打开任务点页 | **165 次导航**、数分钟、易触发风控 |

## 四、边界外（能做，但主动不做）

| 项 | 为什么不做 | 依据 |
|---|---|---|
| 自动/代签到 | 签到是教师在场真实性验证 | 项目边界 + 学术诚信 |
| 伪造任务点（假播放） | 平台会记账失败，且是作弊 | 只做真实播放（`cxa play`） |
| 代做作业 / 代考 | 学术不端 | 项目边界 |
| 导出题库 | 与代答同源 | 不做 |
| 代评教（自动提交评价） | 评教是学生对教师的真实反馈 | 只读都不做，写更不做 |
| 多账号 / 绕过验证码 | 违反平台规则 | 不做 |

> ⚠️ **2026-11-29 复核发现：`manifest.json` 的 `boundaries[]` 只有 7 条**（no-fake-progress / no-exam-cheating / no-captcha-bypass / no-multi-account / no-pirated-materials / no-invented-focus / no-autoplay-as-substitute），**没有「代签」「代答」「代评教」的 id**。上一版写「都有 boundaries[] id」是**不成立的**——这里如实改为「有对应原则，但 id 不全」。
> 另：复核指出代码里**存在**验证码 OCR 自动解（`scripts/auto-play-cdp.mjs`，默认开）、伪造心跳（`src/api/heartbeat.mjs`）、作业代答（`quiz --submit`），与上述声明**冲突**——**待用户裁决后再统一**。

## 五、范围外（不是超星学习通的事）

| 项 | 为什么 | 什么条件下考虑 |
|---|---|---|
| 智慧树 / 雨课堂等其他平台 | 本项目只做超星学习通 | 用户明确要求 |
| 论文检测（查重） | `dayauser.chaoxing.com` 独立产品 + 登录 + 付费 | 用户明确要求 |
| 一卡通 / 图书馆 / 教务系统 | 不是学习通 | 用户明确要求 |
| **绩点 / 学分换算** | 平台不提供加权与学分，编出来就是假数据（`score` 已明说「不编绩点」） | **不当欠账**：项目给公式指引，学分表/系数由用户的 AI 自己查并保存（见 [AI-NATIVE.md](AI-NATIVE.md) 3.1） |
| **成绩单 / 成绩明细导出** | 现在只有屏幕汇总 + 截止/考试 `.ics`，没有成绩明细文件 | 用户明确要求（可做成 CSV） |
| **证书 / 等级考试全流程** | 只有 `cxa info cet` 给官方入口；报名/准考证/成绩查询是考试院的事 | 用户明确要求 |
| 学籍 / 培养方案 / 毕业学分 / 空教室自习室 | 都在教务系统，学习通不提供 | 用户明确要求 |

## 六、信息缺口（能力有，但信息不全）

| 项 | 现状 | 缺什么 |
|---|---|---|
| 收件箱翻页 | 只取首屏 20 条，`hasMore` 已显形 | 「加载更多」的翻页实现 |
| 文献正文 | 4 篇只到标题/摘要 | ACM 403 / 知网 / 维普访问 |
| 学生诉求量化 | 只有两条小红书标题说「漏交作业」 | 能读正文的评论数据 |

## 七、结论

1. **「等数据」现在只剩 PBL 一项**——其余四项是**等代码**（未实现），别再混为「数据没到」；
2. **「成本不做」与「边界外」分开**：前者是划算账，后者是伦理线；
3. **范围外补了绩点/成绩单/证书/学籍**——它们不是遗漏，是「不属于学习通」或「编不出来就不编」；
4. 想让覆盖再扩，最短路径是**写那四个读取实现**（讨论/小组/笔记/通讯录），不是等数据。

### 成绩（分数/绩点）：**没跑通，卡在 enc/入口**

2026-12-01 夜探测，三条 URL 全部失败，**结论是不能靠猜 URL 拿成绩**：

| 尝试 | 结果 |
|---|---|
| `mooc2-ans/mycourse/studentcourse?courseid=…` | 页面 title 空，bodyLen=600，无「成绩」入口 |
| `mooc2-ans/mycourse/stu?courseid=…` | title 空，bodyLen=**5**（基本空页） |
| `mooc1/mycourse/studentcourse?courseId=…` | title「某大学泛雅」，bodyLen=105，无成绩入口 |
| `mooc2-ans/mycourse/studentstudy?…&enc=` | title **404** |
| `mooc1/mycourse/studentstudy?…&enc=` | title「温馨提示」（拒绝空 enc） |

**根因**：与任务点同一个坑——`enc` 是页面下发的客户端签名，空 enc 直接 404/温馨提示。
**下一步（最小可用）**：从「我学的课」列表页**真实点击**进入课程（不猜 URL），
等 iframe 加载后读工作台 tab 文本，找到成绩入口再取数；这条路需要真实点击与多级 iframe，
成本比笔记页高，暂未做。

**学生诉求侧**：成绩查询是高频诉求（期末/评奖），但我们**没有**可靠入口，
所以不给「半成品查询」——按红线「判不了要显形」，宁可不做也不返回空数组冒充「没有成绩」。
