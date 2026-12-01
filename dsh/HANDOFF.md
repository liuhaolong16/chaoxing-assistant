# 交接给 DSH：超星小助手 0.22.26（回传通道已落地）

> 版本：0.22.26 · 2026-12-01 · 仓库 `D:\deep seek工作区3\cxstudy-toolkit` · 提交 `447a8fc`
> 本文只写「接手必须知道、且代码里不一定看得出来」的事；命令细节看 `AGENT-CONTRACT.md` 与 `dsh/skills/cxstudy/SKILL.md`。

---

## 1. 一句话现状

桌面客户端「超星小助手」已经能**把状态回传给 AI**，而且回传地址可以由**对方的 AI 自己配**，不用人点界面：

- 默认、零配置：写本地事件文件 `launcher-events.jsonl`（分发友好，不依赖定时任务）。
- 可选：配置 `pushUrl` 后，每条事件 POST 一次 JSON。
- 三个配置入口同一套逻辑：`cxa push ...` / MCP `cx_push` / 本机 `POST /push`。
- 地址只存本机 `launcher.json`，不内置、不进报告、不回显完整 URL。

当前机器已安装 0.22.26 并重启生效；推送处于**关闭**状态（`pushEnabled:false`），只写本地事件。

---

## 2. 硬事实

| 项 | 值 |
|---|---|
| 仓库 | `D:\deep seek工作区3\cxstudy-toolkit` |
| 分支 / HEAD | `main` / `447a8fc`（`feat(push): AI 可自行配置回传…`） |
| 版本源 | `manifest.json`、`package.json`、`AGENT-CONTRACT.md`、`BUILD-INFO.json` 均 0.22.26 |
| 安装目录 | `D:\DeepSeek\cxstudy-app\cxstudy-assistant`（程序在 D 盘） |
| 数据目录 | `%LOCALAPPDATA%\cxstudy`（C 盘，配置/状态/事件都在这里，属正常） |
| 主进程 | `Launcher.exe`，当前 pid 196104（重启会变） |
| 本机接口 | `http://127.0.0.1:8799/status`（8799 被占会顺延到 8800–8805） |
| 事件文件 | `C:\Users\ASUS\AppData\Local\cxstudy\launcher-events.jsonl` |
| 配置文件 | `C:\Users\ASUS\AppData\Local\cxstudy\launcher.json`（含 `pushUrl`） |
| 构建产物 | `dist\cxstudy-setup-0.22.26.exe`、`dist\cxstudy-launcher-0.22.26.zip` |
| MCP | `toolkit\mcp\server.mjs`，当前 **27** 个工具，含 `cx_launcher`、`cx_push` |

> C 盘 `%LOCALAPPDATA%\cxstudy` 是**数据**不是程序；历史上 0.16.0 的 `...\cxstudy\app` 若还在，属旧安装残留，**未经用户同意不要删**。

---

## 3. 代码地图（改哪里）

| 文件 | 职责 |
|---|---|
| `launcher/Launcher.cs` | 主窗口 + 守护调用。回传相关：`eventsPath`、`pushUrl`、`RecordEvent()`、`PushEvent()`、`EmitTestEvent()`、`TrySetPushUrl()`、`PushHost()`、`StatusDict()`、`HttpLoop()`、`RespondPush()` |
| `launcher/FeatureCenter.cs` | 功能中心 9 页；`BuildPushPage()` 是「回传」页（URL 框、保存/关闭/测试/打开事件文件/看最近 10 条/复制路径） |
| `src/api/launcher-info.mjs` | 把 HTTP `/status` 与 `launcher-status.json` 合成给 AI 的一份；`mergeLauncherState` 透传 `node/cli/dataDir/eventsPath/pushEnabled/pushHost/pushApi/pushCli` |
| `src/api/launcher-push.mjs` | **本轮新增**。AI 侧配置逻辑：`pushStatus` / `setPushUrl` / `clearPushUrl` / `testPush`；在线走 HTTP，离线改配置 |
| `src/cli.mjs` | `cxa push [status\|set <url>\|off\|test]`；`cxa agent --json` 已能显示 `pushCli/pushApi` |
| `mcp/server.mjs` | `cx_push`（status/set/off/test）+ `cx_launcher` |
| `README.md` | 客户端章节已写「事件队列 + 可选 webhook + AI 可自助配」 |

**设置逻辑只有一个真相**：`TrySetPushUrl()`（C#）。HTTP 接口通过 `Invoke` 回到 UI 线程调它，保证写盘、刷新界面、写报告一致；CLI/MCP 在线时 POST 到它，离线时直接改 `launcher.json`。

