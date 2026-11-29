# 命令 live 矩阵（只读命令逐条真跑 + 形态检查）

> 由 `node scripts/probe-commands.mjs --write` 生成，2026-11-29 20:48（本地时间）。
> 通过 = exit 0 **且**数据形态对（字段是数组/数字，不是具体数值）；未提供结构的命令标「文本」。
> 写类命令（play/notify/heal/feedback/quiz）与会调模型的（exam 备考）不在此列。

| 命令 | 结果 | 耗时 | 形态 | 首行 |
|---|---|---|---|---|
| `cxa courses` | ✓ | 0.4s | ok | { |
| `cxa chapters` | ✓ | 8.8s | ok | {"ok":true,"progress":{"done":2,"total":117},"chapters":[{"knowledgeId":"1244314970","title":"1.1 新能源的范畴 1","c |
| `cxa stats` | ✓ | 19.7s | ok | {"ok":true,"totalStudents":84,"myRank":13,"done":2,"total":117,"discussions":0,"studyTimes":144,"studyDays":3, |
| `cxa signin` | ✓ | 10.5s | ok | {"ok":true,"ongoing":[],"finished":[{"id":"1000180129865","type":"签到","sub":"位置签到","endAt":"11-18 14:35","icon |
| `cxa today` | ✓ | 1.2s | ok | {"date":"2026-11-29","weekday":"周日","lessons":[],"exams":[],"work":[{"kind":"work","course":"现代仪器分析","courseId |
| `cxa work` | ✓ | 19.6s | ok | {"ok":true,"works":[{"title":"第五章 原子吸收法（2)","startAt":"2026-11-28 21:23","endAt":"2026-12-02 22:23","status":" |
| `cxa examlist` | ✓ | 19.6s | ok | {"ok":true,"exams":[{"title":"新建试卷20261102215416","startAt":"2026-11-03 18:00","endAt":"2026-11-10 18:00","sta |
| `cxa score` | ✓ | 28.8s | ok | {"ok":true,"work":{"total":10,"scored":7,"scores":[80,92,100,90,94.4,85.8,89.9],"avg":90.29999999999998,"max": |
| `cxa score` | ✓ | 56.5s | ok | {"ok":true,"file":".probe-tmp\\score-2026-11-29.csv","courses":2} |
| `cxa pbl` | ✓ | 19.7s | ok | {"ok":true,"hasTasks":false,"text":"氢能与燃料电池(专业课)-理论002 打开旧版 暂无任务","title":"分组任务"} |
| `cxa inbox` | ✓ | 19.7s | ok | {"ok":true,"messages":[{"title":"作业:《现代仪器分析》第五章 原子吸收法（2）","time":"11-28(星期六) 21:24","from":"学习通知","readCount": |
| `cxa exams` | ✓ | 0.7s | ok | { |
| `cxa notices` | ✓ | 0.4s | ok | { |
| `cxa materials` | ✓ | 0.1s | ok | {"ok":false,"error":"该命令输出人类可读文本，未提供 --json 结构","hint":"去掉 --json 运行"} |
| `cxa schedule` | ✓ | 0.5s | ok | { |
| `cxa plan` | ✓ | 0.1s | ok | {"ok":false,"error":"该命令输出人类可读文本，未提供 --json 结构","hint":"去掉 --json 运行"} |
| `cxa brief` | ✓ | 1.0s | ok | {"ok":true,"markdown":"# 2026-11-29 周日 · 第 13 周\n\n学期：2026学年 第1学期　共 11 门课 / 26 个时段\n\n## 今天\n没课。\n\n空闲：08:00-2 |
| `cxa pan` | ✓ | 0.1s | ok | {"ok":false,"error":"该命令输出人类可读文本，未提供 --json 结构","hint":"去掉 --json 运行"} |
| `cxa doctor` | ✓ | 36.6s | ok | {"ok":true,"rows":[{"id":"env","status":"pass","detail":"Node 与 Chrome 满足要求"},{"id":"auth","status":"pass","de |
| `cxa check` | ✓ | 16.1s | ok | { |
| `cxa audit` | ✓ | 0.1s | ok | { |
| `cxa library` | ✓ | 0.1s | ok | {"ok":false,"error":"library 是说明书（Markdown），未提供 --json","hint":"去掉 --json 运行"} |

**结果**：22/22 通过。
