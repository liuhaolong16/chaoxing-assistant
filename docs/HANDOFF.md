# 交接计划书 · 超星学习通小助手（2026-12-01 收尾）

> 给**下一个接手这个项目的 AI**读。读完你应该能：知道现在在哪、哪些坑已经踩过、
> 下一步该干什么、以及**别重复我犯过的错**。
> 人读的版本看 `README.md`；给宿主 AI 的操作手册是 `dsh/skills/cxstudy/SKILL.md`。
>
> ⚠️ **本文是 2026-12-01 的快照，里面的数字（43 命令 / 28 工具 / 807 单测）是那天的真值，
> 不要按本文改数字、也不要拿它当现状** —— 现状以 `node scripts/selftest.mjs` 与
> `docs/STATUS.md` 为准（本文故意不进交付面审计，避免被逼着改历史）。

---

## 一、现在在哪（全部核实过，不是估的）

| 项 | 值 |
|---|---|
| 版本 | **0.22.55** |
| HEAD | `deaeabc`（fix(remind): 提醒不再把「待批阅」当成「未交」） |
| 工作区 | `D:\deep seek工作区3\cxstudy-toolkit`（git，分支 main） |
| 远端 | `https://github.com/liuhaolong16/chaoxing-assistant.git`，**已全部推送**（未推 0） |
| Release | **v0.22.55** 已发布，4 个资产，digest 与本地 SHA256 逐字一致 |
| 自检 | `node scripts/selftest.mjs` → **28 项全绿** |
| 单测 | **807 条**（84 个测试文件） |
| CLI / MCP / 能力 | 43 个命令 / 28 个工具 / manifest 44 条 |
| 客户端 | 装在 `D:\DeepSeek\cxstudy-app\cxstudy-assistant`，**0.22.55** |
| 已跟踪文件 | 约 330 |

**一条命令看全貌**：`cat docs/STATUS-SNAPSHOT.md`（一页总览）。

---

## 二、环境事实（不知道这些会白折腾半天）

1. **零第三方依赖**，只用 Node 22 自带的 `fetch`/`crypto`/`child_process`。别随便加依赖。
2. **浏览器必须在用户本机跑真实 Chrome/Edge**。不许用宿主自带浏览器、虚拟桌面、沙箱、云桌面
   —— 那边没有用户的登录态，而且空闲即回收。`cxa doctor` 会告诉你哪条不通。
3. **配置目录**：`D:\DeepSeek\_cxstudy`（`CXA_HOME` 可覆盖，默认 `~/.cxstudy-toolkit`）。
4. **登录态**：`cxa auth status` 是任何异常的第一站，90% 的「没数据」是 cookie 失效。
   扫码用 `cxa auth login`；想自动重登用 `cxa auth save --user <账号> --stdin`（DPAPI 本机加密）。
5. **发布用 `gh` CLI，已登录 `liuhaolong16`**（keyring 有效），所以 AI **能自己发 Release**，
   不需要找人要账号。发布流程：
   ```bash
   git push origin main
   gh release create v<版本> dist/release/<版本>/*.exe dist/release/<版本>/*.zip \
     dist/release/<版本>/INSTALL.md dist/release/<版本>/SHA256SUMS.txt \
     --title "<标题>" --notes-file <notes.md>
   ```
   **验证发成功**：`gh release view v<版本> --json assets` 的 digest 必须与 `SHA256SUMS.txt` 一致。
6. **旧包归档**：`node scripts/clean-dist.mjs --archive E:\DeepSeek\_archive\<名> --apply`
   （copy→比大小→一致才删源；目标不能在 `dist` 内）。已归档 50 个版本 / 3223 MB 到
   `E:\DeepSeek\_archive\cxstudy-dist-20261201`。

---

## 三、这个账号的实测状态（2026-12-01）

- 任务点 **171/173 已完成（98.8%）**：3 门 100%、4 门没有任务点、1 门剩 2 个（都是**直播**）。
- **没有「视频待办」了** —— 所以想验证视频播放，得对着**已完成**的视频点跑
  （平台幂等，不重复记账），或者等一门新课。
- 全部作业里**没有一条「待做」**（都是待批阅/已完成/已过期）—— 想验证「待做仍会提醒」，
  目前只能靠单测。

---

## 四、已交付（按用户诉求排）