---

## 4. 回传协议（接手必须守住）

### 4.1 事件文件（默认）

- 单行 JSON，`schema:1`，字段：`ts / version / machine / action / watchStatus / done / total / courseId / pushEnabled`。
- 去重键：`lastAction + "|" + status + "|" + done`，只有变化才追加。
- 超过 2MB 自动清空重开（事件不是账本，不要当审计日志用）。
- AI 读取方式：`cxa agent --json` 拿 `eventsPath`，或 MCP `cx_launcher`，或直接 tail。

### 4.2 Webhook（可选）

- 仅当 `pushUrl != ""`；每条事件异步 POST 一次，5 秒超时、**不重试**、不阻塞 UI；`pushBusy` 单飞，上一条没回就跳过本条。
- 失败只写主界面日志，不影响本地事件。
- 载荷就是 4.1 的事件 JSON（`pushEnabled:true`）。
- 地址校验：必须 `http(s)://` 且有主机名。

### 4.3 三个配置入口

```powershell
cxa push status
cxa push set http://127.0.0.1:18888/hook
cxa push test
cxa push off
```

```
MCP: cx_push { action: "status" | "set" (需 url) | "off" | "test" }
HTTP: POST /push {"url":"..."}   POST /push {"url":""}   POST /push/test
```

- 客户端在线：立即生效（`source:client`）。
- 客户端没开：`set/off` 改配置文件，下次启动生效（`source:config`）；`test` 会明确报错「先开客户端」。
- 返回只给 `pushHost`（主机名），不给完整地址；地址可能带 token。

### 4.4 分发口径（别改回去）

- **不内置任何人的 URL**，不共享、不写进报告/事件。
- **不靠每台机器建定时任务**（用户已明确否掉）。
- 每台机器各自填；换机器不串。
- 对方 AI 可从 `/status` 的 `pushCli/pushApi` 字段发现「自己能配」。

---

## 5. 构建 / 安装 / 验证（照抄）

```powershell
cd "D:\deep seek工作区3\cxstudy-toolkit"
node scripts/fix-cs-bom.mjs          # 改过 launcher/*.cs 后必须补 BOM
node scripts/bump-version.mjs patch  # 版本纪律：每次改动升版本
node scripts/build-launcher.mjs      # 出 zip+exe，5 道产物门
```

**安装前必须先关客户端**（本轮实测的坑，见 §7）：

```powershell
Get-Process Launcher -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Process "dist\cxstudy-setup-0.22.26.exe" -ArgumentList '--silent','--dest','D:\DeepSeek\cxstudy-app\cxstudy-assistant'
Start-Sleep 20
(Get-Item 'D:\DeepSeek\cxstudy-app\cxstudy-assistant\Launcher.exe').LastWriteTime  # 应是本次构建时间
Start-Process 'D:\DeepSeek\cxstudy-app\cxstudy-assistant\Launcher.exe'
```

验证：

```powershell
(Invoke-WebRequest -UseBasicParsing http://127.0.0.1:8799/status).Content
cxa agent --json
cxa push status
```

MCP 冒烟（本轮用的探针，可复用）：`D:\DeepSeek\_probe\mcp-push-probe.mjs`，输出应为 `tools=27 has_cx_push=true` + `cx_push` 返回 `ok:true, source:client`。

---

## 6. 本轮已验证的证据

1. **CLI 全链路**：`cxa push set http://127.0.0.1:18888/hook` → `cxa push test` → 本地接收器 `D:\DeepSeek\_probe\hook.json` 收到：

   ```json
   {"schema":1,"source":"cxstudy-launcher","ts":"2026-12-01 16:57:15",
    "version":"0.22.26","machine":"LAPTOP-NQ70RSVC","action":"idle",
    "watchStatus":"test","done":"0","total":"0","courseId":"267033648","pushEnabled":true}
   ```

2. `/status` 同步变为 `pushEnabled:true, pushHost:"127.0.0.1:18888"`。
3. **MCP**：`tools=27 has_cx_push=true`，`cx_push status` 返回 `ok:true, source:client, port:8799`。
4. 测试后 `cxa push off`：`/status` 回到 `pushEnabled:false`；接收器已杀，无残留。
5. 构建产物门全过：launcher 32.99MB / setup 33.10MB、内嵌 292 条、`BUILD-INFO.pkgVersion=0.22.26`、中文名命中。

---

## 7. 已知坑（都是实测，别重新踩）

