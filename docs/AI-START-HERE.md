# 给用户的 AI：先读这一页（AI-START-HERE）

> 你拿到的是超星小助手分发包，用户已经装好或正要装。
> 先判断：你能看到安装目录才继续；只在聊天附件里、看不到本机磁盘 → 先让用户切到本机。

## 1. 先找 CLI（一键安装没把 `cxa` 加到 PATH）

默认安装目录是 `D:\DeepSeek\cxstudy-app`；没有 D 盘会装到 E 盘或用户目录。用安装目录里的
runtime + toolkit，不依赖 PATH：

```bat
"<安装目录>\runtime\node.exe" "<安装目录>\toolkit\src\cli.mjs" --version
```

如果用户已经自己配了 `cxa`，上面的长命令和 `cxa` 等价。MCP 入口是：

```text
<安装目录>\toolkit\mcp\server.mjs
```

## 2. 第一次用

```bat
"<安装目录>\runtime\node.exe" "<安装目录>\toolkit\src\cli.mjs" auth status
"<安装目录>\runtime\node.exe" "<安装目录>\toolkit\src\cli.mjs" setup
"<安装目录>\runtime\node.exe" "<安装目录>\toolkit\src\cli.mjs" check
```

`setup` 里的登录是必需项；提醒和推送都是可选项，不做也能用。

## 3. 用户要“手机提醒 / 推送”时

默认 `notify` 通道是 `file`：只写本机 `%USERPROFILE%\.cxstudy-toolkit\outbox.jsonl`，**不会弹手机**。
按这个顺序来，别跳步：

1. 先问用户要哪种：
   - iPhone → Bark（App 里复制 `device_key`）
   - Android / 微信 → PushPlus（pushplus.plus 微信扫码拿 token）
   - 企业微信 / 飞书 / 钉钉 → 对应群机器人 webhook
   - 只要 AI 自己读 → 保持 `file`，不用配
2. 让用户读 `toolkit\docs\PUSH-GUIDE.md`，自己扫码/拿 key。
3. 保存并当场真发一条：

```bat
"<安装目录>\runtime\node.exe" "<安装目录>\toolkit\src\cli.mjs" notify setup --channel <通道> --key <key>
```

4. 复验：

```bat
"<安装目录>\runtime\node.exe" "<安装目录>\toolkit\src\cli.mjs" notify test
```

判据是**用户手机真的收到**；HTTP 200 或服务端“已受理”都不算手机收到。

5. 手动看一次提醒内容：

```bat
"<安装目录>\runtime\node.exe" "<安装目录>\toolkit\src\cli.mjs" remind --tick --window 70
```

6. 装计划任务前必须用户同意。`remind --schedule windows` 只打印命令，不执行：

```bat
"<安装目录>\runtime\node.exe" "<安装目录>\toolkit\src\cli.mjs" remind --delivery
"<安装目录>\runtime\node.exe" "<安装目录>\toolkit\src\cli.mjs" remind --schedule windows
```

要真装，先在 `toolkit` 目录跑 `scripts\install-remind.mjs --from 07:00 --to 19:30 --every 30` 预演，用户同意后再加 `--yes`。

7. 不想装后台任务：导手机日历，离线也响：

```bat
"<安装目录>\runtime\node.exe" "<安装目录>\toolkit\src\cli.mjs" schedule --ics <目录> --alarm 20
```

## 4. 边界

- token 只存本机，不写进仓库、群聊、截图；每个用户用自己的通道，不能共用作者 token。
- 默认 `file` 不弹手机；要手机响必须由用户自己配通道。
- 电脑关机/睡眠期间计划任务不跑；`.ics` 是离线保底。
- 不替用户装计划任务；持久副作用必须先说清楚、得到同意。
- 完整文档：`toolkit\docs\PUSH-GUIDE.md`、`REMIND-DELIVERY.md`、`REMIND-SCHEDULE.md`；
  命令手册：`toolkit\dsh\skills\cxstudy\SKILL.md`。