| 用户要的 | 现在是什么样 |
|---|---|
| 静音选项 | 客户端有开关；`cxa agent` 输出 `· 静音`；播放默认静音，`--sound` 才出声 |
| 登录二选一 | 本机填密码（DPAPI 加密）/ 扫码，客户端两个单选 |
| 客户端信息回传 AI | `/status` `/log` + `launcher-events.jsonl` + `cxa push` + `cxa agent` + MCP `cx_launcher`/`cx_push`；有 `kind: progress` 心跳 |
| 迭代完善 | 0.22.26 → **0.22.55**（那 30 个版本全在本机，含 4 类真 bug 修复） |
| 没跑过的链路全跑 | `docs/LIVE-VERIFIED-2026-12-01.md` **20 组** + 视频链路实证 |
| 找竞品/资料 | `docs/COMPETITORS-2026-12.md`（3 类）+ `docs/STUDENT-VOICES.md`（一手诉求） |
| 覆盖校园场景 | `docs/FEATURE-MATRIX.md`：26 已接 / 8 没接（写原因）/ 0 未探测 |
| 学习通还有啥没开放 | 课程门户真开一次只有 3 个入口；`enc` 真身查清（见下） |

---

## 五、**踩过的坑**（这节最值钱，逐条都是实测）

### 5.1 平台机制类

| 坑 | 真相 |
|---|---|
| `enc` 是**客户端签名** | 它是**页面下发的会话级签名，且绑定参数**——同一 enc 换 `parentId` 就拿不到数据。**不可自行构造**。想拿只能让页面自己发请求再抓 URL |
| 文档任务点 | 一个 GET 到 `/ananas/job/document` 就记账（不用播） |
| 视频任务点 | 必须真播 + 页面是 `studentstudy?...&enc=...` + 本机真实 profile。少一条就「播了不涨」 |
| **播放成功 ≠ 平台记账** | 跑完必须 `cxa check` 看计数；只看「提交成功」会骗自己 |
| 平台幂等 | 对已完成的任务点重复提交**不重复计数**——所以「提交 28 个但计数 +0」可能是正常的 |

### 5.2 云盘进目录（2026-12-01 新踩）

- `ul.dataBody_td` 上 dispatch **双击 → 不触发任何请求，而且不报错**（静默失败）
- `span.name-hover` 上 `.click()` → ✅ 有效
- 进目录后必须取**最后一条** listres；取第一条会安静地又列一次根目录

### 5.3 提醒链路（2026-12-01 修的那个 bug）

- 通知正文**不带作业状态**（只有课程名/作业名/开始时间/结束时间，标签是 **`结束时间`** 不是 `截止时间`）
  → 必须查作业页，省不掉
- 标题两边有**四处**差别，少处理一处就全匹配不上：
  全角/半角括号 · 多空格 · **作业页把长标题截断成 `新建作业2026111009 ...`** · 重发作业带「重新编辑」前缀
- 包含匹配必须加**长度差上限**，否则「第五章」会匹配到「第五章 原子吸收法（1）」

### 5.4 状态语义类（同一状态不能承担两种语义）

- 试播 `--test-seconds` 原来返回 `status:'played'`（与「播完」相同）→ 上游报「完成 1 个」而实际没做完。
  现改为独立 **`partial`**
- 改语义时**必须检查所有入口**：CLI 与 MCP 是两个会各自解释同一状态的地方，
  只改一个等于制造不一致（`cx_play` 曾把 partial 归到「failed」）

### 5.5 Windows / 工具链类

| 坑 | 做法 |
|---|---|
| PowerShell 内联 `node -e` 带引号/大括号 **必然失败** | 一律写成 `.mjs` 文件再跑 |
| `Remove-Item "a\*.mjs","*.txt"` 第二个模式按**当前目录**解析 | 多个通配模式**各自带全路径**（我因此删掉过 `llms.txt`） |
| 批量替换靠猜锚点 | 先**打印精确行**再替换；脚本对「没匹配」必须**报错计数**，不能 `if (includes)` 静默跳过 |
| 改带引号的代码块 | 用**数组 join** 拼，别手写字符串拼接（漏行首引号 → 语法错误） |
| 中文文本 | 只用 `edit`/`write`；`Get-Content -Raw` + `Set-Content` 会双层破坏 CJK |
| 客户端进程名 | 是 **`Launcher`** 不是 cxstudy；用 `*cxstudy*` 过滤会漏 |
| 装客户端「假升级」 | exe 被占用时安装器只改 `BUILD-INFO.json` → 版本号显示新的、程序还是旧的。**必须先关进程**，装完核 **exe 字节数 + 时间戳** |
| 归档命令 exit=1 | 可能是尾部 copySync 报错而**主体已完成**——**据实核对目录与体积**，别只信退出码 |

