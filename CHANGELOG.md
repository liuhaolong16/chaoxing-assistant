# 变更记录

格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)。
版本号按 [语义化版本](https://semver.org/lang/zh-CN/)。

---

## [0.24.5] - 2026-12-03

> 0.24.4 能告诉你“扩展旧了”，但仍要手点重载；同学不点，页面就一直在跑旧 content script。
> 这一版让扩展自己读磁盘版本：发现安装包已换成新版，且当前没有正在看/暂停的视频，就自动 reload。

### Added
- **扩展磁盘版本自探测**（0.3.7）：每分钟读一次 `manifest.json`，优先 `getPackageDirectoryEntry`，失败再用 `fetch(..., {cache:'no-store'})` 兜底。
- **无视频时自动 reload**：先向课程页发 `cx.isBusy`；有正在播放或暂停的视频就记 `deferred-busy`，等下一分钟；没有视频才 `chrome.runtime.reload()`。
- **`extension/selfupdate-policy.mjs`**：只允许“磁盘版本 > 当前运行版本”时自更新，不允许同版本、降级或空版本动作。
- **测试**：新增 `test/extension-selfupdate.test.mjs`，覆盖版本比较、权限门、background 接线、content 忙闲回复。

### Changed
- `extension/manifest.json` 增加 `alarms` 权限；扩展版本 0.3.7。
- `extension/content.js` 顶层回复 `cx.isBusy`；`remoteFrames` 记录子 frame 的 `paused`，暂停中的视频不会被当成空闲。
- 产品版本 0.24.5；单测 915 条（908 通过 / 0 失败 / 7 跳过）。

### Known
- 0.3.3 → 0.3.7 的第一次升级仍必须在 `chrome://extensions` 手点一次“重新加载”；旧版本里没有自更新代码。
- 如果用户长时间停在视频页，更新会一直 `deferred-busy`；这是有意的取舍，避免打断正在看的视频。

## [0.24.4] - 2026-12-03

> 0.24.3 把自动连播修通了，但“扩展版本是否真的换上”仍靠用户自己判断：
> 启动器侧栏写死 0.3.2，浮窗不显示版本，同学看到旧页面停住也不知道是旧 content script。
> 这一版只补“可诊断性”，不改自动连播判据。

### Changed
- **Launcher 侧栏扩展版本改为动态读取**：不再写死 `0.3.2`；显示安装目录 `extension/manifest.json` 的真实版本。
- **Launcher 启动后核对 Chrome 实际加载版本**：读 `cxa ext status`，若 Chrome 仍加载旧版，侧栏直接判红并提示点“装 / 重载扩展”。
- **“装浏览器扩展”改为“装 / 重载扩展”**：帮助文案明确写“更新时在 chrome://extensions 点一次重新加载；Chrome 不会自动替换内存里的旧扩展”。
- **浮窗标题显示扩展版本**（如 `超星自动连播 v0.3.6`）：同学一眼能看出自己跑的是 0.3.3 还是 0.3.6。

### Version
- 产品 0.24.4；扩展 0.3.6。
- 自动连播判据与 0.24.3 相同，回归测试要求保持 910 条 0 失败。
## [0.24.3] - 2026-12-03

> 0.24.2 的跨子域续播还只修到“能回列表”，实测仍会卡在列表页不点下一节。
> 这一版把“自动跳转”的整条跨域链路补齐，并把暂停/可见性/目录方向一起修掉。

### Fixed
- **扩展 0.3.5：bfcache 回列表不点下一节（真根因）**。视频页 `history.back()` 回列表时，
  Chrome 可能直接用 bfcache 恢复旧页面，不重新执行 content script，`boot()/tryResumeNext()`
  根本没跑，所以 `data-clicked` 为空。新增 `pageshow(persisted)` 补一次续播检查。
- **扩展 0.3.5：跨子域续播标记按课程隔离并带 chapterId**。`chrome.storage.local` 标记从全局单值
  改为 `cxNeedNext:<courseId>:<clazzid>`，同时带当前 `chapterId`；列表页只从当前章节往后点，
  不再因为前面有旧未完成章节而往回跳；A 课标记也不会被 B 课列表页消费。
- **扩展 0.3.5：跨域“下一节”/目录按钮顶层看不见**。有些版式把按钮/目录放在另一个子域 iframe，
  `contentDocument` 读不到。新增 `cx.req-next` / `cx.req-resume` 广播，子 frame 在自己页面里
  查找并点击，回 `cx.nav`；顶层收到 clicked 才不再走本地兜底。
- **扩展 0.3.5：“暂停”按钮实际会重新播放**。`applyMute()` 不看 `state.enabled`，暂停后下一次
  tick 立刻把视频 play 回来；现在先看开关，并向子 frame 广播 `cx.pause` / `cx.resume`。
- **扩展 0.3.5：`position:fixed` 的底部“下一节”栏被误判隐藏**。旧判据 `offsetParent === null`
  对 fixed 元素恒为 null，真实页面可能因此找不到按钮；改 `getClientRects()+visibility/display`。
- **扩展 0.3.5：目录文案必须“以数字结尾”才认**。各校目录文案不同，旧正则把“第一节 视频”
  这类真实条目全过滤掉；完成态已由 clear 图标判定，去掉数字后缀假设。
- **扩展 0.3.5：主视频按时长选，会选中预加载的下一段**。改为按“正在播/已播进度/已解码/可见”
  打分；同页多段按 DOM 顺序排队，避免跳过第 2 段。
- **扩展 0.3.5：有视频 iframe 但从未收到子 frame 心跳时无限等待**。新增 15 秒兜底，
  判定注入失败后尝试跳过，不再永远停在“等待结束事件”。
- **扩展 0.3.5：blind `history.back()` 可能退回登录页/首页**。只有 `document.referrer`
  确实是课程/目录页时才 back，否则用 courseId/clazzid 回课程目录。
- **扩展 0.3.5：跨域按钮查询误把答题/资料 iframe 的“返回”点掉**。子 frame 只有 `PATH.ok`
  的视频/课程页才允许点返回。
- 新增 `pageshow`、按课程隔离、目录方向、跨帧协作、fixed 可见性、暂停门禁等 7 条契约测试。

### Changed
- 产品版本 0.24.2 → **0.24.3**，扩展 0.3.4 → **0.3.5**。
- 单测 910 条；`docs/STATUS-SNAPSHOT.md`、README/STATUS/INSTALL 的条数与版本同步。

---

## [0.24.2] - 2026-12-03

> 0.24.1 解决“点自己的下一节”后，仿真又抓出 6 个会真实复现的连播缺陷。

### Fixed
- **扩展 0.3.4：已播完的视频被 `applyMute()` 重新 `play()`**。`ended` 后 `paused=true`，下一轮 tick
  直接把 `currentTime` 拉回 0 重播，`ended` 被冲掉，自动跳转永远等不到结束。现在只在
  `paused && !ended` 时播放。
- **扩展 0.3.4：同页多视频只播第一段**。一个知识点挂 2~3 个 video 时，旧逻辑第一段结束就跳章节。
  新增同页队列：标记 `__cxDone`、`findPendingVideo()` 找下一段、`primeVideo()` 点它自己的播放按钮再
  `load()/play()`，全部播完才跳；主候选未解码时也会先 prime 自己，不再干等 6 秒报错。
- **扩展 0.3.4：跨域 iframe 慢加载被误判“无视频”**。顶层看不到子 frame 的 video，旧逻辑 6 秒没心跳
  就跳走，正好在视频中段。现在只要页面还有 `/ananas/modules/video/` iframe 就绝不按无视频跳过；
  子 frame 每次 tick 补发 `ended`，事件在脚本注入前错过也能兜底。
- **扩展 0.3.4：跨域 ended 重复触发反复跳节**。子 frame 每 1.5s 报一次 `ended`，旧逻辑每 1.5s 调一次
  `scheduleNext()`；新增 `advanced` 去重，同一段只跳一次，重新播放才复位。
- **扩展 0.3.4：按钮查找点到外层 div**。真实页面常见 `<div><span>下一节</span></div>`，旧实现按文档顺序
  取第一个 innerText 命中的元素，点到外壳不触发跳转。改为打分：`a/button` > `onclick`/`role=button` >
  纯文字容器，并扣掉禁用项。
- 新增 `test/browser-mock/cdp_probe.py` 与 WebM 夹具，用真实 Chromium CDP 等视频播完再读状态，避免
  `--dump-dom` 在 load 瞬间截图的假阳性。

### Changed
- 产品版本 0.24.1 → **0.24.2**，扩展 0.3.3 → **0.3.4**。

---

## [0.24.1] - 2026-12-03

> 这一版只修一个真问题：**自动连播在真实学习通页面上会停住、跳不到下一节**。
> 同学实测「AI 小白拿到根本没法用」，而旧测试 894 条全绿——因为一条自动连播测试都没有。

### Fixed
- **扩展 0.3.3：`goNext()` 点到了自己的浮窗按钮**。浮窗里也有一个「下一节」，旧实现
  查找时先命中它，点下去只是再调一次 `goNext()`，页面原地不动——这是「播完自动停、
  跳不过去」的直接原因。查找下一节/返回按钮时现在排除整个浮窗。
- **扩展 0.3.3：排除当前章节依赖 5 位以上 ID**。短 chapterId 匹配不上，会把当前章节
  当成“下一个未完成”再点一遍；现在按属性值精确比较，不再限定长度。
- **扩展 0.3.3：跨域视频 iframe 收不到脚本**。`content_scripts.matches` 从 3 条扩到 6 条，
  新增 `*/ananas/modules/video/*`、`*/ananas/modules/audio/*`、`*/ananas/modules/*`；
  视频在跨域 iframe 时也能注入、接管 2x 静音。
- **扩展 0.3.3：播完没人通知顶层**。子 frame 的 `ended` 现在 `postMessage` 给顶层，
  顶层 `scheduleNext()` 1.2s 后跳节；不再依赖后台标签页会被节流到几十秒的 `setInterval`。
- **扩展 0.3.3：顶层误判“无视频”跳走**。子 frame 每 1.5s 发 `cx.video-state` 心跳，
  6 秒内有心跳就显示「子窗口视频播放中」，不触发 `skipDelayMs` 跳过。
- **扩展 0.3.3：goNext 只会点两个按钮**。新增 4 层兜底：目录里下一个未完成章节 →
  返回课程按钮 → `history.back()` → 用 `courseId/clazzid` 回课程页；并排除当前章节，
  不再点回自己。
- **扩展 0.3.3：cards 直链被一刀切拒绝**。CLI 实测同一条 cards 连播并记账（38/117→43/117），
  旧门禁与事实矛盾；现在只拦非学习通页面，解码判据交给 `tickTop`。
- 新增 `test/extension-autonext.test.mjs`（5 条契约 + 负控），锁住上面 5 个修复点。

### Changed
- 产品版本 0.24.0 → **0.24.1**，扩展 0.3.2 → **0.3.3**，避免用户装到同名但连播坏的旧包。
- `docs/EXTENSION.md` 作废「不要用直链」章节，改为自动连播的正确判据。

---

## [0.24.0] - 2026-12-02

> 这一版做三件事：扩展更新后自动刷新页面、Windows 产物接入可选 Authenticode 签名、
> 启动器换一套更宽松的排版并补一组美术素材。

### Added
- **扩展 0.3.2 自动重载**：新增 `extension/background.js`（MV3 module service worker），
  `chrome.runtime.onInstalled(reason=update)` 时只刷新学习通课程页；刷新前过
  `extension/autoreload-policy.mjs` 的域名 + 路径判据，不碰其他网页。manifest 补
  `tabs` / `storage` 权限（此前 `chrome.storage.local` 心跳实际没有权限）。
- **Windows 签名流水线**：`scripts/sign-windows.ps1` 做 `signtool sign` + `verify /pa`；
  `build-launcher.mjs` 在编译 Launcher / setup 后按 `CXSTUDY_SIGN_PFX` 可选签名，
  没证书时明确输出「未签名」并继续；产物重算 `dist/SHA256SUMS.txt`。
- `.github/workflows/windows-launcher.yml`：`windows-latest` 构建启动器 + 安装包，
  从 `CXSTUDY_SIGN_PFX_BASE64` / `CXSTUDY_SIGN_PFX_PASSWORD` 注入证书，上传 artifact。
- **启动器美术素材**：`hero.jpg`、`mascot.png`、`pattern.jpg`、`ic-today/course/ext.png`、
  `empty.jpg`、`feature-hero.jpg`，全部嵌进 exe；新增 `empty.jpg` 日志空状态。
- 测试：`test/extension-autoreload.test.mjs`（含负控）、`test/signing-pipeline.test.mjs`（含负控）。

### Changed
- **启动器 UI 重排**：720×850 单列 → 960×900 双列。左列登录 / 课程 / 状态 / 操作 / 日志，
  右列学习助手 + 快捷入口 + 状态一览；窗口不可最大化但首屏信息层级更清楚。
- 操作按钮不再一行挤五个：开始 / 停止 / 刷新留在左列，扩展、数据目录、复制状态移到右栏快捷入口。
- 「保存配置」移到课程卡右上角，避免与手填 ID 行争宽度；登录卡按钮与输入框按 600px 宽重排。
- 功能中心 980×780 → 1080×820，顶栏加到 112px 并加功能插画；输出框与按钮同步加宽。
- `build-launcher.mjs` 把美术素材加入 `/resource:` 列表；打包门仍检查中文与版本。

### Boundary
- 开发者模式「加载已解压」的扩展，Chrome 不会自动发现磁盘变化；首次装 0.3.2 与以后每次
  替换目录后，仍需在 `chrome://extensions` 点一次「重新加载」。商店/Chrome 托管更新才会
  自动触发页面重载。文档已写明，不把浏览器限制说成自动。
- 当前没有 PFX 证书，所以这轮没有真的签出已签名包；签名入口已接好，证书由用户提供。

---

## [0.23.8] - 2026-12-02

> 这一版只做一件事：**把「判据本身是对的」这件事往前推一格**。
> 0.23.7 发布后做了一轮独立评审，它在我新加的两个门里各找到一处假绿 —— 门报「干净」，
> 而真问题就在它眼皮底下。这一版的全部改动都围绕这类「假绿」展开。

### Fixed
- **`scripts/check-release-ref.mjs` 在含空格/中文的路径下直接崩**
  （`new URL(...).pathname` 保留百分号编码，读 `package.json` 报 ENOENT）。改用 `fileURLToPath`。
  此前一直在纯 ASCII 的探测目录里跑，所以从没暴露。
- **`scripts/fresh-install-test.mjs` 会捡 `dist` 里的现成离线包**，只在缺包时才重建 ——
  于是「产物过期」永远查不出来。改成**每次重建**：它验的必须是「要发的这个包，
  是不是现在这份代码打的」。
- **`install-entry` 在无 bash 的机器上「跳过算通过」**（输出写着「语法未查」，却计入 4/4）。
  现在显形为 `⊘`，汇总写「3/4 通过 · 1 项跳过（不算通过）」。
- **`scripts/probe-mcp-errors.mjs` 的 `isError === undefined` 判据太宽**：
  调用整体失败、返回空、RPC 报错时它都是 `undefined`，三种结局共用一个「通过」。
  改成先要求 `result` 存在且正文非空。
- **`check-url-pathname` 的豁免窗口被相邻合法写法遮蔽**：原先「命中处前 120 字符内出现
  `fileURLToPath` 就跳过」，一行之隔的合法调用就能把违规行盖住。改成**先把合法调用
  （含配平括号、可跨行）整段抹成空白**再匹配。

### Added
- `scripts/check-url-pathname.mjs`：禁止把 `URL.pathname` 当本地路径用（扫 `scripts/` `src/` `mcp/`
  下 171 个 `.mjs`；空扫描算失败）。接入 `verify:all`，步数 **21 → 22**。
- `check-release-ref` 新增第 5 条判据「**本地没有未推送的提交**」：
  原来的「origin/main 是 HEAD 的祖先」对「本地领先一个提交」照样绿 ——
  那一瞬间 `verify:all` 全绿、而别人根本拉不到这些修复。

### Changed
- `AGENTS.md` 写明两句话：**`verify:all` 管「对不对」，`check-release-ref` 管「发没发出去」**；
  **别用「有文件就算过」**。
- 离线包条目 392 → 393（多了 `check-url-pathname.mjs`）。

## [0.23.7] - 2026-12-02

> 这一版补「分发出去以后，别人的 AI 会不会带用户装推送」，并补齐提醒默认值与产物一致性的回归门。

### Added
- `docs/AI-START-HERE.md`：给用户 AI 的一页入口；含一键安装后的 CLI 真实路径、
  推送决策树、装计划任务前的用户同意边界。
- Windows 一键包顶层带 `AI-START-HERE.md`、`docs/PUSH-GUIDE.md`、`docs/AI-安装引导.md`，
  不用等装完再翻 `toolkit\docs`。
- `scripts/check-remind-defaults.mjs`：从三处代码取 `07:00 / 30 / 70`，反查 15 份用户可见文件
  的 9 类数字断言，判不了算 FAIL；配 `test/check-remind-defaults.test.mjs` 三种漂移负控。
- `scripts/check-artifacts.mjs`：发版产物新鲜度门（10 项 SHA 自校验 + 6 项产物 mtime
  不早于最近一次分发内容提交），接入 `release-preflight`，不进日常 CI。

### Changed
- `README-FIRST.txt` / `INSTALL.md` 加「可选：手机提醒 / 推送」段：
  默认 `file` 不弹手机；要手机响必须用户自己配 Bark / PushPlus / webhook。
- `README-FIRST.txt` 不再写「这个包不含 CLI」——一键安装后 `toolkit` 里有 CLI/MCP，
  并给出 `runtime\\node.exe + toolkit\\src\\cli.mjs` 的真实调用方式。
- `docs/AI-安装引导.md` 加 4.1 节；`dsh/skills/cxstudy/SKILL.md` 加第十一节：
  选通道 → 配 token → `notify test` → `remind --tick` → 用户同意再装调度。

### Fixed
- **`cxa remind --schedule macos` 的配方仍写 `"--window","30"`**：用户照抄会让 14:00 的课
  13:30 才推，正是 0.23.7 想修的缺陷。现在统一 70；Windows `/MO`、Linux `*/N`、macOS
  `StartInterval` 全部从 `every` 默认值变量生成，不再有可漂移的硬编码数字。
- `cxa notify --help` 漏列 `guide|setup`；`AI-START-HERE.md` 的 outbox 路径改成 Windows 可直用的
  `%USERPROFILE%\.cxstudy-toolkit\outbox.jsonl`；用户可见的「每 15 分钟」统一为 30 分钟。
- `release-preflight` 把「本地已有 tag」误述为「这版发过了」——远端 tag / Release 才代表已发布；
  并新增「发布产物与源码同树」判据。
- **GUI「装浏览器扩展」按钮点了没反应**（第六位评审 P0）：路径拼成 `appDir\extension`，
  真实位置是 `appDir\toolkit\extension`；文案与动作还指向没装的「豆包浏览器」
  （`doubao://extensions` / `Process.Start("Doubao.exe")`），两个失败都被 `catch {}` 吞掉。
  现在：扩展目录两套布局都认（校验 `manifest.json`）、浏览器从注册表 App Paths + 常见路径 + PATH 里找
  Chrome/Edge、找不到就**明确告诉用户**，打开失败会弹出原因与手动装法。
- **倍速默认 2x 与帮助相反**：help 写「默认 1.0」，代码 `num('rate', 2.0)`、GUI 默认填 `2` →
  学生以为在 1x 播，平台记的是 2x。现在默认 **1x**，要快得显式 `--rate 2`。
- `setup --step <一步>` 收尾却打「7/7 步完成 · 全部完成 ✓」→ 改成「本次只跑了第「X」这一步」。
- `CXA_LAUNCHER_HOME` 文档承诺可改数据目录、桌面端根本没读（硬编码 `%LOCALAPPDATA%`）→ 现在真读，
  且窗口、报告、事件、状态四类文件都从同一个根派生。
- README 的 `git checkout "$(git describe …)"` 只有 bash 认（cmd.exe 报 `pathspec did not match`）→
  改成先给 Releases 下载 exe 那条路；命令行只留三行通用命令，检出写法改成 `git fetch --tags && git checkout v0.23.6`。

---

## [0.23.6] - 2026-12-02

> 这一版只做「普通人/AI 小白能不能真的用起来」，不加快功能。

### Added
- `cxa ai-card`：打印一段**可以直接粘进任何 AI 聊天框**的中文（本机路径、版本、怎么调用、
  能问什么、四条「免得 AI 答错」的事实）。给不会写提示词的人一条通路。
- `cxa courses --find <说法>`：近义找课。说「传热学」也能找到「传热质传学」，
  如果这门课只在课表里、学习通没有课程空间，会**直说**「这不是搜错，也不是软件坏了」。
- `docs/新手三步.md`：双击装 → 窗口点登录 → 装一次扩展；另附「换电脑 / 换 Windows 账户 / 卸载」实测表。

### Changed
- `cxa mcp-config --client generic` 的配置里带**同一段话**（`agentCard`）；结构化客户端
  （Claude Desktop / Cursor / VS Code）**不带**这个字段，免得把配置弄脏。
- 8 份 AI 客户端卡片统一补「这个客户端不支持 MCP？」一节，指向 `cxa ai-card`。

### Fixed
- `--json` 失败态统一为 `{"ok":false,"error":...}` + 非 0 退出码（以前打人话、或什么都不打）。
- `cxa audit` 有 skip 却 `ok:true` + exit 0 → 改三态：0 全过 / 1 有红 / 3 有 skip。
- `target` 门在没给 `--cid/--clz` 时**整门消失** → 现在一定有结果（skip 并写明「不是通过」）。
- `authentic` 门可被两行手写 JSON 收买 → 要求时间窗 + 我方写入形状 + 速率合理（0.25x–4.5x）。
- 离线包曾把 `git worktree` 的 `.git` **文件**打进去（暴露作者本机路径），
  而敏感文件自检只认 `.git/` **目录** → 报假绿。现在两种形态都拦，包内 0 个 .git 条目。
- `cxa mcp-config` 依赖 `process.cwd()` → 全局装完（人不在安装目录）必失败；改成从包根取。

## [0.23.5] - 2026-12-02

> 这一版是 0.23.4 之后的补丁集合，先发一版让「接 AI」这条路能走通。

### Added
- `cxa ai-card` 的雏形、`mcp-config --with-card`（把它们合并进 0.23.6）。

### Fixed
- `docs/STATUS.md` 的数字（版本 / 命令数 / 自检项数）与实现对齐；
  审计规则补「表格式写法」（`| CLI 命令 | **46** |` 以前不被识别 → 白名单文件里的错数字照样绿）。

## [0.23.4] - 2026-12-02

> 这一版只做**授权与商业分发边界**：个人自用继续免费；对外分发、机构部署、商业售卖、
> SaaS、白标/OEM 必须先拿到作者的书面授权和授权编号。同时把 Node.js 等第三方许可证
> 真正放进安装包，避免“商用包里缺第三方声明”。

### 变更

- **许可证切换**：`LICENSE` 从 MIT 改为《CXSTUDY TOOLKIT 授权条款 v1.0》；
  0.23.3 及之前已按 MIT 发布的副本继续适用 MIT，不追溯。
- **新增商业授权文档**：`COMMERCIAL.md`（授权类型、报价原则、流程、申请模板、对外署名、商业包装建议）、
  `NOTICE.md`（版权/第三方/无隶属关系）、`COMMERCIAL-LICENSE-TEMPLATE.md`（书面授权书模板）。
- **第三方许可证补齐**：新增 `licenses/NODE-LICENSE.txt`（Node.js v22.23.2 官方许可证），
  桌面安装包内嵌 `runtime/node.exe` 时随包携带。
- **包元数据**：`package.json` 的 `license` 改为 `SEE LICENSE IN LICENSE`，补 `author`，
  `files` 白名单加入商业文档与 `licenses/`；描述去掉“刷课”表述。
- **所有分发形态带声明**：源码离线包、绿色包、安装器、Windows 一键包、发布目录都包含
  `LICENSE` / `COMMERCIAL.md` / `NOTICE.md` / `COMMERCIAL-LICENSE-TEMPLATE.md`。
- **入口同步**：README 顶部加“版本与授权”表；QUICKSTART、llms.txt、docs 索引加授权入口；
  INSTALL.md 与 Windows 一键包 README 加授权段。

### 兼容

- 0.23.3 及之前的 MIT 副本继续按 MIT 使用；MIT 许可证不可撤回。
- 0.23.4 起的新版本适用新条款；商业合作以签署的书面授权书为准。

### 验证

- `node scripts/selftest.mjs`：28 项全绿（851 单测 / 45 命令 / 29 MCP 工具 / 全部 md 断链 0）。
- `node scripts/verify-all.mjs`：15/15 步全绿；fresh-install 4/4（npm 与离线包都装出 0.23.4）。
- npm 包 666KB / 206 个文件 / 14 项打包检查全过；离线包 380 条 / 1.63 MB / 0 个 exe。
- Windows 一键包 8 条（setup + README + INSTALL + LICENSE + COMMERCIAL + NOTICE + 授权模板 + Node 许可证）；
  发布目录 10 项 SHA256 全部对上。
- 本机安装 0.23.4：setup exit 0，`/status` 0.23.4，`cxa doctor` 引擎/客户端版本一致；
  `toolkit` 下落盘 LICENSE、COMMERCIAL、NOTICE、授权模板和 `licenses/NODE-LICENSE.txt`。

---

## [0.23.3] - 2026-12-02

> 这一版按**陌生人冷启动实测**收口：不让 AI 读错安装指令、不让 PATH 旧 shim 造成“装好了”的假绿、
> 不让普通 Windows 用户拿到一个没有 exe 的“完整包”。

### 新增

- **Windows 一键包** `chaoxing-assistant-<ver>-windows.zip`：里面只有 `cxstudy-setup-<ver>.exe`
  和一页说明，给“只会双击”的用户；源码离线包保持轻量，不再承诺内含 exe。
- **发布目录补齐**：`dist/release/<ver>/` 现在同时放 setup exe、绿色包、源码离线包、Windows 一键包、
  `INSTALL.md`；`SHA256SUMS.txt` 连离线 zip 和 Windows 一键包一起校验，不再漏离线包。

### 修复

- **MCP 的 `cx_install` 仍教 AI 装 `cxstudy-toolkit`（=0.13.0）**：改为“在包目录 `npm i -g .`”，
  并明确不要用 registry 那条；`pkg` 参数说明同步改成 `install.cmd / install.sh / install.ps1`。
- **`cx_install` 在 Windows 走 `install.cmd` 会挂死**：`install.cmd` 结尾有 `pause`，AI 非交互调用等按键；
  0.23.3 起 MCP 直接调 `install.ps1`，不经过 `pause`。
- **装完 `install.ps1` 的假绿**：旧版 smoke 只测裸 `cxa`，PATH 先命中旧 shim 就误报成功；
  现在先测本包 `src/cli.mjs`，再测 `npm prefix -g` 下真实注册的 `cxa.cmd`，裸 `cxa` 只提示冲突不判成功。
- **离线包承诺“解压就能用”但里面 0 个 exe**：README-FIRST / AI 安装引导 / README / 安装说明全部改成
  “源码/CLI 包，不含 exe；普通 Windows 用户走 Windows 一键包或 setup.exe”。

### 验证

- `node scripts/selftest.mjs`：28 项全绿（851 单测 / 45 命令 / 29 MCP 工具 / 0 断链）。
- `node scripts/verify-all.mjs`：15/15 步全绿；fresh-install 4/4（npm 与离线包都装出 0.23.3）。
- 离线包 376 条 / 1.63 MB；Windows 一键包 33.1 MB（内含 setup 33.33 MB）；setup 产物门通过。
- 假绿复测：在 PATH 最前面放一个假的 `cxa 0.23.1`，`install.ps1` 不再报“安装完成”，
  而是明确报 `PATH still resolves cxa ... (0.23.1), not 0.23.3` 并非 0 退出。

---

## [0.23.2] - 2026-12-02

> 这一版只做一件事：**让别人（和别人的 AI）拿到包后，遇到问题能自己查、自己修**。
> 不改功能，只补“错误知识”和分发入口。

### 新增

- **`docs/ERROR-SOLUTIONS.md`**：错误解决方案库，按症状分 9 类（安装/版本、登录、浏览器与扩展、
  播放与任务点、数据与解析、提醒/日历/推送、客户端/MCP、发版/自检），每条给“先跑什么、看哪个字段、
  怎么判”；另有「历史坑档案」把迭代以来真实发生过的故障按版本归档，以及给 AI 的处置协议和报错收集模板。
- **说明书自包含**：`scripts/make-ai-bundle.mjs` 把 `ERROR-SOLUTIONS.md` 拼进「给 AI 的说明书」，
  只粘一份文件也能查错；相对链接在拼装时转成纯文本，避免单文件里的断链。
- **分发入口补齐**：`README-FIRST`、`llms.txt`、`docs/README.md`、`docs/AI-安装引导.md`、
  `docs/TROUBLESHOOTING.md`、根 `README.md` 都加上错误库入口；离线包必需文件清单加上
  `docs/ERROR-SOLUTIONS.md`，缺了打包门会红。

### 修复

- **陌生人会装到同名包**：npm 上 `cxstudy-toolkit@0.13.0`、`chaoxing-assistant@1.0.2`、`cxa@0.0.3`
  都不是本项目 0.23.x；错误库/说明书明写“只认本包目录的 `install.cmd` / `npm i -g .`”。
- **`check-env` 只报错不给下一步**：FAIL/WARN 结论后补“关窗重开 → 复核 → 再 install.cmd / start.cmd”；
  本机 `cxa` 版本不一致时明确提示“双击 install.cmd 覆盖，装完核 `cxa --version`”。
- **`install.cmd` 没 Node 时只退出、不指路**：补“装完 Node 关窗重开，先 `check-env.cmd` 再 `install.cmd`”。
- **不在包根目录跑会报 `MODULE_NOT_FOUND`**：`README-FIRST` 和错误库都补“先 cd 到能看到 `src\\cli.mjs` 的那层”。
- **离线包体积旧口径 365 KB**：实际约 1.6 MB（376 条目），README 与契约改正。
- **`chapters` 的 `count:0` 与解析失败不再长得一样**：0.23.2 起真 0 个知识点返回
  `ok:true,count:0`，解析没命中返回 `ok:false,reason`；旧版无法区分，别把 0 当“没有”。
- **`doctor` 的扩展版本与 `cxa ext status` 不一致**：旧版用路径目录名推版本，解压加载会显示
  「版本未知」；0.23.2 起两处一致，旧版以 `cxa ext status` 为准。

### 验证

- `node scripts/selftest.mjs`：28 项全绿（851 单测 / 45 命令 / 29 MCP 工具 / 0 断链）。
- 说明书生成 30,623 字符 / 861 行，已含错误库 11,850 字。

---

## [0.23.0] - 2026-12-02

> 这一版的主题是**「发得出去、别人装得上、AI 接得进」**。没有加花哨功能，主要是把
> 分发面与架构上的窟窿补掉 —— 每一项都有能翻红的判据。

### 新增

- **`cxa mcp-config`**：一条命令生成「把助手接进你的 AI」的配置。支持
  `claude-desktop` / `cursor` / `vscode` / `workbuddy` / `qwen` / `doubao` / `generic`。
  只产出两种形状（`mcpServers` 与通用 `stdio` 描述符），**不编造各家私有字段名**；
  生成前校验 `mcp/server.mjs` 真实存在。
- **`cxa assets` / MCP `cx_assets`**：用户 AI 的资产库（学分表 / 绩点公式 / 学校字段差异），
  存 `$CXA_HOME/assets/<slug>.json`，带 `source(user|ai)` 与 `confidence(stated|inferred)`。
  项目**不预置**这类数据 —— 各校算法不同，写死就是错的。
- **`docs/AI-安装引导.md`**：给 AI 的装载顺序（`llms.txt` 第一条一直指向它，此前文件不存在）。
- **`install.sh`**：macOS / Linux / WSL 的安装入口（此前文档反复提到、文件却没有）。
- **`scripts/verify-all.mjs`**：一条命令跑完 CI 的全部判据（8 步）。此前 `pack-check`
  只写在 CI 里，导致「本机 28 项全绿、CI 连红四次」。
- **`scripts/fresh-install-test.mjs`**：当一次陌生人 —— `npm pack → npm i -g --prefix →
  跑装好的 CLI`，以及离线包解压后直接跑。
- **`scripts/layering-check.mjs`**：分层门（4 条规则）。`src/api` 不得依赖 `src/browser`、
  `src` 不得依赖 `scripts`、`mcp` 不得套 `src/cli.mjs`、`src` 不得依赖 `test`。
- **`scripts/lib/zip-write.mjs`**：零依赖 ZIP 写入/解包（分隔符固定 `/`、时间戳固定可复现）。

### 修复

- **CI 连续红（2026-11-30 起）**：打包体积门量的是**解包体积**（1798KB），而用户下载的
  tarball 只有 565KB —— 改用压缩体积后 CI 首次转绿。连带后果：`publish` 从未成功，
  npm 上最新还是 0.13.0。
- **离线包在 Linux/macOS 上不可用**：`Compress-Archive` 把 268/268 个条目写成反斜杠，
  改用自写 zip 写入器后全部为 `/`。
- **`cx_install` 永远失败**：探测条件要求 `install-node.mjs`（全仓不存在）→ 改为任一安装入口；
  `check` 模式只回 `wouldRun`、不执行。
- **启动器数据目录与官方「学习通」客户端撞名**：`%LOCALAPPDATA%\cxstudy` 正是官方客户端
  的数据目录（853MB），卸载学习通可能连带删掉我们的推送配置 → 改名 `cxstudy-assistant`
  并做幂等迁移（只搬白名单文件、不删旧目录、不覆盖新文件）。
- **交付面审计的项数推导错误**：用 `results.length + 1` 推算「实际自检项数」时只跑了 22 项，
  报「实际 23」，把正确的「28 项」判成错 → 改用 `SELFTEST_ITEMS` 常量 + 运行结束断言。
- **`probe-usage-args` 的处理器名推导**：只大写首字母，`mcp-config` 被推成
  `cmdMcp-config`，永远找不到 → 改为按 `-` 分段 camelCase。

### 文档

- 数字统一到「45 命令 / 29 MCP 工具 / 46 能力」（此前 21/23/28 三种说法并存）。
- 新增 `docs/TROUBLESHOOTING.md`（现象 → 原因 → 处置，8 类）。
- `npm run verify:all` 写进 QUICKSTART / STATUS / README。

---

## [0.14.0] - 2026-11-30

### 新增

- **cxa discuss --post（默认只预演）**：在课程讨论区发帖。字段与 bsEnc 签名全部从页面表单 DOM 读，
  **不写死、不猜**；不加 --yes 就只组装并打印将要提交的字段（签名打码），**一条都不发**。
  发帖是不可逆的对外动作，所以默认关闭真发。
- 本机 54 门课全扫结果：**54/54 都有讨论入口、都有 .listText，但条目非零 = 0** ——
  这台账号的课确实没有帖子（不是没找到）。补条目解析需要一个真有帖子的账号。

---

## [0.13.0] - 2026-11-30

### 新增

- **`cxa discuss`（只读）**：课程讨论区。从课程首页找讨论入口（**不猜 URL**），区分三种结果——
  「真空讨论」/「条目区有内容但结构未验证」/「根本没进去」。**不解析作者、时间、回复数**：
  手头没有一条真实条目样本，照着自编的结构写正则等于自证。详见 [`docs/DISCUSS.md`](docs/DISCUSS.md)。
- **`cxa audit` 新增 `skill-size` 门**：SKILL.md **≤ 300 行 / ≤ 9000 字符**。
  这个文件曾从 435 行脱水到 220 行（删「模型早知道的通用步骤」），没有门它就会慢慢长回去。
  超限时 detail 会直接说「先删哪类内容」，而不是只报数字。
- `scripts/find-discuss.mjs`：一次性探针（只读），自动扫课程找「有讨论的课」并抓真实 HTML。

### 修正

- **推翻旧结论**「讨论列表是服务端渲染进 `.listText`」。实测：`.listText` 其实是
  `<textarea name="content">` 发帖框（67 字节空），讨论内容在同源 iframe 里；
  `/mooc-ans/visit/interaction` 返回 200 但只是 JS 壳（11131 B，无条目）；
  `/mooc-ans/bbscircle/*`、`grouptopic/list` 全 404。
- 本机 4 门课实跑：讨论页**都能正常打开**（有「回复我的 / 我的话题 / 全部话题」工具栏），
  但条目区为空 —— 是**真·没有帖子**，不是解析失败。两者在返回里是不同字段，不混用。

---

## [Unreleased]

> 0.12.0 之后、尚未发版的改动。**数字口径**：33 命令 / 20 MCP 工具 / 547 单测 / 20 项自检。

### 新增检查（预防「文档说能跑、实际没接线」）

- `selftest` 第 19 项：**USAGE 参数接线**——解析 `cxa ... --xxx` 的每条带参命令，检查对应函数体是否真的用到该参数（32 条命令 / 37 个参数）。
- `selftest` 第 20 项：**文档断链**——`scripts/check-links.mjs` 扫全部 md 的 `[x](y.md)`，按所在文件解析（反引号里的示例先抹掉，避免误报）。
- 审计白名单 `AUDIT_DOC_FILES` 扩到 14 份：加入 `AGENTS.md` / `docs/README.md` / `docs/STATUS.md` / `manifest.json`——**这四处此前永远不被审计门检查**。

### 修复（失败不再显示成「没有」）

- `today`：考试 / 作业 / 签到 / 站内信四处**读取失败时 push warning**（原先只有 `if (ok)`，失败静默成空数组）。
- `chapters`：页面解析失败返回 `reason`（原先返回空章节，上层会以为「这门课没有知识点」）。
- `quiz-flow`：题目坐标解析失败时明确提示「所有题都不会有截图——这是截图缺了，不是题目缺了」。
- `play`：扫描失败的知识点**不再被记成完成**（原先 `doneSet.add` 会让它永久显示「无未完成任务点」）。

### 隐私

- 脱敏：真实教师姓名、班级代号、示例邮箱（`docs/LIVE-COVERAGE.md` 与 `test/fixtures/digest/network.txt`）。
- `heal --commit` **不再硬编码作者身份**（原先把每次自动提交都记成项目作者），改用仓库的 git config。

### 文档

- **术语统一**：`play` 的正面表述从「刷课」改为「**后台播放过任务点（真实播放，不是刷课）**」——与 `DISCLAIMER` 的「不刷课」一致；保留「不是刷课」的否定语境与 SKILL 的搜索触发词。
- `docs/NOT-DONE.md` 重写成**五类**：等数据 / 未实现 / 成本不做 / 边界外 / 范围外——核心修正是「讨论/小组/笔记/通讯录」属于**未实现**（连模块都没有），不是「等数据」。
- 新增 `docs/STATUS.md`（一页状态快照）、`docs/RUNTIME-DIR.md`（运行目录能删什么）、`docs/BOUNDARY-CONFLICT.md`（**边界冲突的决策材料，待用户裁决**）。
- 修正：README 工具表补 `cx_inbox`（原表 19 个在役 + 1 个已移除的墓碑，缺真实的那个）；`llms.txt` 的工具数/自检项数/check 门数；`docs/ROADMAP.md` 的章节编号（原 `4.5/5/4/5/6` 乱序且重号）。

### 文档卫生（让「文档写的」与「代码做的」对得上）

- **断链检查**：`scripts/check-links.mjs` + selftest 第 20 项——40 个 md 的 `[x](y.md)` 全部按所在文件解析（反引号里的示例先抹掉），修掉 `docs/STATUS.md` 一处真断链（`docs/README.md` 在 docs/ 下会解析成 `docs/docs/README.md`）。
- **`since` 检查**：selftest 第 21 项——每个能力的 `since` 不得大于 `package.version`；此前 10 个命令标了 `since: 0.13.0` 而包是 `0.12.0`，**没有任何门抓到**。
- **审计白名单扩到 14 份**：`AUDIT_DOC_FILES` 加入 `AGENTS.md` / `docs/README.md` / `docs/STATUS.md` / `manifest.json`——这四处的过期数字此前永远不被检查。
- **`ITERATION-REPORT` 口径**：它汇总的是**前 50 轮**，索引里误写「第 1–60 轮」→ 已改正并指向本文件的 `[Unreleased]`。
- **覆盖率透明化**：`STATUS.md` 记下实测 **72.45% 行 / 81.86% 分支**，并说明低覆盖集中在**网络/浏览器/安装**类（`today` 18% / `quiz-flow` 15% / `login` 28% / `install-remind` 35% / `cli` 14% 分发层）——给它们写单测只能 mock 页面，**测的是 mock 不是平台**，故有意保留。

---

## [0.12.0] - 2026-11-29

**新增 `cxa digest`：课件正文 → 复习手册骨架（章节 + 原题 + 题目密度）。**

### 起因
上一轮已经把课件正文抽出来了（`src/dig`），但「每门课手工读 27KB 文本再写手册」不可复用。
这次把**可判定**的那部分固化成命令：切页、归章、抽题、按题数排复习顺序。
写手册仍然不归它管——那要讲原理、押题，是模型的活。

### 做了什么
- `src/study/digest.mjs`：`splitPages` / `parsePageQuestions` / `buildDigest` / `renderDigest`
- `cxa digest --dir <_text 目录> [--out 文件] [--course 课名] [--json]`

### 三种题型的识别（全部来自真实课件）
- 选择：`A) 选项` 或 `A、 选项` 两种写法都认；答案支持「页尾裸字母（A/C/A）」与「答案：D」
- 判断：按**答案是 正确/错误**判，不按「判断题」这个标签（标签会漏）
- 计算：答案写在题干**前面**也要能配对（课件就是那么排的），跨行推导一并收进来

### 实测（大学计算机基础2024 · 15 份课件）
108 页 → **77 题**（选择 47 / 判断 19 / 计算 8 / 问答 3），**0 道有题无答案**，
0 处解析缺口。密度第一是「第5章 信息安全」（53 题）。

### 判据
- `test/digest.test.mjs` 9 条，夹具是真课件抽出的正文（`test/fixtures/digest/network.txt`）
- 认不出的页必须返回空并进 gaps，不许瞎猜——这条单独有测试

---

## [0.11.0] - 2026-11-29

**新增 `cxa remind`：把「上课 / 作业截止 / 考试 / 老师消息」合成一张清单。**

### 起因
学生真正会漏的不是「没刷课」，而是「不知道今天要干什么」：哪节课在哪个楼、哪个作业今晚截、
老师昨天在通知里说了什么。这些数据工具里全都有了（课表、通知、考试），但从来没合到一起过。

### 做了什么
- `src/remind/events.mjs`：纯函数引擎。`parseNoticeTimes` / `buildEvents` / `eventsToICS`。
  - **作业三态**：有结束时间 → 截止提醒；只有开始时间 → 仍提醒（标「未标注截止时间」）；
    两者都没有 → 进 `undated` 明细报出来，**不静默丢弃**。
  - 时间按**本地时区**解析（不用 `Date.parse` 的字符串重载 —— 它在部分运行时按 UTC 解释）。
  - 事件 id 确定性（FNV-1a），同一条作业多次运行 UID 不漂，否则日历客户端会反复新建。
  - .ics 用 UTC（`Z`）而非 TZID —— 缺 VTIMEZONE 会整表偏 8 小时；行宽按字节折到 75 以内。
- `cxa remind [--days N] [--sync] [--ics <目录>] [--json]`：默认**只读**。
  `--sync` 把消息 append 到 `~/.cxstudy-toolkit/inbox.jsonl`（按 id 去重），`--ics` 导出手机日历。
- **没有做常驻进程/定时任务**：那属于持久副作用，需用户明确同意后另做。

### 顺带修的
- `package.json` 的 version 一直停在 0.9.0，但 manifest 里 quiz/library 已标 `since: 0.10.0`
  —— 那一批漏了版本号。这次一并补到 0.11.0。

### 判据
- `test/remind.test.mjs`：10 条。夹具是 2026-11-28 真账号抓到的通知正文原文（三种形态各一条），
  不是手写理想格式。
- `node scripts/selftest.mjs` 全绿（22 条命令）。

---

## [0.9.0] - 2026-11-28

**按「Skill 四维度」校验后的迭代：触发 / 接口 / 评估同时补。**

### 起因

一份讲「怎么设计高质量 Skill」的东西，给了四个验收维度：

1. 触发边界（什么时候该触发、什么时候不该）
2. 职责与接口（输入输出、失败形态）
3. 别全交给模型（确定性步骤固定，高风险要人点头）
4. 效果能用数据评估

拿这四条量自己，发现 **③ 做得最好，④ 完全空白，① 和 ② 各有明确缺口**。

### 校验结果（评分与证据）

| 维度 | 结论 | 关键证据 |
|---|---|---|
| ① 触发边界 | 🟡 2/5 | `mcp/server.mjs` 的 27 条 description 里**只有 1 条**有反向约束；SKILL.md 有正例无反例 |
| ② 职责接口 | 🟡 3/5 | 有 `kind` 三档、6 条边界；**无** `inputs`/`returns`，AI 只能猜 `--json` 结构 |
| ③ 别全交给模型 | 🟢 4/5 | `kind` 三档 + `heal` 三道闸；缺「高风险必须问用户」的显式约定 |
| ④ 数据评估 | 🔴 0/5 | **完全没有 Skill 级评估** |

### **最重要的发现：触发是三层，不是一个文件**

初版计划只改 `SKILL.md`。读完跨宿主接线层后这个判断不成立：

| 层 | 谁看 | 在哪 | 原状 |
|---|---|---|---|
| **MCP 工具** | A 档（WorkBuddy/DSH/Codex/Cursor/Trae/Claude Code） | `mcp/server.mjs` 的 `description` | 27 条，**0 条**写"什么时候别用" |
| **Skill** | DSH / 豆包（B 档） | `SKILL.md` frontmatter | 有正例无反例 |
| **CLI** | 有 shell 的 AI | `USAGE` | 只有命令名 |

**A 档宿主看不到 SKILL.md，只看得到 tool description。** 所以反例写在 SKILL.md 里，对最大的一群宿主完全无效。

### 改了什么

**MCP 层**（`mcp/server.mjs`）：只给 **3 个** 高风险工具补反向约束 ——
`cx_play`（写类，长耗时）、`cx_http`（万能兜底最易滥用）、`cx_materials`（下载写磁盘）。

**为什么不是全部 10 个**：其余是纯只读，误用代价低；改多了会让 description 变长、稀释信号。

**Skill 层**（`SKILL.md`）：frontmatter 加「不用于」（router 只看这里），正文加「零、什么时候不该用」撞车裁决表（PDF / Office / 浏览器 / 代写作业 / 考试答题）。

**CLI 层**（`src/cli.mjs`）：USAGE 顶部加**触发决策表**（用户这么说 → 跑这个），比逐行加触发词更紧凑。

**接口层**（`manifest.json` + `docs/API.md`）：20 条能力全部补 `inputs` / `returns`；`docs/API.md` 加「`--json` 顶层键速查」—— **键是实跑抓的，不是照代码猜的**。

**评估层**（`src/evolve/skillhealth.mjs` 新 + `docs/SKILL-EVAL.md` 新）：六个指标 × 三态，**三个能判、三个判不了**。

| 指标 | 状态 |
|---|---|
| 触发准确率 | ❌ 判不了（宿主层无埋点） |
| 任务成功率 | 🟡 半自动（靠 `cxa feedback`） |
| 一次通过率 | ❌ 判不了（缺返工信号） |
| 格式通过率 | ✅ 自动 |
| 人工返工率 | ❌ 判不了 |
| 延迟与成本 | ✅ 自动 |

**关键**：`notJudgeable` 在报告里显示成「— **判不了**」，**绝不显示成绿勾**。

**新增 `cxa feedback ok|bad [理由]`**（第 19 个命令）：唯一能半自动拿到「任务成功率」的路。文档里写清限制——**需要主动调，覆盖率取决于自觉**。

### 这一轮抓到的问题（都是我自己的）

1. **`check` 根本没有 `--json`** —— 我在 manifest 里给它编了 `{ok, gates, summary}`。实跑发现它输出的是文本，我的探针按 `{}` 切片，切到了 `evidence` 那一行，抓出 `{before, after, sampledAt}`。**已补纯 JSON 输出。**
2. **`heal` / `plan` / `brief` / `info` 都没有 `--json`** —— manifest 里全写错了，已改成明确的「没有」。
3. **`pan` 实际是 `{ok, total, items}`，我写的是 `{ok, files[]}`** —— 已修。
4. **3 条新判据第一次根本没加进去** —— `edit` 报「file changed」失败后我没重试，**自检照样显示「13 项全绿」**。这正是「看起来全绿但查得比说好的少」的假绿。改用脚本插入后，自检从 13 项变 16 项。
5. **加完判据后数字审计立刻抓到** README 还写「13 项自检」—— 又用一次自愈修（而且遇到死锁：自检红→自愈拿不到正确项数→修不了；手工改一处才解开）。

### 变更

- `mcp/server.mjs`：3 条 description 加反向约束
- `dsh/skills/cxstudy/SKILL.md`：frontmatter 反例 + 新增「零」节
- `src/cli.mjs`：USAGE 触发决策表；`check --json`；`feedback` 命令
- `manifest.json`：20 条加 `inputs`/`returns`；新增 feedback 能力
- `src/evolve/skillhealth.mjs`（新）
- `test/skillhealth.test.mjs`（新，21 条）
- `docs/SKILL-EVAL.md`（新）
- `docs/API.md`：加 `--json` 速查表
- `scripts/selftest.mjs`：第 8 阶段 5 条 → 8 条
- 单测 333 → 354，自检 13 → 16 项

### 教训

**「写进 SKILL.md」不等于「AI 会照着做」。**

A 档宿主只看得到工具 description，看不到 SKILL.md 的正文，甚至看不到 frontmatter。
**把反例写错层，等于没写。**

**「自检全绿」不等于「该查的都查了」。** 这一轮有 3 条判据根本没插进去，
自检却还是绿的 —— 因为它只报"我查了的都对"，不报"我少查了什么"。
**判据的有效性要单独证明**（新增判据的当天就该注入失败看它红不红）。

---


## 更早的版本

0.8.0 及以前在 [`CHANGELOG-ARCHIVE.md`](CHANGELOG-ARCHIVE.md)——**原文一字未删**，只是不再占主文件的阅读位置。


