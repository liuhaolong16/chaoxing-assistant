# 浏览器扩展：为什么需要它，以及怎么装

> **装在哪台机器上，比装没装更重要。** 扩展必须装进**你本人日常登录学习通的那个 Chrome**。
> 如果命令是在云端/沙箱窗口里执行的，扩展会装进那台临时机器的 Chrome——沙箱一回收就没了，
> 你自己的 Chrome 里周一个扩展都没有。`scripts/install-extension.ps1` 现在会在这种环境直接拒装
> （`DOUBAO_SANDBOX_TYPE` 不是 `Local` 就退出码 3）；看到这条报错，就在**自己电脑**上双击重跑。

## 一句话

**只有跑在你真实登录过的那台浏览器里的脚本，才能让学习通认账。** 扩展是目前唯一能让脚本"跟着页面走"的方式。

## 为什么不能靠 CLI / CDP 注入

| 方案 | 能不能让任务点变绿 | 原因 |
|---|---|---|
| `cxa play`（headless） | ❌ | 视频真播、心跳真发，但平台判定这不是"真人学习" |
| `cxa play --headed` | ❌ | 有窗口也没用——浏览器是全新 profile，缺课程级 cookie |
| CDP `Page.addScriptToEvaluateOnNewDocument` | ❌ | 能持久注入，但同样缺课程级 cookie；且 DSH 内置浏览器只开 `remote-debugging-pipe`，外部连不上 |
| **扩展 + 你已登录的浏览器** | ✅ | 脚本在你自己的浏览器里跑，带完整 cookie 与设备环境 |

**实测数据**（同一门课 `265932816`）：

```
headless 播「欢迎你入课」291s   → 任务点仍是橙色 1
我自己起的有头浏览器播「学习榜样」140s → 任务点仍是橙色 1
你的 Chrome 播「欢迎你入课」291s  → 变成绿色 ✓，进度 10/40 → 11/40
```

差别不在有头/无头，在于**浏览器里有没有平台下发的课程级 cookie**：

```
265932816enc    265932816ut    265932816cpi    265932816t
```

这四个是平台在**真实访问时**写进去的，`~/.cxstudy-toolkit/cookies.json` 里导出的 19 条账号级 cookie 覆盖不到。

## 为什么不用 Tampermonkey

Tampermonkey 本身很好，但它**必须从 Chrome 应用商店安装**。在校园网/内网/无法访问 `chromewebstore.google.com` 的环境里装不上。

实测本机：

```
https://chromewebstore.google.com  → fetch failed
https://clients2.google.com        → fetch failed（CRX 下载源）
https://www.google.com             → fetch failed
```

所以这个项目自带一个**最小 MV3 扩展**，用「开发者模式 → 加载未打包的扩展程序」安装，**全程不需要网络**。

## 一条必须遵守的路径纪律

**不要用直链打开视频页。**

```
❌ 错：https://mooc1.chaoxing.com/mooc-ans/knowledge/cards?clazzid=...&knowledgeid=...
✅ 对：从 https://mooc2-ans.chaoxing.com/mooc2-ans/mycourse/studentcourse?... 章节列表里点进去
```

点进去后地址会变成：

```
https://mooc1.chaoxing.com/mycourse/studentstudy?chapterId=...&courseId=...&clazzid=...&cpi=...&enc=<32位十六进制>&mooc2=1&...
```

**`enc` 是什么**：它是页面下发的**客户端签名**，只能从真实页面取，不能自己算（算出来的能播，但平台不认）。

> **2026-11-30 实测纠正（作废下面两条旧结论）**：CLI 走 `knowledge/cards` 直链**是能记账的**。
> 实证：同一条 cards 路径连播 5 段视频，平台计数 38/117 → **43/117**（`cxa chapters` 独立复核 43/117），每段 +1；
> 更早的批次也是同样规律（32→38、29→32）。所以「必须用扩展、CLI 永远不记账」这个说法**不成立**。
>
> 真正会导致「播了不记账」的是**视频没解码**（`videoWidth = 0`，只有封面），常见于内置浏览器 / 远程浏览器 / HEVC 解不了；
> 以及**没播到结尾**（`currentTime < duration - 1`）。判据看这两个数 + 平台计数，不看「用没用扩展」。

**这条纪律现在由扩展强制执行**，不再只写在文档里：

- 页面不是 `/mycourse/studentstudy?...&enc=<≥16位>` → 浮窗显示 `⛔ 直链页（cards）：回去从章节列表点进`，**不播放、不跳节**。
- 打开了正确的页，但 6 秒内 `videoWidth` 还是 0（只有封面）→ 浮窗显示 `⛔ 视频没解码（只有封面）：换 Edge，或退出内置/远程浏览器`，同样不假装在播。

