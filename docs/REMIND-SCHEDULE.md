# 到点提醒怎么接（可分发版）

> 这份文档是给别人用的：装完这个包的人，照三行命令就能把提醒接上。
> **本项目不会自己创建任何计划任务**——`--tick` 是一次性命令，装不装、什么时候删，由你决定。

## 一条命令搞定

```
cxa remind --tick --window 70
```

- **一次**：跑完就退出，不留进程。
- **幂等**：同一条事只推一次，记录在 `~/.cxstudy-toolkit/remind-state.json`。删掉这个文件 = 重新开始提醒。
- **窗口**：`--window 70` 表示「接下来 70 分钟内开始的事」。迟到 5 分钟内也算，避免调度抖动漏掉。
- **推给谁**：走 `cxa notify` 当前配置的通道。默认 `file`（写 `outbox.jsonl`，任何 AI 客户端都能读）。

先手动跑一次，确认能通：

```
cxa remind --tick --window 1440     # 看未来一天要提醒什么
cat ~/.cxstudy-toolkit/outbox.jsonl # file 通道：看看有没有写进去
```

## 各平台怎么接（命令都在 `cxa remind --schedule <平台>` 里）

### Windows

```powershell
schtasks /Create /TN "cxa-remind" /SC MINUTE /MO 30 /TR "cxa remind --tick --window 70" /F
schtasks /Query  /TN "cxa-remind" /V /FO LIST     # 看
schtasks /Delete /TN "cxa-remind" /F              # 删
```

坑：
- `cxa` 不在系统 PATH 时，`/TR` 要换成 `.bat` 的绝对路径。
- 计划任务的输出你**看不见**。要留着排查就得重定向到日志文件，否则失败了是静默的。
- 默认「用户登录后才跑」；锁屏也要跑，得选「不管用户是否登录都运行」。

### macOS

`~/Library/LaunchAgents/com.cxa.remind.plist`，`StartInterval` 填 `1800`（秒），
`ProgramArguments` 写 `["/usr/local/bin/cxa","remind","--tick","--window","70"]`。

```
launchctl load ~/Library/LaunchAgents/com.cxa.remind.plist
launchctl unload ~/Library/LaunchAgents/com.cxa.remind.plist   # 卸载
```

launchd 里拿不到你终端里的 PATH —— `cxa` 必须写绝对路径。

### Linux

```
crontab -e
*/30 * * * * /usr/local/bin/cxa remind --tick --window 70 >> ~/.cxstudy-toolkit/remind.log 2>&1
```

cron 的环境变量很少，同样要绝对路径。

## 不想装调度器（推荐先走这条）

```
cxa remind --ics E:\DeepSeek\remind
```

导出 `.ics` → 手机日历导入 → **手机自己提醒**。零后台、零权限、零持久副作用。
缺点是「导入那一刻的数据」：作业改了截止时间要重新导一次。

## 让别的 AI 客户端也用（豆包 / 千问 / WorkBuddy）

它们不需要理解 `cxa` 的内部，只有两种接法，任选：

1. **读文件**（最省事）：读 `~/.cxstudy-toolkit/outbox.jsonl`，一行一条 JSON
   （`{ts, title, text}`）。任何能读文件的客户端都能拿到提醒内容。
2. **调命令**（要能跑 shell / 有 MCP）：调 `cxa remind --tick`，幂等，重复调不会重复推。

这就是为什么默认通道是 `file` 而不是某个群机器人——**不需要谁去连谁**，
也就不会出现「DSH 能用、豆包用不了」的情况。

## 它不会做的事（说清楚，免得误会）

- 不常驻、不轮询平台。每次 tick 都是「现在去拉一次课表/作业/考试」。
- 不在后台偷偷建任务。`--schedule` 只打印命令。
- 不替你决定推到哪里。要推到手机，得你自己配一个 webhook/token（见 `cxa notify channels`）。
