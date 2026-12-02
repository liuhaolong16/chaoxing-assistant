# 给 AI 的装载顺序（AI-安装引导）

> 你（AI）第一次接触这个项目时读这份。**读完这一页就该能动手**，不需要再翻别的。
> 机器可读的能力清单在 `manifest.json`；命令细节在 `SKILL.md`；边界在 `AGENT-CONTRACT.md`。
> **本文件不写死数字**（命令数/工具数会变），要数字就读 `manifest.json`。

---

## 0. 先判断：你在哪台机器上（装之前就能做）

**先看文件，不要先跑 `cxa`**：这时 `cxa` 还没装。

- 你能看到用户解压出来的包目录（例如 `D:\...\chaoxing-assistant-<版本>`）→ 在用户本机。
- 你只拿到聊天附件、看不到本机磁盘 → 你在云/沙箱。**停**，先让用户
  在工作任务 → 云电脑 → 添加本地电脑，切到本机再解压。
- 解压后先跑 `node src\cli.mjs doctor`（不需要安装，Windows 用反斜杠）。
  它报「本机浏览器」✓ 才继续；报云/沙箱就停。
- 装完以后才用 `cxa doctor`。

> **一键安装不会把 `cxa` 加到 PATH**。如果用户是双击 `cxstudy-setup-*.exe` 装的，
> 下面所有 `cxa` 都替换成：`"<安装目录>\runtime\node.exe" "<安装目录>\toolkit\src\cli.mjs"`。
> 安装目录默认 `D:\DeepSeek\cxstudy-app`；找不到就问用户，不要猜。

| 结果 | 含义 | 你该做什么 |
|---|---|---|
| 本机浏览器 ✓ | 你在用户自己的电脑上 | 继续 |
| 判定为云/沙箱 | 宿主给的虚拟桌面、容器、云端浏览器 | **停**。把任务切到用户本机再跑，不要在这里硬试 |

**铁律**：浏览器动作只能用**用户本机真实 Chrome/Edge**。宿主的侧边栏浏览器、`browser_use` 一类都不行——
它们没有用户的登录态，而且空闲即回收，播到一半被回收会导致平台记账缺段。

---

## 1. 装载顺序（按这个顺序读，别一次读全）

| 顺序 | 读什么 | 为什么 |
|---|---|---|
| 1 | 本文件 | 装 + 验证 |
| 2 | `manifest.json` | 有哪些能力、哪些是 `read` / `write` / `setup`、边界 `boundaries[]` |
| 3 | `SKILL.md` | 每条命令什么时候用、坏了怎么查 |
| 4 | `AGENT-CONTRACT.md` | 决策树 + 必踩的坑（**要改代码才细读**） |

---

## 2. 装（三条路，选一条；装完都要过第 3 节）

### A. 从 GitHub 直接装（**现在最省事的一条**）

```bash
npm i -g github:liuhaolong16/chaoxing-assistant#v0.23.7   # **必须带版本号**：默认分支可能落后（见下方说明）

> ⚠️ **不要省掉 `#v0.23.7`**：`github:` 形式默认拉**默认分支**，而默认分支可能落后于已发布版本。
> 想确认自己装到了哪版：`cxa --version`。