理由不是洁癖：直链页和"只有封面"的页面，播再久平台也不记账；装作在播只会让人以为进度在走。

## 怎么证明"扩展真的在跑 + 路径对"（`cxa ext alive`）

`cxa ext status` 只看 Chrome 里的记录，证明不了 content script 真的注入了页面。扩展现在每 5 秒往 `chrome.storage.local` 写一份心跳：

```json
{"t": <毫秒时间戳>, "href": "...", "path": "ok|direct|noenc|unknown", "pathOk": true, "reason": "...", "ready": 4, "vw": 1280, "playing": true}
```

CLI 侧 `cxa ext alive` 去 profile 的 `Local Extension Settings\<ID>\` 里读最新几个 LevelDB 文件（只做文本扫描，不解析 LevelDB），给出三种结论：

| 结论 | 含义 | 处理 |
|---|---|---|
| `✓ 在跑` + 路径正确 | 扩展注入成功，页面合规 | 看后面 `playing` 是否在播 |
| `! 在跑，但…` | 扩展活着，但页面是直链/缺 enc/没解码 | 按浮窗或输出的那句提示做 |
| `✗ 记录在，没有心跳` | 记录在，content script 没注入（扩展禁用、页面不对、浏览器不是本机真实那个） | 打开正确的视频页，等 5 秒再跑一次 |

心跳只在本机有效：它读的是这个 profile 的存储，换台机器要从头验。

## 扩展记录到底存在哪（别找错文件）

想查「装没装」，看 `%LOCALAPPDATA%\<浏览器>\User Data\<profile>\Secure Preferences`，不是 `Preferences`。

- Chromium 把 `extensions.settings` 划进受保护偏好（`chrome_pref_service_factory.cc` 里 `kExtensions` 走 `SPLIT`），拆分后落在 `Secure Preferences`；`Preferences` 里这个键通常是空的。
- 每条记录带 `location`：`4` = 加载已解压（我们的形态），`1` = 商店装，`3` = 外部注册表，`5`/`10` = 组件。
- 只有 `location=4` 才把 `path` 当绝对路径存；打包装的存相对 `id\ver_0`，组件扩展的 path 经常指向已删除的旧版本目录——**所以「path 不存在」不能当坏了判**。
- 卸载后经常留「墓碑」：只剩 `state` 壳子，没有 `location/manifest/path`。这些条目不算数，统计时要扣掉（`cxa ext status` 会单独报残留条数）。

## 扩展 ID 是路径算出来的

未解压扩展的 ID = `sha256(路径)` 前 16 字节映射到 `a`–`p`，由 Chromium 内部完成，路径还经过一次规范化，**离线算不准**。已用本机安装记录反验：同一份内容换个目录，ID 就变了。

```
# 同一个扩展 ID 会对应多个目录：装过几份、哪份在生效，看「扩展详情」里的
<你的仓库>\extension  → ifncmmbnoohhmdocfneaplcooeodiini
D:\<另一份仓库>\extension    → kabhpnnigmmcbeddihhdnecahbocmgmn
```

后果有两条：

1. 扩展的 `chrome.storage.local` 按 ID 分目录存（`Local Extension Settings\<ID>`）。**换路径重挂 = 换 ID = 旧开关和已播记录全看不到**。所以路径要固定，别随手挪。
2. 想提前知道「这个目录装进去是什么 ID」，别自己算，问浏览器——`cxa ext id --path <目录>` 读现有记录；没装过就加 `--oracle`，它会起一个临时 Chrome（约 0.5 秒，屏幕闪一下空白窗口）用 CDP `Extensions.loadUnpacked` 现场算。

`cxa ext doctor` 就是给「路径烂了」这种情况收尾的：把仓库里的 `extension` 复制到固定目录 `%LOCALAPPDATA%\cxstudy\extension`，再给三步人工操作（移除旧记录 → 加载这个固定目录 → 以后只挪这个目录）。不能替人改：`Secure Preferences` 带 `super_mac`，外面改一个字节整条记录就被丢弃。

## 已知坑：页面上有多个 `<video>`

学习通的播放页不止一个 video 元素——可能有预加载壳、隐藏元素、广告位。**取第一个会拿到错的**。

踩坑现场（0.2.0）：

```
播放器显示：12:17 / 1:43:52   = 737 秒
浮窗显示：  81 / 6232          = 81 秒
```

差一个数量级。脚本一直在对一个 81 秒的空壳下"播放/倍速/静音"命令，真正的主播放器没动，**所以播了也不算**。

**0.3.0 的修法**：收集所有带 `src` 的 video，按 `duration` 降序取最大的（主视频几十分钟，壳子通常 NaN 或极短）。同时加 `muteAll()` 静音页面上全部 video/audio。

**0.3.1 的自证**：如果页面上的 video 多于一个，浮窗会显示诊断后缀：

```
81/6232 · 2x · 静音 · [3个:6232,81,0]
```

方括号里是「页面上一共有几个 video : 各自时长」。**你一眼就能看出它选的是不是最长那个**。

**验收判据（唯一可信）**：浮窗上的秒数必须和播放器上显示的一致。不一致 = 还在管错元素。

## 扩展怎么工作

```
extension/
├── manifest.json    MV3 清单，content_scripts 匹配 3 个学习通页面
└── content.js       实际逻辑，all_frames:true
```

关键设计：

1. **`all_frames: true`**
   学习通的播放器在 iframe 里（`modules/video/index.html`）。不开这个，脚本看不到 `<video>`。

2. **每个 frame 管自己的视频，只有顶层建浮窗**
   - 任意 frame：找自己文档里的 `<video>`，静音 + 2 倍速 + 播放
   - 顶层 frame：建右下角浮窗、递归找「下一节」按钮、处理无视频时的跳过

3. **无视频自动跳过**
   进入一个只有文档/练习的知识点，等 3 秒自动点「下一节」。

4. **播完自动进入下一个**
   分两种情况（学习通的视频页**没有**「下一节」按钮，这一点踩过坑）：
   - 页面有「下一节」按钮 → 直接点
   - 没有 → 点「返回课程」回到章节列表，再用 `sessionStorage` 标记续播，列表页加载后找**第一个未完成的任务点**（带 `ans-job-icon-clear` 且文本末尾有任务点数的 `chapter_item`）点进去

   > 旧版（0.1.0）只实现了第一种，所以在学习通上播完就停住不动。0.2.0 修掉了。

5. **浮窗可拖动、可暂停**
   右下角显示 `1824/6232 · 2x · 静音`，有「暂停」和「下一节」两个按钮。

## 装法

### 一键脚本（推荐）

```powershell
powershell -ExecutionPolicy Bypass -File scripts\install-extension.ps1
```

它会：校验扩展文件 → 找到 Chrome → 打开 `chrome://extensions` → 把扩展路径放进剪贴板 → 打印剩余三步。

