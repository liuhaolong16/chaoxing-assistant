# 迭代路线图（2026-11-29 起）

> 目标：把「学生校园场景 + 学习通相关场景」逐步覆盖完整。
> 纪律：**候选进实现前先探针**（真实请求 + 留 fixture）；探针失败写「平台不支持」，
> 不用空数组冒充「没有数据」；只读能力优先，写类能力必须显式确认。

## 1. 现状快照（2026-11-29 13:30）

> ⚠️ **这是当时的快照**（24 命令 / 11 工具 / 508 单测 / 18 项自检）。**当前数字见 [STATUS.md](STATUS.md)**——数字只在一处维护，这里不重复改。

- 24 个命令 / 11 个 MCP 工具 / **508 单测全绿** / **selftest 18 项全绿**
- 最新提交：`4bc7247`（倍速守护三漏洞 + 7 条 vm 行为测试）
- 本轮**全量只读回归**（13 条，特意从非项目目录 `D:\deep seek工作区3` 跑）：

| 命令 | 结果 |
|---|---|
| `check --json` | exit=3（progress 门 fail，见问题 2） |
| `audit --json` | **修复前 exit=1 找不到 manifest**；修复后 ok:true |
| `brief` / `plan` / `info cet` / `info sources` | ✓ exit 0 |
| `library where --class TP242` / `library zones` | ✓ exit 0（3 楼东·工业技术借阅Ⅱ区） |
| `setup --dry-run --json` / `heal` 预演 | ✓ exit 0 |
| `materials --course 氢能与燃料电池` | ✓ 资料区根目录 0 项（待确认，见问题 3） |
| `chapters --cid 267033648 --clz 154532263` | ✓ 8.8s，0/117，165 个知识点 |
| `pan` | ✓ 9.8s，云盘根目录 2 项 |

## 2. 本轮回归发现的问题

1. **`audit` / `heal` 依赖 cwd**（已修）：两者都 `process.cwd()` 读 `manifest.json`，
   用户从任意目录跑就报「找不到 manifest.json」。改为按 `cli.mjs` 所在位置解析仓库根
   （`src/../`）。修后从 `D:\deep seek工作区3` 跑 `audit --json` → `ok:true`。
2. **`check` 未给目标时 `progress` 门判 fail**（待修）：没给 `--cid/--clz` 就没有
   播放前后读数，这是「判不了」不是「没通过」。按三态纪律应显形 `skip`。
3. **某课资料区 0 项**（待确认）：需要区分「课程真没有资料」/「接口形态不同」/
   「解析失败」三种情况，不能只看 0 就下结论。
4. **平台计数「不涨」**（已解决，2026-11-29 实测）：不是不记账，是之前测试只播了一部分；
   完整播完两段视频（429s/534s）平台计数 0→1、1→2，两次都 +1。详见 PROGRESS-FINDINGS 第 10 节。

## 3. 外部调研（2026-11-29）

