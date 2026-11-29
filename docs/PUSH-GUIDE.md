# 推到手机 · 接入指南（Bark / PushPlus 二选一）

> 目标：**电脑当终端跑，手机收通知**。
> 一句话结论：**iPhone 用 Bark**（系统推送，不依赖微信）；**非 iPhone 用 PushPlus**（微信扫码，2 分钟，不用企业、不用建群）。

## 一、选哪条通道

| 通道 | 要什么 | 手机怎么收 | 出门在外 | 适合谁 |
|---|---|---|---|---|
| **`bark`** | Bark App 里复制 `device_key` | iOS **系统推送** | ✅ | **iPhone 用户（推荐）** |
| **`pushplus`** | 微信扫码拿 token | 微信服务号**弹消息** | ✅ | 非 iPhone / 不想装 App |
| `serverchan` | 微信扫码拿 SendKey | 微信服务号弹消息 | ✅ | 备选，和 PushPlus 二选一 |
| `wecom` | 企业微信群机器人 Webhook | 企业微信弹消息 | ✅ | 已经有企业微信的人 |
| `file` | 什么都不用 | 不弹，写本地文件 | — | 让豆包/千问/DSH 自己读 |

> **别混**：`bark` 是 **iOS 官方 Bark App**（`api.day.app`）；`ggsuper` 是国产「全能消息推送」（Bark 兼容），两个不是一回事。

为什么 `file` 不做主打：**它不会响**。要"手机弹一下"，必须有一条能推到手机的通道。

## 二、PushPlus 五步（含最容易漏的一步）

### 第 1 步 扫码登录
浏览器打开 **<https://www.pushplus.plus/>** → 右上角「登录」→ 微信扫码。
不需要注册账号。

### 第 2 步 关注公众号（**漏了这步，接口成功但手机没动静**）
扫码后页面会提示关注公众号 **「pushplus 推送加」**。
这是最容易踩的坑：接口返回成功，你却什么都没收到。

### 第 3 步 复制 token
进「一对一推送」页面，页面上有一串 token（约 32 位字母数字）。

### 第 4 步 一条命令接上并当场验证

```bash
cxa notify setup --channel pushplus --key <把 token 粘这里>
```

它会**先保存、再真发一条、再报告服务端回执**。三种结局：

| 输出 | 含义 |
|---|---|
| `✖ 发送失败：code-903: Invalid user token` | token 错了（这条码是本机实测到的真实返回） |
| `✖ 发送失败：http-…` | 网络没通 |
| `✓ 服务端已受理` | 服务端收下了 —— **还没证明你手机收到** |

**判据：以你微信真的弹出消息为准。** 命令成功只代表请求被受理。

### 第 5 步 接到「到点提醒」

```bash
cxa remind --tick --window 1440      # 先手动跑：看内容对不对（未来 24 小时要提醒什么）
```

确认内容没问题，再决定要不要装计划任务：

```bash
cxa remind --schedule windows        # 只打印 schtasks 命令，不执行
```

**计划任务是持久副作用**：装了会一直在后台跑。装之前先确认 `--tick` 手动跑的结果是你想要的。

## 三、排错表（按「你看到的」查）

| 你看到的 | 真正的原因 | 怎么办 |
|---|---|---|
| `code-903: Invalid user token` | token 复制错 / 已重置 | 回页面重新复制；注意别带空格 |
| `code-999` / 没有 code | 同上，或响应不是 PushPlus 的 | 检查网址是不是 `pushplus.plus` |
| 服务端 ✓ 但微信没收到 | **没关注公众号** | 关注「pushplus 推送加」 |
| 提示额度/次数 | 免费额度用完 | 换 Server酱，或等次日 |
| `http-` 超时 | 网络到 pushplus.plus 不稳 | 重试；换网络 |
| `key 中间含空格或换行` | 复制时带上了换行 | 重新复制，**工具会自动剪首尾空白** |

## 四、安全

- token 等同于「**能给你发微信**」的钥匙。别贴进公开仓库、群聊、截图。
- 它只存在本机 `~/.cxstudy-toolkit/notify.json`（在 Windows 上 `~` 指向用户目录，本项目里它是指向 D 盘的 junction，字节在 D 盘）。
- 想停：`cxa notify set --channel file`（换回本地文件），或删掉那个 json。

## 五、给别的 AI 客户端（豆包 / 千问 / WorkBuddy）

两种接法，任选：

1. **读文件**：读 `~/.cxstudy-toolkit/outbox.jsonl`（一行一条 JSON），不依赖任何凭据。
2. **调命令**：调 `cxa remind --tick`（幂等，重复调不会重复推）。

它们**不需要**知道 PushPlus 的 token——token 只在配它的那台机器上。

## 六、给 AI 助手照着做的顺序

```
cxa notify guide pushplus                 # 1. 打印分步指南（含扫码地址）
cxa notify setup --channel pushplus --key <token>   # 2. 保存 + 立即真发 + 报回执
cxa remind --tick --window 1440           # 3. 手动跑一次，看内容
cxa remind --schedule windows             # 4. 打印装计划任务的命令（不执行）
```

失败时按第三节的表逐条查，不要反复重试同一个错误。
