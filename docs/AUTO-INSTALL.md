# 一键安装（给别的用户和他们的 AI）

> 目标：用户拿到本项目后，**一条命令**就能把「到点提醒」装好；拿到推送 token 后**自动接上并真发一条**。

## 给 AI 的调用契约

```bash
# 1) 先预演（不改系统），把计划念给用户听
node scripts/install-remind.mjs

# 2) 用户同意后真装（默认：工作日 07:00 起、每 30 分钟、到 19:30）
node scripts/install-remind.mjs --yes

# 3) 装完顺手配推送（会真发一条验证）
node scripts/install-remind.mjs --yes --notify ggsuper --key <32位token>

# 3') 更省事：粘一条推送地址就行（不认 token 格式，走通用 url 通道）
node scripts/install-remind.mjs --yes --push-url "https://某服务/给你的那条地址"

# 4) 看状态（只读） / 卸载
node scripts/install-remind.mjs --status
node scripts/install-remind.mjs --uninstall --yes
```

**调用纪律**：

1. **必须先跑一次不带 `--yes` 的预演**，把「装什么、什么时候跑、怎么卸」告诉用户，得到同意再加 `--yes`。
   （装计划任务是持久副作用，用户没点头不能装。）
2. 装完**不要只看脚本输出**，要确认这三行都出现：
   - `✓ Command 完整`
   - `✓ 星期 …，每 … 分钟`
   - `✓ 日志行数 N → M`（**这一行最关键**：它证明任务真的执行了，而不只是"建成功"）
3. 失败时脚本会**自动回滚**（删任务 + 删 bat），并打印原因。把原因原样告诉用户，别自己猜。

## 参数

| 参数 | 默认 | 说明 |
|---|---|---|
| `--yes` | 关 | 真装。不加就是预演 |
| `--from HH:MM` | `07:00` | 每天从几点开始 |
| `--to HH:MM` | `19:30` | 到几点结束（脚本自动算 `/DU`） |
| `--every N` | `30` | 每多少分钟检查一次 |
| `--all-days` | 关 | 默认只周一~周五；加了这个每天都跑 |
| `--name` | `cxa-remind` | 任务名（可用来装多份/测试用） |
| `--rundir` | 自动 | 放 `.bat` 的目录，**必须纯 ASCII、无空格**（也可用环境变量 `CXSTUDY_RUNDIR`） |
| `--notify <通道> --key <key>` | 无 | 装完顺手配推送；通道见 `cxa notify channels` |
| `--push-url <地址>` | 无 | **最省事**：粘一条推送地址即可（走通用 url 通道，不认任何 token 格式） |
| `--status` / `--uninstall` | — | 查看 / 卸载 |

## 它替你绕开了哪些坑（都不是理论问题）

| 坑 | 现象 | 脚本怎么处理 |
|---|---|---|
| `/TR` 路径含空格 | schtasks 把 `Command` 截成第一个空格前那段（如 `D:\my`），任务建成功但**永不执行** | 强制用 ASCII 无空格目录；项目目录不安全时**自动建 junction** 指过去 |
| `.bat` 里写中文 | cmd 按 ANSI 解码乱码，报 `'读' is not recognized` | bat 内容全 ASCII（单测断言） |
| `/DU 12` 裸小时 | schtasks 报「无效持续时间值，格式应为 [HHH]H:[m]m」 | 统一输出 `12:00` 这种格式（单测断言） |
| 60 分钟写成 `PT60M` | 验证时误判「没有重复间隔」 | 认 `PT1H` 与 `PT60M` 两种 |
| 只信 `SUCCESS` | 任务建了但跑不起来，直到某天才发现 | **回读 XML** + **真跑一次看日志增长** |

## 装完给用户的三句话

- 提醒会在**工作日 07:00–19:30** 每 30 分钟检查一次，**课开始前 40–70 分钟**推一条
- **电脑关机/睡眠期间不会推**；关机错过的不补（不会半夜补一堆）
- 想改时间/卸载：`node scripts/install-remind.mjs --uninstall --yes`，或到「任务计划程序」里删 `cxa-remind`

## 相关

- 两条送达路对比：`docs/REMIND-DELIVERY.md`
- 推送通道怎么接：`cxa notify guide <通道>`、`docs/PUSH-GUIDE.md`