1. **客户端开着时，setup 不替换 `Launcher.exe`**：只更新 `BUILD-INFO.json`，exe 的 `LastWriteTime` 仍是旧的，重启后跑的还是旧代码（但版本号会从磁盘读到新值，造成「版本对、功能没有」的假象）。→ 安装前先 `Stop-Process Launcher`，装完核对 exe 时间戳。
2. **不能用 `setup -Wait` 判断装完**：GUI 进程链会长时间挂住。以 BUILD-INFO + exe 时间戳 + `/status` 为准。
3. **版本会被并发 agent 推高**：本轮 `bump` 时从 0.22.25 直接到 0.22.26；提交前先 `git log` 看一眼，别覆盖别人。
4. **`Launcher.cs` 编译要 BOM**：改完先跑 `fix-cs-bom.mjs`，否则可能乱码/编译报错。
5. **HTTP 读请求不能只读 2048 字节**：`POST /push` 有 body；现版本按 `Content-Length` 读完再分发，别退回单次 Read。
6. **改 pushUrl 必须回 UI 线程**：`SetPushUrl` 会 `SaveConfig` + 写报告；HTTP 线程直接改会竞态。现用 `Invoke(TrySetPushUrl)`。
7. **安装包要带 `mcp` 目录**：曾经漏掉导致 `cxa mcp` 起不来；`build-launcher.mjs` 的 COPY_ENTRIES 已含 `mcp`，别删。
8. **事件去重不是「不记录」**：状态没变就不追加；要强制一条用 `cxa push test`（它清空 `lastEventKey`）。
9. **端口不是固定 8799**：被占会顺延；`launcher-push.mjs` 用 `readHttpStatusAny` 逐个探 8799–8802，`launcher-info` 候选到 8802，实际监听到 8805——新增入口别写死端口。
10. **文档数字会过期**：`dsh/skills/cxstudy/SKILL.md` 仍写「24 个工具 / 41 个命令」，实际 MCP **27** 个、`manifest.capabilities` **42** 条；`cxa audit` 的 doc-claims 门会盯这类不一致。交接后建议同步。

---

## 8. 未完成 / 建议下一步

1. **真实接收端未定**：当前只测过本地接收器；生产用飞书/EigenFlux/自建桥还没接。飞书机器人要签名，**不能把飞书 webhook 原样填进去**，需要一个转发适配器（收 JSON → 转飞书消息）。
2. **首次启动引导未做**：分发版是否在向导里引导填 URL，未定。当前靠 `pushCli/pushApi` 字段让 AI 自己发现。
3. **事件粒度未定**：现在按「动作 + 状态 + done」变化追加；是否需要「进度心跳」单独粒度，未确认（会显著增加条数）。
4. **文档同步**：README 已更新；`dsh/skills/cxstudy/SKILL.md` 的工具/命令计数、`docs/AI-CLIENT-INTEGRATION.md` 是否提到 `cx_push`，需要 DSH 接手时核对。
5. **`scripts/probe-space-tabs2.mjs` 有未提交改动**（非本轮产物），不要顺手提交/回滚，先问用户。

---

## 9. DSH 接手须知（边界）

- **可以自主做**：读代码、跑只读命令、构建、装到 `D:\DeepSeek\cxstudy-app\cxstudy-assistant`、起停客户端、跑 MCP 冒烟、改自己的文档。
- **必须先问用户**：删除/卸载任何安装目录（尤其 C 盘旧安装）、改系统配置、把产物写到 C 盘、把 URL/token 写进仓库或报告。
- **不要**：内置固定 webhook、建定时任务做回传、把完整 `pushUrl` 回显到对话/日志、把「版本号对」当成「新代码已生效」。
- **改动纪律**：升版本 + 包内版本统一 + 提交；产物不落 C 盘；`AGENT-CONTRACT.md` 与 `manifest.json` 同步。

---

## 10. 最小接手路径（5 步）

```powershell
cd "D:\deep seek工作区3\cxstudy-toolkit"
git log --oneline -3                     # 确认 447a8fc
cxa agent --json                         # 看版本/事件路径/pushCli
cxa push status                          # 确认当前是关还是开
# 要接自己的接收端：
cxa push set <你的 http(s) 地址>; cxa push test; cxa push status
```

有疑问先看：`README.md`（客户端章节）、`launcher/README.md`、`AGENT-CONTRACT.md`。
`docs/PUSH-GUIDE.md` 讲的是「cxa notify 推手机」（Bark/PushPlus），**不是**客户端的 webhook 回传，别混。
