# 错误解决方案库（ERROR-SOLUTIONS）

> 给两类读者：**用户**按症状查；**拿到这个项目的 AI**按证据修。
> 原则：先分类、再跑只读判据、最后才动配置。**不要猜，不要把“取不到”说成“没有”。**
>
> 快速表在 [`TROUBLESHOOTING.md`](TROUBLESHOOTING.md)；本文是完整版，含迭代以来的真实坑。
> 安装入口在 [`AI-安装引导.md`](AI-安装引导.md)；发版问题在 [`RELEASE.md`](RELEASE.md)。

---

## 0. 30 秒分诊

| 你遇到的是 | 先跑这一条 | 看什么 |
|---|---|---|
| 还没装 / 装不上 / 双击没反应 | `check-env.cmd`（Windows，只读） | Node、Chrome/Edge、磁盘、包内版本、是否在云电脑 |
| `cxa` 命令不存在 / 版本不对 | `cxa --version` + 读 `manifest.json` 的 `pkgVersion` | 两个数必须相等；不等就是旧包 |
| 查询全空 / 登录态可疑 | `cxa auth status` | `loggedIn`、cookie 数、probe；90% 是登录过期 |
| 浏览器起不来 / 白屏 / 判定云沙箱 | `cxa doctor` | `host` 与 `extension` 两行 |
| 播了但进度不涨 | `cxa check --before <旧值> --after <新值> --total <总数>` | `progress` 与 `authentic` 两门一起看 |
| 客户端面板和命令行不一致 | `cxa doctor` 的 `versions` 行；`cxa agent --json` | CLI / 客户端 / 扩展是**三个独立产物** |
| MCP 工具看不到 / 调不动 | `cxa mcp-config --client <id>`；`node mcp/server.mjs` | 路径、node 绝对路径、客户端是否重启 |
| 项目本身可疑（改过代码/自检红） | `node scripts/selftest.mjs`；`npm run verify:all` | 空输出也算失败；看第一行红项 |

**先只读，后写入**：`auth status` / `doctor` / `check` / `audit` 都不改平台状态；`play`、`notify`、`quiz --submit` 会写，诊断阶段不要先跑。

---

## 1. 读错误的三条铁律

1. **`ok:false` 的 `reason` 原样转告**，不要改写成“可能网络问题”。项目的失败形态是 `{ok:false, reason}`，`reason` 就是证据。
2. **区分三态**：`没有数据` / `取不到` / `解析失败` 是三件事。`count:0 + ok:true` 只代表“读到了 0 条”，不代表“这门课没有”；解析失败必须带 `reason` 或 `unparsed`。
3. **`skip` 不是 `pass`**：`cxa check` / `cxa audit` 的 `skip` 是“判不了”，不是“没问题”；报告里按三态分别计数。

另外两条平台级判据：

- **HTTP 200 ≠ 成功**：下载接口无权限也可能返 200，正文是十几字节错误文案；推送接口常返 200 但 `errcode`/`code` 非 0。
- **平台记账 ≠ 命令成功**：`play` 的“提交成功”不等于“任务点变绿”；只认 `cxa chapters` 回读的平台计数。

---

## 2. 安装、环境、版本

