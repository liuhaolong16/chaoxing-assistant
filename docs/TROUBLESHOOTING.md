# 排障（TROUBLESHOOTING）

> 顺序固定：**先跑这两条，再往下查**。90% 的问题它们已经能定位。
>
> ```bash
> cxa auth status    # 登录态还在不在
> cxa check          # 五道判据门，红项一定带 evidence
> ```
>
> `cxa check` 的 `skip` **不等于通过**；`progress` 说「数字变了没」，`authentic` 说「是不是我们的
> `cxa play` 播的」——两门要一起看，单看 `progress` 会把「别人自己刷的进度」算成你的成功。
>
> 本文是**快速表**；按现象查更全的处置、以及迭代以来的真实坑，读 [`ERROR-SOLUTIONS.md`](ERROR-SOLUTIONS.md)。

---

## 一、装不上 / 装了不是新版

| 现象 | 原因 | 处置 |
|---|---|---|
| `cxa` 命令不存在 | shim 没写进 PATH | 重跑 `install.sh`（或 `install.cmd`），按它打印的 PATH 提示操作；Windows 用 `setx` 后**必须重开终端**（进程树继承旧环境） |
| `cxa --version` 与 `manifest.json` 的 `pkgVersion` 不一致 | 装到的是旧包。npm registry 曾长期停在 0.13.0，而仓库已到 0.2x | 用离线包或从仓库装；**核版本是装的最后一步，不是可选项** |
| 双击 setup.exe 后版本号变了、程序还是旧的 | exe 被占用时安装器只改了 `BUILD-INFO.json`（假升级） | 先关掉 `Launcher.exe`（进程名是 **Launcher**，不是 cxstudy），重装后核 `Launcher.exe` 的**字节数与时间戳** |
| 安装到一半报错 / 卡住 | D/E 盘不可写，或目标目录被杀软占用 | 换目录：`cxstudy-setup.exe --dest D:\你的目录`；装 C 盘要显式加 `--allow-c-drive` |
| 解压后 `node src/cli.mjs` 报找不到模块 | 解压时丢了目录层级（压缩工具把 zip 条目拍平了） | 用系统自带解压（Windows 资源管理器 / `unzip`）；0.16.x 的旧离线包条目分隔符是反斜杠，Linux/macOS 解不开，需换新版包 |
| macOS/Linux 上 `bash install.sh` 报 no such file | 旧包里没有 `install.sh` | 用 0.23.0 及以后的包；或直接 `node src/cli.mjs setup` |

---

## 二、登录 / 会话

| 现象 | 原因 | 处置 |
|---|---|---|
| 所有查询都空、`auth status` 说会话不可用 | 登录态过期（最常见） | `cxa auth login`；或自己导出 cookie 后 `cxa auth import <文件>` |
| 登录时浏览器弹出来但登录完不会再继续 | 扫的是别的账号，或登录页被风控 | 重跑 `cxa auth login`，在同一次弹窗里完成 |
| 换机器后全空 | cookie 不跟机器走 | 在新机器上重新登录（配置目录在仓库外，不随 git 走） |
| 提示「enc 无效」 | `enc` 是页面下发的**会话级签名且绑定参数**，不能复用也不能自己构造 | 走带浏览器的命令（`play` / `chapters` / `pan`），让程序现取 |

---

## 三、浏览器

| 现象 | 原因 | 处置 |
|---|---|---|
| `cxa doctor` 里「本机浏览器」红 | 没装 Chrome/Edge，或装在非标准路径 | 装 Chrome/Edge；或设 `CX_CHROME_PATH=<exe 绝对路径>` |
| 报「在云/沙箱里不能跑」 | 当前在宿主虚拟桌面/容器里（`DOUBAO_SANDBOX_TYPE` 非 `Local`） | 把任务切到用户本机；确实要在受控云端调试才用 `CXA_ALLOW_CLOUD=1` |
| 窗口最小化后截图全白 | 视口被压到 300×150 | 程序会自动 `Emulation.setDeviceMetricsOverride`；仍白就加 `--headed` 让窗口正常显示 |
| `Page.captureScreenshot` 偶发超时 | CDP 截图在慢机器上会超时 | 程序已重试 4 次；持续失败就降 `--rate` 后重跑 |

---

## 四、播放与任务点