### 5.6 判据类

- **空输出算失败**：写成「没有 FAIL 就算过」在空输出时会得出相反结论
- **判据要能红**：加新门前先注入一个假数据证明它会红（`scripts/undocumented-args.mjs` 就是这么验的）
- **文档数字会被门抓住**：改了测试条数，`README.md`/`docs/STATUS.md` 的「N 条单测」不改，selftest 立刻红
- **假绿三形态**：①用错跑法（`node --test test/` 在中文路径下把目录当模块）②扫错目标（从 exe 扫明文永远读不到）③拿退出码当结论

---

## 六、明确延后的（不是「不做」，见 `docs/NOT-DONE.md`）

| 项 | 现状 | 最小可用形态 | 何时插队 |
|---|---|---|---|
| 云盘**翻页** | 只能进一层（`--path`），翻页没做：`size` 那格放的是 enc 签名 | 传 page 参数前重抓一次 enc | 用户要下载老师传到云盘的第二页以后的文件 |
| 直播任务点 | 不处理（不走视频播放链路） | 需先探清直播的记账方式 | 用户明确要求 |
| 作业代答全自动 | 只做「取题→AI 答→人确认→提交」两段式 | 已有 `cxa quiz --dump/--submit` | 用户要提高自动化程度时先谈正确率 |

---

## 七、下一步建议（按性价比排）

1. **等新课开始后用真账号跑一次完整 `cxa play`**（现在没视频待办，验证不了「真刷」）。
   跑之前：`cxa check` 记基线计数 → `cxa play --rate 1` → 再 `cxa check` 对比。
2. **云盘翻页**：接口 `page` 参数 + 每次重抓 enc，改 `listPanRoot`。
3. **直播任务点**：先手工在网页上完成一次，抓 `multimedia/log` 的请求看它记什么账，再决定做不做。
4. **提醒的定时巡检**：`cxa remind --tick` 已实现且幂等，但**装计划任务是持久副作用，必须用户点头**
   （`scripts/install-remind.mjs` 是唯一入口，`--schedule windows` 只打印命令不替你装）。

---

## 八、怎么验证（照抄就能跑）

```bash
cd "D:\deep seek工作区3\cxstudy-toolkit"

# 1) 全量自检（28 项，空输出算失败）
node scripts/selftest.mjs

# 2) 全量单测（807 条；注意别用 node --test test/，中文路径下会把目录当模块）
$files = Get-ChildItem test -Filter "*.test.mjs" | ForEach-Object { $_.FullName }
node --test @files

# 3) 参数文档门（109 个参数都要有说明）
node scripts/undocumented-args.mjs

# 4) 平台侧体检
cxa auth status          # 登录态
cxa doctor               # 各入口通不通
cxa check                # 6 道判据门

# 5) 打包与版本一致性
node scripts/pack-release.mjs --check
```

**改完必须做的三件**：`manifest.json` 同步 → 版本号升（`node scripts/bump-version.mjs patch`）
→ 重建包（`build-launcher.mjs` + `pack-release.mjs`）。少一件自检就红。

---

## 九、纪律（这个项目已经吃过教训，别放开）

1. **不落 C 盘**（本项目产品代码在 D 盘，配置在 `D:\DeepSeek\_cxstudy`）
2. **中文文本只走 `edit`/`write`**
3. **先证明判据能红，再写到绿**；禁止改测试来过
4. **写类操作必须先问**：`cxa play` / `cxa quiz --submit` / `cxa notify` / 装计划任务
5. **持久副作用只由人拍板**：定时任务、常驻进程、自动 push
6. **不编造「复习重点」**：没考纲就给证据 + 让用户自己的 AI 推断
7. **不伪造任务点完成状态、不伪造学习时长**（具体到：不构造 `multimedia/log` 上报）

---

## 十、接手第一件事

```bash
cd "D:\deep seek工作区3\cxstudy-toolkit"
node scripts/selftest.mjs        # 必须 28 项全绿；不绿先修，别在红上继续加功能
cxa auth status                  # 登录态还在不在
cxa agent                        # 客户端在不在线、什么版本
cat docs/STATUS-SNAPSHOT.md      # 一页总览
```

然后读 `docs/BACKLOG.md`（当前为空）和 `docs/NOT-DONE.md`（延后项）。