| 现象 | 最可能原因 | 处置 | 判据 |
|---|---|---|---|
| `node` 不是内部/外部命令 | 没装 Node，或 PATH 没生效 | 装 Node 22+；装完**重开终端** | `node -v` 有输出且 ≥ v22 |
| `node` 版本低于 22 | 旧 Node | 升级到 22 LTS | `check-env.cmd` 的 Node 行 OK |
| `cxa` 命令不存在 | npm 全局 shim 没进 PATH | 重跑 `install.cmd` / `install.sh`；Windows 用 `setx` 后重开终端 | `cxa --version` 有输出 |
| `cxa --version` 与 `manifest.json` 的 `pkgVersion` 不一致 | 装到旧包；npm registry 曾长期停在 **0.13.0** | 用离线包内 `install.cmd`，或在本目录 `npm i -g .`；**不要** `npm i -g cxstudy-toolkit` | 两个版本号逐字相等 |
| 按包名装到了**别人的同名包** | npm 上有 `cxstudy-toolkit@0.13.0`、`chaoxing-assistant@1.0.2`、`cxa@0.0.3`，都不是本项目 0.23.x | 只认本包目录：`install.cmd` / `npm i -g .`；装完 `where cxa` 看解析到哪 | `cxa --version` = 包内 `pkgVersion` |
| 一条命令有好几个 `cxa`，版本各不同 | PATH 里有多个 shim（沙箱运行时 / 旧全局 / 项目内） | `where cxa`（PowerShell 用 `Get-Command cxa -All`）逐个看；关掉旧终端，用包内入口 | 解析到的 shim 与包目录一致 |
| 双击 setup 后版本号变了、程序还是旧的 | 客户端开着时 setup 只更新 `BUILD-INFO.json`，**不替换被占用的 `Launcher.exe`** | 先 `Stop-Process -Name Launcher`，再装；装完核 exe | `Launcher.exe` 的修改时间 = 本次构建时间；`/status` 的 `version` 对 |
| `setup --silent` 像卡住 | GUI 进程链会挂住 `-Wait` | 不要用 `Start-Process -Wait` 判完成；看退出码 + `BUILD-INFO.json` + exe 时间戳 | `installed: D:\...` 且 `/status` 可访问 |
| 安装被拒：不能装 C 盘 | 默认只允许 D/E | `--dest D:\你的目录`；确实要 C 盘加 `--allow-c-drive` | 安装目录在 D/E |
| 解压后 `node src/cli.mjs` 报 `MODULE_NOT_FOUND` / 找不到 `src/cli.mjs` | 不在包根目录；或压缩工具把目录层级拍平，或旧包条目用反斜杠 | 先 `cd` 到能看到 `src/cli.mjs` 的目录；再用系统自带解压；换 0.23.0+ 的新包 | 当前目录有 `src/cli.mjs`、`mcp/server.mjs` |
| 解压离线包找不到 `Launcher.exe` / 双击没反应 | **离线包是源码/CLI 包，本来就不含 exe** | 普通 Windows 用户用 `...-windows.zip` 或 `cxstudy-setup-<ver>.exe`；源码用户跑 `node src\cli.mjs` | 包内有 `src/cli.mjs`、无 `Launcher.exe` 属正常 |
| 装完 `install.ps1` 说能跑，但 `cxa --version` 还是旧版 | 旧版 smoke 只测裸 `cxa`，PATH 先命中了别的旧 shim（假绿） | 0.23.3 起会测 `npm prefix -g` 下的入口并报 PATH 冲突；旧版用 `where cxa` 自查 | 显式路径的 `cxa.cmd` 版本 = 包内版本 |
| PowerShell 里中文乱码 / 报 `Unexpected token` | `.ps1` 无 BOM，PowerShell 5.1 按 ANSI 读 | 用包内 `check-env.ps1`（已带 UTF-8 BOM）；自己写脚本也要 BOM | 中文正常显示、脚本能解析 |
| Linux/macOS 上 `npm i -g` 后找不到包 | 全局布局是 `lib/node_modules`，旧代码只认 Windows | 用 0.23.0+；或 `node src/cli.mjs` 零安装 | `which cxa` / `cxa --version` |
| 在豆包云电脑里装完不能用 | 云端没有用户本机 Chrome 登录态；浏览器动作会被拒 | 停；在工作任务 → 云电脑 → 添加本地电脑，切到本机再解压 | `cxa doctor` 的 `host` 行 = 本机 |
| 磁盘不足 / 目录不可写 | 目标盘满或被杀软占用 | 换 `--dest` 到 D/E；至少留 200 MB | `check-env.cmd` 磁盘行 OK |

