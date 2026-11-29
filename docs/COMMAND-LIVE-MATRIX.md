# 命令 live 矩阵（只读命令逐条真跑）

> 由 `node scripts/probe-commands.mjs --write` 生成，2026-11-29 15:17（本地时间）。
> 写类命令（play/notify/heal/feedback/quiz）与会调模型的（exam 备考）不在此列。

| 命令 | exit | 耗时 | 首行 |
|---|---|---|---|
| `cxa courses` | 0 | 0.3s | { |
| `cxa chapters` | 0 | 8.7s | 课程进度: 已完成任务点 2/117 |
| `cxa stats` | 0 | 19.7s | {"ok":true,"totalStudents":84,"myRank":13,"done":2,"total":117,"discussions":0,"studyTimes":47,"studyDays":3," |
| `cxa signin` | 0 | 10.5s | {"ok":true,"ongoing":[],"finished":[{"id":"1000180129865","type":"签到","sub":"位置签到","endAt":"11-18 14:35","icon |
| `cxa today` | 0 | 1.0s | {"date":"2026-11-29","weekday":"周日","lessons":[],"exams":[],"work":[{"kind":"work","course":"现代仪器分析","courseId |
| `cxa work` | 0 | 19.8s | {"ok":true,"works":[{"title":"第五章 原子吸收法（2)","startAt":"2026-11-28 21:23","endAt":"2026-12-02 22:23","status":" |
| `cxa examlist` | 0 | 19.6s | {"ok":true,"exams":[{"title":"新建试卷20261102215416","startAt":"2026-11-03 18:00","endAt":"2026-11-10 18:00","sta |
| `cxa score` | 0 | 29.0s | {"ok":true,"work":{"total":10,"scored":7,"scores":[80,92,100,90,94.4,85.8,89.9],"avg":90.29999999999998,"max": |
| `cxa pbl` | 0 | 20.1s | {"ok":true,"hasTasks":false,"text":"氢能与燃料电池(专业课)-理论002 打开旧版 暂无任务","title":"分组任务"} |
| `cxa exams` | 0 | 0.6s | { |
| `cxa notices` | 0 | 0.4s | { |
| `cxa materials` | 0 | 0.7s | 「氢能与燃料电池」资料区根目录 0 项 |
| `cxa schedule` | 0 | 0.5s | { |
| `cxa plan` | 0 | 2.3s | 刘昊龙 2026学年 第1学期 · 当前第 13 周 |
| `cxa brief` | 0 | 0.7s | # 2026-11-29 周日 · 第 13 周 |
| `cxa pan` | 0 | 9.7s | 打开 headless Chrome 抓云盘列表（约 8 秒）… |
| `cxa doctor` | 0 | 36.5s | {"ok":true,"rows":[{"id":"env","status":"pass","detail":"Node 与 Chrome 满足要求"},{"id":"auth","status":"pass","de |
| `cxa check` | 0 | 16.5s | { |
| `cxa audit` | 0 | 0.1s | { |
| `cxa library` | 0 | 0.1s | # 怎么给任意一所学校建 library.json |

**结果**：20/20 通过。
