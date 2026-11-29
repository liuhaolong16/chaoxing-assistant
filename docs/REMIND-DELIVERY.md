# 提醒怎么送到你手上（两条路，自己选）

> 一句话：**B 保底、A 补变化**。两条都打通了，命令都给你，装不装你决定。

## 先看清代价，再选

| | **A · 电脑推给你** | **B · 手机日历自己响** |
|---|---|---|
| 原理 | 电脑每 15 分钟查一次，30 分钟内要开始的事推到手机 | 导出 `.ics`，手机日历导入后由系统提醒 |
| 要不要电脑开着 | **要** | 不要 |
| 要不要网络 | 要 | 不要 |
| 老师临时改课知道吗 | **知道** | **不知道**（要重新导出） |
| 耗推送额度吗 | 耗（`ggsuper` 是 1 小时 3 条） | 不耗 |
| 可靠性 | 取决于电脑和网络 | 闹钟级 |
| 撤销 | `schtasks /Delete /TN "cxa-remind" /F` | 手机日历里删掉那个日历 |

## B · 手机日历（推荐先做这个）

```bat
node "D:\deep seek工作区3\cxstudy-toolkit\src\cli.mjs" remind --ics "E:\DeepSeek\cxstudy-digest\日历" --days 30
```

或者导全学期课表（含提前 20 分钟提醒）：

```bat
node "D:\deep seek工作区3\cxstudy-toolkit\src\cli.mjs" schedule --ics "E:\DeepSeek\cxstudy-digest\日历" --alarm 20
```

导出后命令会直接印导入步骤。要点：

1. **传到手机**：微信「文件传输助手」发给自己最省事
2. **安卓**：文件管理里点 `.ics` → 「用以下方式打开」→ 选「日历」
3. **iPhone**：点开 `.ics` → 分享 → 「添加到日历」
4. **导入到专用日历**（如「学习通」）——换课时删掉整个日历重导，不留重复
5. **同一个文件别连导两次**

时区已按 UTC 硬写（`DTSTART:...Z`），不会出现「整表偏 8 小时」。

## A · 电脑计划任务（要「有变化就通知」才装）

先确认通道通：`cxa notify test`

再手动跑一次看内容：`cxa remind --tick --window 30`

要装的话：`cxa remind --schedule windows`（**只打印命令，不替你装**）

Windows 装法（当前用户，不需要管理员）：

```bat
schtasks /Create /TN "cxa-remind" /SC MINUTE /MO 15 /TR "node \"D:\deep seek工作区3\cxstudy-toolkit\src\cli.mjs\" remind --tick --window 30" /F
```

查看 / 删除：

```bat
schtasks /Query /TN "cxa-remind" /V /FO LIST
schtasks /Delete /TN "cxa-remind" /F
```

必须知道的限制：

- 电脑**关机或睡眠期间不会提醒**
- 计划任务的输出默认看不到——失败是静默的。要留证据，把输出重定向到日志文件
- `ggsuper` 通道 **1 小时最多 3 条**，所以 tick 只在「有 30 分钟内要开始的事」时才发；同一批会合并成一条

### 只在「工作日 + 工作时段」跑（推荐）

学生真正要的是「上课日早上到晚上才提醒」，夜间和周末别响：

```bat
schtasks /Create /TN "cxa-remind" /SC WEEKLY /D MON,TUE,WED,THU,FRI /ST 07:30 /RI 60 /DU 12 /TR "<bat 路径>" /F
```

- `/SC WEEKLY /D MON…FRI` → 只在周一~周五
- `/ST 07:30` → 每天 07:30 开始
- `/RI 60` → 每隔 60 分钟一次
- `/DU 12` → 持续 12 小时 → **最后一次 19:30**（`/RI` 是「每隔」，`/DU` 才是「跑多久」）

> 这个配方也可以让工具生成：`cxa remind --schedule windows`（会按 `from/to/everyMin` 算 `/DU`）

**两个实测坑**（都是我在本机踩到才写进来的）：

1. **`/TR` 里的路径不能含空格**。`D:\deep seek工作区3\…` 这种会被 schtasks 截成
   `Command=D:\deep` + `Arguments=seek工作区3\…`——**任务建成功但永不执行**。
   办法：把 `.bat` 放在纯 ASCII、无空格的目录（如 `E:\DeepSeek\cxstudy\`），
   代码目录有空格就建一个 junction 指过去。
2. **`.bat` 必须全 ASCII**。中文注释会被 cmd 按 ANSI 解码成乱码，直接报
   `'读' is not recognized as an internal or external command`。用 `%~dp0` 或 ASCII 目录，
   不要在里面写中文路径。

## 相关命令速查

| 想干什么 | 命令 |
|---|---|
| 看两条路的对比（在终端里） | `cxa remind --delivery` |
| 看未来 N 天有什么 | `cxa remind --days 7` |
| 只推现在该提醒的（手动） | `cxa remind --tick --window 30` |
| 导出日历 | `cxa remind --ics <目录> --days 30` |
| 打印计划任务命令 | `cxa remind --schedule windows` |
| 测试推送通道 | `cxa notify test` |