### 手动四步

1. Chrome 地址栏输入 `chrome://extensions` 回车
2. 右上角打开 **开发者模式**
3. 左上角点 **加载未打包的扩展程序**
4. 选这个目录：

```
<仓库路径>\extension
```

装好后列表里会出现「**超星自动连播**」。

### 更新扩展后：页面会自动重载（0.3.2 起）

0.3.2 加了一个 MV3 background service worker：当 Chrome 把扩展更新到新版本时，
`chrome.runtime.onInstalled` 的 `reason=update` 会触发，只刷新**已打开的学习通课程页**，
不再让旧 content script 继续跑在页面上。它不会刷新 `chrome://extensions`、扩展页、搜索页或其他网站。

两个必须说清的边界：

- **商店/Chrome 托管的更新**：Chrome 自动下载新版本并触发 `onInstalled(update)`，页面会被自动刷新。
- **开发者模式「加载已解压」**：Chrome 不会自动发现磁盘上的文件变了。首次装 0.3.2、以及以后每次
  替换 `extension` 目录后，仍要在 `chrome://extensions` 里点一次「重新加载」；之后**同一次浏览器会话内**
  如果扩展再次被 Chrome 更新，页面重载才是自动的。这不是代码能绕过的浏览器限制，文档不把它说成自动。

装完/更新后自检：

```powershell
cxa ext status      # 看扩展版本与心跳
cxa ext alive       # 看页面里 content script 是否还活着
```


### 交给 AI 装（GUI 点击 + 截图验证）

Chrome 只认人工点击，脚本刷不进去，所以这一步可以由 AI 用 GUI 工具代点——这是整个项目里**唯一允许 GUI 的环节**（播放、登录永远只走 `cxa`）。

1. 先跑 `scripts\check-env.ps1`，退出码必须是 `0`；`3` 表示当前是云端/沙箱，先切回本机再说。
2. 跑 `scripts\install-extension.ps1`：起浏览器、开 `chrome://extensions`、把路径放进剪贴板。
3. AI 代点三步：开发者模式 → 加载已解压的扩展程序 → 粘贴路径回车。
4. 成功判据是**截图**里能看到条目且开关为开，不是命令返回好看。
5. 装完收手，GUI 不再用于业务页面。