| 现象 | 原因 | 处置 |
|---|---|---|
| 播完了但进度没涨 | 平台没记账：不是本机浏览器 / 被风控 / 播放的是别人的会话 | `cxa check --before <旧值> --after <新值> --total <总数>`，看 `authentic` 门 |
| 倍速自己掉回 1x | 平台在 `ratechange`、换源、重建 `<video>` 时会重置 `playbackRate` | 程序已有守护并把「被打回 N 次 / 纠回 N 次」报出来；**没报这个数字 = 没读到统计，别当 2x 播完了** |
| 文档任务点滚到底也不记账 | 文档任务点不是「看完」触发的 | 走 `cxa play`（它对文档任务点单独发一个 GET），不要手动滚 |
| 提交了任务点但状态没变 | 提交是两步：先 `btnBlueSubmit` 再 `#popok` | 用 `cxa quiz --submit`，它已经做了第二步 |
| 视频画面全是乱码方块 | 字体反爬（私有区字符） | 不要解析文本，走截图 |
| 对已完成的任务再点一次 | 播放成功 ≠ 平台重复记账 | 属正常；判断是否真涨看 `progress` 的前后差值 |

---

## 五、数据为空 / 数字对不上

| 现象 | 原因 | 处置 |
|---|---|---|
| `cxa materials --find 课件` 0 条 | 旧实现只比文件名 | 现在比**完整路径**且默认把目录算命中；仍 0 条说明这门课确实没这个字 |
| 课表里 6 门课 UID 撞车 | 非超星平台开的课 `courseId=0` | 程序改用 `课程名哈希` 兜底；自己写脚本时要注意 |
| 通知里的课程名空 | `courseName` 藏在 `cparams.funConfig.content` 三层深 | 程序两层都认；自己解析别只看顶层 |
| 章节名「第四节」识别不出 | 中文数字 | 程序支持 十/十二/二十一；新写法要补 `cnToNum` |
| 云盘只列了前几条 | `cxa pan` 只读根目录第一页，翻页要每次重取 `enc` | 输出会明说「共 N 项，本页 M 项」；要进子目录按 `docs/NOT-DONE.md` 的延后项处理 |
| PBL 一直「暂无任务」 | 账号里真没有分组任务 | 是「没有」，不是「取不到」；换有 PBL 的课再验 |

---

## 六、提醒与日历

| 现象 | 原因 | 处置 |
|---|---|---|
| 导进手机日历后整表偏 8 小时 | `.ics` 用了 `TZID` 但缺 `VTIMEZONE` | 程序已改用 UTC（`DTSTART:...Z`）；自己生成时照做 |
| 日程导进去了但不会响 | 没 `VALARM` | 程序给每个 VEVENT 都加了；自己写要补 |
| 计划任务建成功但从不执行 | `schtasks` 把 `/TR` 里的路径按空格截断 | 只用纯 ASCII、无空格目录（`--rundir`）；程序在不安全时会建 junction 绕开 |
| 提醒只报「有作业」不说是哪门 | 旧版把「待批阅」当「未交」 | 0.22.55 已修；核版本，再看 `cxa remind --tick` 的输出（**没有 --json**，别照抄） |

---

## 七、桌面客户端

| 现象 | 原因 | 处置 |
|---|---|---|
| 客户端显示版本与实际不符 | 读的是 `BUILD-INFO.json` 而不是 exe | 核 `Launcher.exe` 的字节数与时间戳 |
| 客户端里 AI 接入配置贴过去不生效 | 路径指向的 `mcp/server.mjs` 不存在（装的是旧包） | 用启动器「功能中心」里的「复制 MCP 配置」；或确认 `args[0]` 指向的是**当前安装目录**下的 `mcp/server.mjs` |
| 数据目录里有别的软件的文件 | 老版本把客户端数据写进 `%LOCALAPPDATA%\cxstudy`，与官方「学习通」桌面客户端同目录 | 0.23.0 起改到 `%LOCALAPPDATA%\cxstudy-assistant` 并自动迁移；旧目录里属于官方客户端的文件**不要删** |
| **命令行有新功能，客户端面板没有** | 客户端与 CLI 是**两个独立产物**，只 `git pull` 升了 CLI、没重装客户端 | 跑 `cxa doctor` 看 `versions` 行：`pass` 一致 / `skip` 客户端没开拿不到版本 / `fail` 会直接给出「重装 setup.exe」或「git pull」；`cxa agent --json` 的 `versionDrift` 同源 |
| **播放了但进度没涨，扩展明明装着** | 扩展是第三个独立产物，装的是旧版（只 `git pull` 不会更新已加载的扩展） | `cxa doctor` 的 `extension` 行会报「已装 vX ≠ 仓库 vY」并给重载建议；显示「版本未知（开发者模式加载）」说明你用的是解压加载，需要手动 Reload |

---

## 八、给 AI 的排障纪律

1. **不要猜**：`{ok:false, reason}` 里的 `reason` 原样转告用户，不要改写成「可能网络问题」。
2. **区分三态**：「没有数据」「取不到」「解析失败」是三件事，处置完全不同。
3. **别用宿主浏览器绕过**：换成宿主侧边栏浏览器只会得到「看起来跑通了、其实没登录」的假绿。
4. **改配置前先备份**：配置目录在 `cxa agent --json` 的 `dataDir` / `CXA_HOME`，不在仓库里。