---

## 3. 登录与会话

| 现象 | 最可能原因 | 处置 | 判据 |
|---|---|---|---|
| 所有查询都空，`auth status` 说会话不可用 | 登录态过期（最常见） | `cxa auth login`，同一次弹窗里完成 | `auth status` 的 `loggedIn:true` |
| 登录浏览器弹出，登录完不继续 | 扫了别的账号 / 登录页被风控 | 重跑 `cxa auth login`，不要换窗口 | 命令自己返回，不是关窗口 |
| 换机器后全空 | cookie 不跟机器走 | 新机器重新登录 | 新机器 `auth status` 通过 |
| `enc 无效` | `enc` 是页面下发的会话级签名，绑定参数 | 不要复用/自己构造；走 `play` / `chapters` / `pan` 让程序现取 | 命令内部现取成功 |
| 验证码过不去 | 平台风控，不是程序 bug | 按 [`CAPTCHA-AI-HELP.md`](CAPTCHA-AI-HELP.md) 人工协助；**不绕过** | 人工完成，程序继续 |
| 登录后仍提示未登录 | 登录写到了别的 profile / 数据目录 | 看 `cxa agent --json` 的 `dataDir`；不要同时开多个客户端抢写 | `dataDir` 与实际配置目录一致 |

---

## 4. 浏览器与扩展

| 现象 | 最可能原因 | 处置 | 判据 |
|---|---|---|---|
| `doctor` 的「本机浏览器」红 | 没装 Chrome/Edge，或非标准路径 | 装浏览器；或 `CX_CHROME_PATH=<exe 绝对路径>` | `doctor` 的 `env` / `host` pass |
| 报「在云/沙箱里不能跑」 | `DOUBAO_SANDBOX_TYPE` 非 `Local`，或宿主虚拟桌面 | 切回用户本机；受控调试才 `CXA_ALLOW_CLOUD=1` | `doctor` `host` = 本机 |
| 窗口最小化后截图全白 | 视口被压到 300×150 | 程序会自动 `Emulation.setDeviceMetricsOverride`；仍白加 `--headed` | 截图有内容 |
| `Page.captureScreenshot` 偶发超时 | 慢机器 CDP 截图超时 | 程序已重试 4 次；持续失败降 `--rate` 重跑 | 重跑成功 |
| 扩展装着但心跳拿不到 | 扩展没注入 / 没打开学习通视频页 | 打开视频页；在 `chrome://extensions` 里 Reload 解压加载的扩展 | `cxa ext status` 能读到版本与心跳 |
| `doctor` 的 extension 说「版本未知」，`cxa ext status` 却报 v0.3.1 | 旧版 `doctor` 用路径目录名推版本，解压加载推不出 | 0.23.2 起两处一致；旧版以 `cxa ext status` 为准 | 两处版本一致 |
| 扩展版本与仓库不一致 | 扩展是第三个独立产物，`git pull` 不会更新已加载扩展 | Reload 扩展，或重装 setup | `doctor` extension 行 pass |
| 端口 8799 连不上 | 端口被占，客户端顺延 | 看 `/status` 的 `httpPort`；候选 8799→8800…8805 | 实际端口返回 JSON |

---

## 5. 播放与任务点