分区表（装错地方/装完没反应时对照）：

| 现象 | 原因 | 处理 |
|---|---|---|
| 列表里没有条目 | 加载的是仓库根而不是 `extension` | 重选含 `manifest.json` 的那一层 |
| 有条目但灰 | 被禁用 | 打开右侧开关 |
| 开关开、视频页无浮窗 | 页面在加载前就打开了 | F5 刷新 |
| 换浏览器后失效 | 扩展绑 profile 不绑账号 | 在登录学习通的那个浏览器里重装 |

## 验证装没装成功

先跑一条命令，比肉眼翻扩展列表准：

```
cxa ext status          # 记录在 + 路径在 + 启用 = ready，退出码 0
cxa ext status --json   # 给脚本/其他 AI 用
cxa ext doctor          # 路径悬空时给出修法
cxa ext alive           # 扩展真的在跑吗 + 当前页路径/解码对不对（读心跳）
```

然后打开任意学习通视频页，右下角应出现浮窗。如果没出现，按顺序查：

| 现象 | 原因 | 处理 |
|---|---|---|
| `ext status` 说「没有记录」 | 没加载成功 | 重新点「加载未打包的扩展程序」 |
| 说「目录已不存在」 | 扩展被挪走/删了 | `cxa ext doctor` 按提示重挂 |
| 有记录但列表是灰的 | 被禁用 | 打开它右侧的开关 |
| 有扩展、开关开着，视频页还是没浮窗 | 页面没刷新 | F5 刷新一次 |
| 刷新后有浮窗但视频不播 | 浏览器自动播放被拦 | 点一下页面任意位置，再刷新 |
| 浮窗显示「无视频，等待跳过…」 | 这个知识点确实没有视频 | 正常，3 秒后自动跳下一个 |

## 已知边界

- **只在 Chrome / Edge 等 Chromium 浏览器可用**。Firefox 需要改 manifest 的 `browser_specific_settings`。
- **页面结构改版会失效**。「下一节」按钮靠文本匹配，如果平台改名，需要同步改 `content.js` 里的 `findNextButton`。
> **扩展与 CLI 的默认倍率不同，这是有意的，别当成 bug**：
> 扩展 `content.js` 默认 **2x**（挂课场景，`manifest.json` 描述也写「自动 2 倍速」）；
> `cxa play` / `cxa watch start` 默认 **1x**（有 `--rate` 可调）。
> 两者是**独立入口**，改一个不会影响另一个；想统一就把扩展的 `CFG.rate` 改成 `1`（见下一条）。

- **2 倍速是否被平台判异常尚未确证**。实测 2x 能正常记账，但不同学校/课程口径可能不同。介意的话把 `content.js` 顶部 `CFG.rate` 改成 `1`。
- **扩展不做任何伪造上报**。它只是替你点播放、点下一节、调倍速和音量。

## 不需要扩展的路径：`cxa watch`（2026-11-30 实测）

平台记账看的是**页面自己打点**，不是扩展。实测在 `studentstudy?chapterId=…&enc=…` 页面里 `video.play()` 后：
videoWidth=1280、readyState=4、2x 稳定、currentTime 按 2x 走；页面自身每 10 秒左右请求一次
`mooc-ans/multimedia/log/…&playingTime=…&duration=…` —— 这就是记账请求。

所以给"没有 `chrome://extensions` 的环境"（豆包内置浏览器 / 沙箱 / 远程桌面）准备的是 CLI：

```powershell
cxa watch start --cid <id> --clz <id> --cpi <id> [--rate 2] [--ratio 1]
cxa watch status --json
cxa watch stop
```

- `start` 起一个后台守护：服务端 302 现生成 enc → 打开 studentstudy → 在 `cards → modules/video` 两层 iframe 里真播到达标线 → 下一个知识点。
- 状态写 `%LOCALAPPDATA%\cxstudy\watch\state.json`（pid / 当前章节 t、dur / 完成、跳过、失败清单）。
- 主 agent 只需 `start` 一次 + 每几分钟 `status`，**不需要 GUI 点、不需要子 agent 盯着浏览器**。
- 前提仍是**本机真实 Chrome profile + cookies**；云/沙箱会被直接拒绝。扩展过期/没装都不影响这条路径。

与 `cxa play` 的分工：`play` 走 `knowledge/cards` 直链（快，但页面只有封面、平台不记账），
`watch` 走 studentstudy（慢，但平台认）。要"过任务点"用 watch，要"看看这章讲什么"用 play。
