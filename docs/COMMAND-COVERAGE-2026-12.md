# 命令覆盖体检（2026-12-01）

> 回答「我们没实际跑过的功能和链路，到底有没有跑过」。
> 数据源不是手写清单，而是引擎自己写的 `usage.jsonl`（`src/evolve/usage.mjs` 每次执行完追加一行）。
> 复现：`node scripts/command-coverage.mjs`

## 结论

| 指标 | 值 |
|---|---|
| manifest 登记命令 | **38** |
| usage 记录总数 | **1750** 条 |
| 从没跑过 | **0** |
| 最后一次失败（非参数错） | **0** |
| 最后一次是参数错（不算功能缺陷） | 1（`quiz`，见下） |
| 只由 selftest 覆盖 | 1（`mcp`） |

判定四态：`never` / `selftest` / `usage`（参数错）/ `failing` / `ok` —— 不混算。

## 本轮真跑过的低频链路

| 命令 | 之前次数 | 本轮怎么跑 | 结果 |
|---|---|---|---|
| `cxa info cet` | 4 | 直接跑 | ✓ 输出四六级官方入口 |
| `cxa ext status` | 16（6 失败） | 直接跑 | ✓ 1 个 profile 可用，扩展 v0.3.1 启用中 |
| `cxa digest --dir <_text>` | 12 | 拿真实 `_text` 目录跑 | ✓ 15 份课件 → 122 页 / **77 道题**（选择 47 / 判断 19 / 计算 8 / 问答 3） |
| `cxa handout --dir <_text>` | 1 | 同上 | ✓ 生成「材料包 + 给 AI 的指令」 |
| `cxa exam --course 氢能与燃料电池` | 5（3 失败） | 直接跑 | ✓ 走通（课件 0 份是因为没先 `--download`） |
| `cxa discuss --cid --clz --cpi` | 2 | 直接跑 | ✓ 讨论页加载正常，**0 条**（与 54/54 全空的结论一致） |
| `cxa mcp` | 0 | 按 selftest 的方式 spawn + `tools/list` | ✓ 返回 **23 个工具** |

## 发现并修掉的两个「失败不显形」

### 1. 失败原因从来没落盘

`usage.jsonl` 里 6 条失败记录**`reason` 全是空字符串**。原因两个：

- `fail()` 直接 `process.exit()`，尾部那次 `recordUsage(...)` 根本跑不到；
- 很多命令是 `log('✖ ...'); return 2;`，走 **stdout** 且不经过 `fail()`。

修法（`src/cli.mjs`）：
- `fail()` 在退出前先记一次（`__usageRecorded` 防重复）；
- 包一层 `console.log/console.error`，抓 `✖ <原因>` 作为兜底 reason —— 因为本项目的失败文案统一是 `✖` 开头，但一半走 stdout。

验证：`cxa info --help` 之前记成 `ok:false reason:""`，现在记成
`ok:false reason:"未知主题「--help」。可用：cet / ncre / kaoyan / gongkao / school"`。

### 2. `cxa quiz` 缺参数时不说明缺什么

原来只打用法块，日志里就是又一次 `ok:false + reason 空`。现在先打一行
`✖ 需要 --url <作业入口URL>（或先 --cid/--clz 走模式 A）`。

## 注意：`Select-Object -First N` 会伪造失败

本轮踩到两次：`node src/cli.mjs handout ... | Select-Object -First 8` 让 PowerShell 提前关管道，
node 收到 EPIPE → 退出码非 0，看起来像命令失败；**去掉截断后 exit=0**。
所以「用管道截断输出 + 看退出码」不是可靠判据，要看完整输出或写文件再读。

## 仍未覆盖的（不是「没跑」，是需要外部条件）

| 链路 | 为什么没跑 | 触发的条件 |
|---|---|---|
| 账号密码登录的**成功**路径 | 会真写一次真凭据到本机 DPAPI | 用户自己点一次 |
| `cxa quiz --submit` 真实交卷 | 会改平台记录（成绩） | 用户明确同意后跑一次 |
| 自动签到 | 产品决策：不代签（伪造出勤） | 用户裁决 |
| 多平台（智慧树/雨课堂/MOOC） | 未实现 | 路线图 P3 |