| 现象 | 最可能原因 | 处置 | 判据 |
|---|---|---|---|
| 播完了进度没涨 | 平台没记账：非本机浏览器 / 风控 / 播的是别人会话 | `cxa check --before <旧> --after <新> --total <总数>`，看 `authentic` 门 | `progress` 与 `authentic` 都 pass |
| 倍速自己掉回 1x | 平台在 `ratechange`、换源、重建 `<video>` 时重置 | 程序有守护；看它报「被打回 N 次 / 纠回 N 次」 | 统计非零且最终倍速保持 |
| 文档任务点滚到底也不记账 | 文档任务点不是“看完”触发 | 走 `cxa play`，它对文档任务点单独发 GET | `chapters` 回读计数 +1 |
| 提交任务点但状态没变 | 提交是两步：`btnBlueSubmit` → `#popok` | 用 `cxa quiz --submit`；不要自己点一步 | 平台回读已提交 |
| 视频画面是乱码方块 | 字体反爬（私有区字符） | 不要解析文本，走截图 | 截图可读 |
| 已完成的任务再播一次 | 平台幂等，重复不记账 | 正常；判断真涨看前后差值 | 前后计数差 |
| 播放中途窗口被回收 | 云/沙箱空闲回收 | 只能在本机跑；不要在云端长播 | 本机进程持续 |

---

## 6. 数据与解析

| 现象 | 最可能原因 | 处置 | 判据 |
|---|---|---|---|
| `materials --find 课件` 0 条 | 旧实现只比文件名；或这门课真没有 | 现在比完整路径且目录也算命中；仍 0 条看课程是否正确 | 输出 `files:[]` + 无 `reason` |
| `chapters` 返回 `count:0` 且 `ok:true` | 旧版把“解析失败”也返回 0 章 | 0.23.2 起带 `reason` / 区分空与失败；旧版换新包 | `ok:true, count:0, reason:null` = 真空 |
| 课表 UID 撞车 | 非超星平台课 `courseId=0` | 程序用课程名哈希兜底；自己写脚本别只用 courseId | UID 唯一 |
| 通知课程名为空 | `courseName` 藏在 `cparams.funConfig.content` 三层 | 程序两层都认；自己解析别只看顶层 | 课程名非空 |
| 云盘只列前几条 | `pan` 只读根目录第一页，翻页要重取 `enc` | 看输出「共 N 项，本页 M 项」；子目录是延后项 | 条目数与本页一致 |
| PBL 一直「暂无任务」 | 账号里真没有分组任务 | 是“没有”，不是“取不到”；换有 PBL 的课验证 | `hasTasks:false` 且无 `reason` |
| 讨论区 0 条 | 可能真没有帖子 | 新版区分「真·空」与解析失败；看 `empty` / `unparsed` | `empty:true` 才是真没有 |

---

## 7. 提醒、日历、推送

| 现象 | 最可能原因 | 处置 | 判据 |
|---|---|---|---|
| 手机日历整表偏 8 小时 | `.ics` 用 `TZID` 但缺 `VTIMEZONE` | 程序已改 UTC（`DTSTART:...Z`）；自己生成照做 | 导入后时间对 |
| 日程导进去不响 | 没 `VALARM` | 程序每个 VEVENT 都加；自己写要补 | 到点有提醒 |
| 计划任务建了但从不跑 | `schtasks /TR` 路径按空格截断 | 用纯 ASCII、无空格目录（`--rundir`）；程序会建 junction 绕开 | 任务能触发 |
| 提醒只报“有作业”不说是哪门 | 旧版把「待批阅」当「未交」 | 0.22.55 已修；核版本，看 `cxa remind --json` 的 `status` | 待批阅不进待办，仍能在 `work` 列出 |
| 同一条提醒反复推 | 去重键/台账没对上 | 看 `remind-state.json` / outbox；按事件 id 去重，不按标题 | 同 id 只推一次 |
| `notify` 返回 200 但没收到 | HTTP 200 但业务码非 0 | 看 `errcode` / `code`；按通道文档配 | 业务码 0 |
| 飞书 webhook 填了不工作 | 飞书机器人要签名，不能把 webhook 原样填 | 需要转发适配器；或先填本地接收器测 | 接收端收到 JSON |
| 客户端 `/push/test` 报错 | 客户端没运行 / 地址不是 POST | 先启客户端；`cxa push test` 只在客户端在线有效 | 事件队列新增一条 test |

---