- [Yatori 能力位设计](https://yatori-dev.github.io/yatori-docs/yatori-go-core/v3/capabilities.html)：
  CapLogin/CapCookieLogin/CapCourses/CapTree/CapStudy/CapWorks/CapExams/CapSignIn/CapQRCodeLogin；
  其中学习通**签到**标为「不支持」——说明要先探针，不能照抄。
- 开源竞品：[MiXue-ChaoXing](https://github.com/MiXue-Lo/MiXue-ChaoXing)、
  [Razewang/chaoxing-web](https://github.com/Razewang/chaoxing-web)、
  [dsh-chaoxing-assistant](https://github.com/weichen704/dsh-chaoxing-assistant)。
- [uXueScript 2.0](https://github.com/unraous/uxuescript)：脚本化学习通。
- 学生痛点（媒体调研）：[校园 App 功能重叠、广告多](https://finance.sina.cn/2025-12-09/detail-inhafmix1226488.d.html)；
  [学习通六种签到方式](https://sj.qq.com/blog/1774607874938)（位置/二维码/手势/拍照/签到码/普通）。

**从竞品/文献抽到的可借鉴点**：能力位（capability bits）把「能力存在 / 本账号有数据 /
已登录」三段分开；签到是「提醒」而非「代签」的降级路径；成绩与绩点是学生最高频诉求且纯只读。

## 4. 本轮探针记录（2026-11-29 第 4 轮）

- **作业列表**：入口藏在课程首页「作业」按钮的 `data` 属性里 →
  `https://mooc1.chaoxing.com/mooc-ans/work/getAllWork?classId=&courseId=&isdisplaytable=2&mooc=1&ut=s&enc=&cpi=&openc=`
  **可读**（标题「XX-作业」，正文「我的作业 | 待批作业 暂无内容」）。本课当前无作业，解析规则待有数据时验。
- **考试列表**：`https://mooc1.chaoxing.com/exam-ans/exam/test?classId=&courseId=&ut=s&enc=&cpi=&openc=`
  （**没有** `/mooc-ans` 前缀，带了会 404）**可读**（「我的考试 | 待批考试 暂无内容」）。
- 探针脚本：`scripts/probe-home-tabs.mjs`（抓 tab 的 onclick/data/parentHtml）。
- 结论：作业/考试成绩的**真实数据源已定位**，本课两处都空；有作业/考试时再做解析与 `cxa work`。

## 5. 学生诉求调研（2026-11-29，外部评论）

| 来源 | 学生诉求/痛点 |
|---|---|
| [央视：校园App为何越装越多](https://edu.cctv.com/2026/11/19/ARTI61jRenVkAHADZD8jgMsR261119.shtml) | 点名、长跑、饭卡、学习各一个 App——**聚合入口**是刚需 |
| [知乎：如何评价学习通](https://zhuanlan.zhihu.com/p/1946721759828095948) | 广告多/卡顿/通知找不到；想「一条命令看今天要做什么」 |
| 学习通全能助手扩展（[Firefox](https://addons.mozilla.org/zh-CN/firefox/addon/%e5%ad%a6%e4%b9%a0%e9%80%9a%e5%85%a8%e8%83%bd%e5%8a%a9%e6%89%8b/)） | 自动翻页/连播是最高频需求——我们已覆盖（play） |
| 小红书「求学陈情赋」 | 学生自嘲「课表+作业+考试+签到」四件事最耗心力 |

**由此新增功能候选**：`cxa today`（今日聚合：课表 + 待办 + 签到 + 考试倒计时 + 作业截止），
把四个高频诉求合成一条命令/一个推送（可复用提醒链）。

## 6. 扩展候选矩阵

| 候选能力 | 学生价值 | 平台风险 | 依赖接口 | 探针动作 | 优先级 |
|---|---|---|---|---|---|
| 作业列表（状态/截止） | 高 | 低 | `/mooc-ans/work/getAllWork`（已探通） | 有作业的课程上验解析 | **P0** |
| `cxa today` 今日聚合 | 极高 | 低 | 本地组合（课表/签到/考试/作业） | 用已有数据直接拼 | **P0** |
| 成绩 / 绩点查询 | 极高（只读） | 低 | `mooc2-ans` 课程页成绩 tab 或成绩接口 | 打开课程页抓成绩入口 + 一次真实请求 | **P0** |
| `check` 三态修正 | 高（判据可信度） | 无 | 本地 | 不给目标时 progress/authentic 判 skip | **P0** |
| 签到状态 / 待签到提醒 | 极高 | 中（失败=漏签） | `/work/` 侧是否有可读状态 | 先探针；探不到就维持「按课表课前提醒」 | P1 |
| 能力位（capability bits） | 高（报错更准） | 无 | 本地设计 | 把「返回空数组」拆成「无此能力/无数据/未登录」 | P1 |
| 直播 / 回放任务点 | 高 | 中 | 直播模块接口 | 探 `play` 对直播源的记账是否成立 | P1 |
| 讨论区 / 回帖 | 中 | 中（回帖是写） | 讨论区接口 | 只读探针：列表/详情 | P2 |
| 作业互评 | 中 | 中（写） | 互评接口 | 探针：互评列表与权限 | P2 |
| 成绩绩点计算器 | 高 | 无 | 本地计算 | **项目只给公式指引，系数/学分由用户 AI 自己查并存**（见 [AI-NATIVE.md](AI-NATIVE.md) 3.1） | **已做（指引）** |
| 多校适配 | 中 | 低 | 已有 library 的 `library.json` 分层 | **用一所学校打通；差异点见 [MULTI-SCHOOL.md](MULTI-SCHOOL.md)** | **已做（参考实现）** |
| **侧栏面板 / 简易 Web UI** | 中（竞品 `weichen704/dsh-chaoxing-assistant` 有侧栏面板） | 无 | 已有 CLI 输出可直接渲染 | 先做一个**只读**面板（今天/作业/考试三块） | **P3（用户没要求，先记）** |
| **成绩单导出（CSV）** | 高 | 无 | 成绩数据已在 `score` 的结果里 | 把 `score --all --json` 的结果写 CSV | **P1（用户明确要时做）** |
| **课件问答（读 `_text` 后回答）** | 高 | 低（本地文本） | `materials --extract` 已产出 `_text/*.txt` | 需要 LLM 或本地模型 | **P2（要 API key，先记）** |

## 7. 轮次计划

- **第 1 轮（本轮，已完成）**：全量只读回归；修 `audit`/`heal` 的 cwd bug；本路线图。
- **第 2 轮**：P0 成绩页探针（一次真实请求 + fixture，失败写「平台不支持」）；
          `check` 未给目标时三态修正。
- **第 3 轮**：能力位设计 + 签到探针（只读状态，不代签）。
- **第 4 轮**：直播/回放任务点探针；成绩 → 绩点计算器。
- **第 5 轮**：讨论区只读探针；按探针结果决定是否进实现。

## 8. 判据纪律（沿用既有边界）

- 候选进实现前先探针；**探针失败写「平台不支持」**，不空数组冒充。
- 只读优先；写类（提交/回帖/代签）一律显式确认，不做多账号。
- 六条硬边界不变：不伪造任务点、不做考试中答题、不绕过验证码、不做多账号、不分发盗版、不编造复习重点。