cxa --version                                      # 应当看到较新的版本号
```

> **为什么不写 `npm i -g cxstudy-toolkit`**：2026-12-02 实测 registry 上还是 **0.13.0**，
> 而仓库已到 0.23.0。npm 正式发布在等 Trusted Publisher 配置（见 `docs/RELEASE.md`）；
> 在那之前走这条 GitHub 路线，或直接用下面的离线包。装完**一定要核版本**，
> 版本对不上就换路，别继续往下走。

### B. 离线包（拉不下 GitHub / 没 npm）

> `chaoxing-assistant-<版本>-offline.zip` 是**源码/CLI 包，不含 exe**。
> 普通 Windows 用户要桌面客户端，用 C 的 `cxstudy-setup-<版本>.exe`，或 `...-windows.zip` 一键包。

```bash
# Windows：解压后先双击 check-env.cmd（只读检查），再双击 install.cmd
# macOS/Linux：
bash install.sh
cxa --version
```

`install.cmd` 会先跑环境检查：Node/浏览器/磁盘/已装版本逐项打印，硬项不过才中止。
不想装全局，可直接用包内 `start.cmd` 或 `node src\cli.mjs ...`。

### C. 桌面客户端（只用鼠标的用户）

双击 `cxstudy-setup-<版本>.exe` → 装到 `D:\DeepSeek\cxstudy-app`（没有 D 盘会自动回退到用户目录并在界面提示）。
装完客户端里有「功能中心」，可以看进度、作业、考试、资料，也能复制 AI 接入配置。

**三条路的共同判据**：`cxa --version` 有输出，且与 `manifest.json` 的 `pkgVersion` 一致。
不一致 = 装的是旧包，**不要继续**，先按第 5 节处理。

---

## 3. 装完必跑（顺序不能颠倒）

```bash
cxa auth status     # 90% 的「没数据」是登录态过期
cxa setup           # 环境 → 登录 → 验证（只有登录是必需的）
cxa check           # 判据门；红项一定带 evidence，别自己猜原因
```

`cxa setup --dry-run` 只看计划，`cxa setup --json` 拿机器可读回执。

---

## 4. 必须先问用户才能做的事

`manifest.json` 每个能力都带 `kind`：

- `read` → 直接跑
- `write` → **先说要做什么、得到同意再跑**（`play` 会真播、`notify` 会真发消息）
- `setup` → 可以直接跑，但要说清在装什么

**装计划任务/开机自启属持久副作用，只能用户拍板**；`scripts/install-remind.mjs` 不加 `--yes` 就是预演。

---

## 4.1 可选：提醒 / 手机推送（装完再问用户）

默认 `notify` 通道是 `file`：只写本机 `~/.cxstudy-toolkit/outbox.jsonl`，**不会弹手机**。
用户要“上课前手机响”时，按这个顺序，不要跳步：

1. 先让用户选通道：iPhone → Bark；Android / 微信 → PushPlus；企业微信 / 飞书 / 钉钉 → 对应 webhook；只要 AI 读 → 保持 `file`。
2. 让用户读 `docs/PUSH-GUIDE.md`，自己扫码/拿 key。
3. 保存并当场真发一条：`cxa notify setup --channel <通道> --key <key>`。
4. 复验：`cxa notify test`。判据是**用户手机真的收到**，不是 HTTP 200。
5. 手动看提醒内容：`cxa remind --tick --window 70`。
6. 装计划任务前必须用户同意：`cxa remind --schedule windows` 只打印命令，不执行；
   `scripts/install-remind.mjs --from 07:00 --to 19:30 --every 30` 先预演，`--yes` 才真装。
7. 不想装后台任务就导日历：`cxa schedule --ics <目录> --alarm 20`（离线也响）。

电脑关机/睡眠期间计划任务不跑；token 只存本机，不能共用作者 token，也不能写进仓库/截图。
完整步骤见 `PUSH-GUIDE.md`，两条路对比见 `REMIND-DELIVERY.md`，调度配方见 `REMIND-SCHEDULE.md`。

---

## 5. 常见失败（按这个顺序排查）

| 现象 | 最可能的原因 | 处置 |
|---|---|---|
| 命令不存在 | PATH 里没有 shim | 重跑 `install.sh` / 看它打印的 PATH 提示 |
| `cxa --version` 与 manifest 不一致 | 装到了旧包（npm registry 落后 / 解压了旧 zip） | 换离线包或从仓库装 |
| 所有查询都空 | 登录态过期 | `cxa auth status`，然后 `cxa auth login` |
| 浏览器起不来 / 白屏 | 没装 Chrome/Edge，或在云沙箱里 | `cxa doctor`，按提示装浏览器或切回本机 |
| 播了但进度不涨 | 平台没记账 / 不是本机浏览器 / 被风控 | `cxa check` 看 `progress` 与 `authentic` 两门 |

**完整错误库**：上面 5 条是入口；按现象查更多（登录、扩展、数据为空、提醒、客户端、MCP、历史坑）读
[`ERROR-SOLUTIONS.md`](ERROR-SOLUTIONS.md)。原则：`skip` 不是通过，`count:0` 不等于没有，HTTP 200 不等于成功。

---

## 6. 不要做的事

- 不伪造任务点完成状态与观看时长（不构造 `multimedia/log` 上报）
- 不做考试中的实时答题、不绕过验证码
- 不在云桌面/沙箱里执行浏览器动作
- 不把「我猜的」说成「查到的」：解析失败时返回 `{ok:false, reason}`，照实转告用户