## 8. 客户端、MCP、AI 接入

| 现象 | 最可能原因 | 处置 | 判据 |
|---|---|---|---|
| 客户端版本与命令行不一致 | CLI / 客户端 / 扩展是三个独立产物 | `cxa doctor` 的 `versions` 行；按提示重装 setup 或 `git pull` | 三处版本一致 |
| 新包装完，`cxa agent` 报的却是旧版本 / 旧端口 | 本机还开着旧实例，`cxa agent` 读的是先占端口的那个 | 先看 `cxa agent --json` 的 `pid` / `path` / `port`；停掉旧 `Launcher`，只留新装那个 | `version`、`versionDrift.engine` 都等于新包版本 |
| 命令行有新功能，客户端面板没有 | 只升了 CLI，没重装客户端 | 重装同版本 setup；核 exe 时间戳 | 面板出现新入口 |
| 客户端显示版本对、功能没有 | 运行中安装只改 `BUILD-INFO` | 关 `Launcher` 再装，核 exe | exe 时间戳 = 构建时间 |
| MCP 工具看不到 | 配置路径错 / 没重启客户端 / 客户端不支持 | `cxa mcp-config --client <id>` 重新生成；完全退出再开 | 能调出 `cx_status` |
| MCP 一调就失败 | 登录态过期 / node 路径不对 | 先 `cxa auth status`；`command` 用 node 绝对路径 | `cx_status` 返回 `ok:true` |
| `cx_install` 永远失败 | 旧版探测 `install-node.mjs`（不存在） | 0.23.0 起改为任一安装入口；用 `pkg` 指向解压目录 | `check:true` 只回 `wouldRun`，不改盘 |
| `cx_install` 调用后一直不返回 / 像挂死 | 旧版在 Windows 走 `install.cmd`，结尾 `pause` 等按键，AI 非交互调用会挂 | 0.23.3 起 MCP 直连 `install.ps1`，不经过 `pause`；旧版改用 `node src\cli.mjs` 或 `install.ps1` | 调用返回 `code:0` 或在超时前明确失败 |
| 客户端数据目录和官方学习通撞名 | 旧版写 `%LOCALAPPDATA%\cxstudy` | 0.23.0 起改 `cxstudy-assistant` 并幂等迁移；**旧目录里官方文件不要删** | `cxa agent --json` 的 `dataDir` 是新目录 |
| AI 读到的文档是旧版 | 包/仓库版本不一致，或 npm 旧包 | 核 `manifest.json` 的 `pkgVersion`；用包内 `llms.txt` / `AI-安装引导.md` | 文档版本 = 包版本 |
| AI 按说明书装成 0.13.0 | 旧说明书让跑 `npm i -g cxstudy-toolkit` | 0.23.1 起已改：不要用 registry 那条；用包内 `install.cmd` / `npm i -g .` / 零安装 | `cxa --version` = 包版本 |

---

## 9. 发版、开发、自检

| 现象 | 最可能原因 | 处置 | 判据 |
|---|---|---|---|
| `selftest` 某项红 | 改命令/版本/文档后没同步 `manifest.json` 或快照 | 按红项提示补；`manifest` 是能力真源 | 自检全绿（项数以 selftest 打印为准） |
| `verify:all` 在 fresh-install 偶发红（ENOENT 找不到 tgz） | npm 自己的锁/网络抖动；重试白名单未含 ENOENT | 单跑 `node scripts/fresh-install-test.mjs`；绿了就重跑全链 | 单跑 4/4，全链 15/15 |
| 文档数字互相矛盾 | 命令/工具数散在多份文档 | 以 `manifest.json` 为准；改完跑 `verify:all` 的 doc 门 | 文档数字与 manifest 一致 |
| 离线包在 Linux 解不开 | 旧包条目是反斜杠 | 用 0.23.0+ 的自写 zip（固定 `/`） | `unzip -l` 全是 `/` |
| 发出去的包和 tag 不一致 | 先打 tag、后改代码；或先构建、后提交 | 先提交 → 再构建 → 核 `BUILD-INFO`/exe → 再打 tag；tag 后不再改 | tag 提交 = 产物源码 |
| npm 上版本落后 | CI publish 没成功 / registry 仍是 0.13.0 | 走 GitHub 或离线包；不要把 registry 当最新 | `npm view` 与仓库版本对比 |
| 包内路径写死维护者机器 | 开发时用了绝对路径 | `verify:all` 的 local-paths 门会红；改成相对/环境变量 | 门绿 |

---

## 10. 历史坑档案（迭代以来真实发生过）

| 版本/时间 | 现象 | 根因 | 现状 / 防法 |
|---|---|---|---|
| 0.16.x | 离线包在 Linux/macOS 解压出一堆平铺怪名 | `Compress-Archive` 把 268/268 条目写成 `\` | 0.23.0 自写 zip，条目固定 `/`；旧包换新 |
| 0.22.x | 客户端数据目录 `%LOCALAPPDATA%\cxstudy` 与官方学习通撞名 | 卸载学习通可能连带删推送配置 | 0.23.0 改 `cxstudy-assistant` + 幂等迁移；旧目录不删 |
| 0.22.x | 运行中装 setup，版本号变了功能没有 | 占用中的 `Launcher.exe` 不被替换，只改 `BUILD-INFO` | 先关 Launcher 再装；核 exe 时间戳/大小 |
| 0.22.x | `/push` 收到的 body 被截断 | HTTP 循环只读固定 2048 字节 | 已按 `Content-Length` 读完；旧版重装 |
| 0.22.x | 端口只探到 8802，实际可到 8805 | 候选表不一致 | 看 `/status` 的 `httpPort`；不要写死 |
| 0.22.55 | 提醒把「待批阅」当「未交」 | 提醒链路只读通知附件，不读作业页状态 | 已修：标题归一化 + 只让“待做”进待办；`skippedWork` 可核对 |
| 0.23.0 | npm 上一直是 0.13.0，CI publish 从未成功 | 打包体积门量错（解包体积 vs tarball） | 改用压缩体积；分发走 GitHub/离线包 |
| 0.23.0 | `cx_install` 永远失败 | 探测条件要求不存在的 `install-node.mjs` | 改为任一安装入口；`check:true` 只回 `wouldRun` |
| 0.23.0 | 陌生人 npm 安装测试偶发 ENOENT | npm 锁/网络抖动；重试白名单未含 ENOENT | 单跑绿；全链重跑；已知门的小毛病 |
| 0.23.0 | 文档里的命令/工具/能力数互相矛盾 | 改命令没同步文档 | 以 `manifest.json` 为准；doc 门盯着，三处必须同步 |
| 0.23.1 | 说明书让 AI 跑 `npm i -g cxstudy-toolkit`，装成 0.13.0 | 生成器里的旧命令没跟分发渠道同步 | 已改为“不要用 registry 那条”，走包内安装/零安装 |
| 0.23.2 | `chapters` 的 0 条与解析失败长得一样 | 旧实现返回空章节不带 `reason` | 已区分 `ok:true,count:0` 与 `ok:false,reason` |
| 0.23.2 | `doctor` 说扩展版本未知，`ext status` 报 v0.3.1 | doctor 用目录名推版本，解压加载推不出 | 两处统一；旧版以 `ext status` 为准 |
| 0.23.3 | 冷启动实测：MCP 仍教 AI 装 0.13.0；`install.ps1` 只测裸 cxa 造成假绿；离线包 0 个 exe | 代码里的安装建议没跟分发渠道同步；smoke 读的是 PATH 第一个 cxa；源码包被当成“完整包” | 已修：MCP 改 `npm i -g .`；smoke 测包内 CLI + `npm prefix -g` 入口；新增 Windows 一键包，文档明确源码包不含 exe |
| 0.23.2 | 本错误库 | 用户/AI 遇到报错只能翻聊天记录 | 本文按症状 + 历史归档；随包和说明书一起发 |

---

## 11. 已知限制（不是故障，别误诊）

| 现象 | 真相 | 怎么处理 |
|---|---|---|
| `cxa play --help` 报缺参数 / 未知参数被静默忽略 | 参数解析层还没统一（评审 P2 #2，未修） | 以 `USAGE` / 文档为准；不要靠拼错参数试探 |
| MCP 返回有时有 `ok`、有时只有 `personId/progress`、失败是 `error` | 三种信封混用（P2 #5，未统一） | 调工具的 AI 要兼容三种；不要假设一定有 `ok` |
| `cxa audit` 有 `skip` 项 | 跳过是“判不了”，不是“通过” | 报告按三态写；要减少跳觉得补判据 |
| `cxa chapters` 对某课返回 0 | 新版会带 `reason` 区分空/失败；旧版分不清 | 先核版本；旧版不要断言“没有知识点” |
| 端口不是 8799 | 8799 被占会顺延 | 读 `/status` 的 `httpPort`，不要写死 |
| 离线包里的 npm 安装路径在 POSIX 是 `lib/node_modules` | npm 全局布局差异 | 用 0.23.0+；或零安装 |
| GitHub 连接超时 | 网络环境，不是包坏 | 用离线包；不要把“拉不下 GitHub”判成项目故障 |

---

## 12. AI 处置协议（拿到本项目的 AI 按这个走）

1. **先分类**：装不上 / 版本不对 / 登录 / 浏览器 / 数据 / 提醒 / 客户端 / MCP。分类错了，后面全错。
2. **先只读**：`check-env.cmd`（未装时）→ `cxa auth status` → `cxa doctor` → `cxa check`。诊断阶段不跑 `play` / `notify` / `quiz --submit`。
3. **读原文**：`{ok:false, reason}` 原样转告；不要把 `skip` 说成通过，不要把 `count:0` 说成“没有”。
4. **核三版本**：CLI `cxa --version`、客户端 `/status` 的 `version`、扩展 `cxa ext status`；三者独立，别只升一个。
5. **最小可逆动作**：重开终端 → 重新登录 → Reload 扩展 → 重装同版本客户端。**不要**先删数据目录、不要关杀软、不要改 `manifest.json` 版本号。
6. **仍不行就收证据**：按第 13 节模板收集，告诉用户卡在哪一步；不要编一个“已修复”。

**绝对不要建议**：

- 用豆包/宿主侧边栏浏览器去点学习通页面（假绿，且没有登录态）；
- 在云电脑里长播（空闲回收会导致记账缺段）；
- 绕过验证码、伪造任务点、考试中答题；
- 把 `npm i -g cxstudy-toolkit` 当最新版安装（registry 是 0.13.0）；
- 为了“清干净”删除 `%LOCALAPPDATA%\cxstudy` 里的官方学习通文件。

---

## 13. 报错收集模板（贴给 AI 或提 issue）

```text
版本：cxa --version = ____；客户端 /status version = ____；扩展 cxa ext status = ____
系统：Windows/macOS/Linux；Node = ____；是否本机（不是云电脑）= ____
命令：____（完整命令行，含参数）
现象：____（原文报错/截图；不要只写“不能用”）
已跑：auth status = ____；doctor = ____；check --json = ____
数据目录：cxa agent --json 的 dataDir = ____
最近改动：装了什么 / 升了什么 / 改了什么配置 = ____
```

> 维护规则：新坑先补进 [`BACKLOG.md`](BACKLOG.md) 或对应版本 CHANGELOG，再在本文件加一行“现象 → 根因 → 防法”。
> 同一事实只写一处，其他文档引用本文，避免再次出现“三份文档三个数字”。
