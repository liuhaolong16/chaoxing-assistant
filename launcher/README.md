# 桌面客户端（启动器 + 单文件安装器）

给「不想开命令行、只想双击一下就挂课」的场景。**它不是第二套引擎**：界面点「开始挂课」调的是
`toolkit/src/cli.mjs watch start`，和 AI 调的是同一份 CLI、同一个后台守护，只是多了一层 WinForms 外壳。

## 怎么构建

```
node scripts/fix-cs-bom.mjs        # 改过 .cs 之后先补 BOM（edit/write 不保留 BOM）
node scripts/build-launcher.mjs    # 出两个产物 + 过 5 道产物门
```

产物（版本号只取 `manifest.json` 的 `pkgVersion`）：

| 文件 | 用途 |
|---|---|
| `dist/cxstudy-launcher-<ver>.zip` | 便携版，解压双击 `Launcher.exe` |
| `dist/cxstudy-setup-<ver>.exe` | 单文件安装器（内嵌上面那个 zip） |

`dist` 里已有同版本产物时脚本会拒绝重出（先 `node scripts/bump-version.mjs patch`）；
只有 zip 没有 exe 的半成品会被自动清掉重来。

## 怎么装

```
cxstudy-setup-<ver>.exe                       # 双击，图形安装
cxstudy-setup-<ver>.exe --silent --dest D:\某个目录   # 静默安装（AI 可驱动）
cxstudy-setup-<ver>.exe --dest C:\某个目录 --allow-c-drive  # 装 C 盘要显式放行
```

- **默认探测 D 盘 → E 盘，装到 `<盘>:\cxstudy-app`**；都没有才回退 C 盘，且装 C 盘需显式 `--allow-c-drive`。
  （0.19.2 之前是写死 `D:\DeepSeek\cxstudy-app`，别的机器很可能没有 D 盘 —— 已改成探测。）
- 装完写 `<dest>\.install-path`，卸载脚本靠它找目录，不再假设 `%LOCALAPPDATA%`。
- 桌面 / 开始菜单快捷方式由安装器创建；卸载跑 `uninstall-launcher.cmd`（学习数据在服务端，不受影响）。

## 启动器里有什么

- 课程 ID / 班级 ID / 人名 ID / 倍速 / 达标比例 / `--headed` → 保存到 `%LOCALAPPDATA%\cxstudy\launcher.json`
- 「开始挂课」= `watch start`；每 3 秒读 `%LOCALAPPDATA%\cxstudy\watch\state.json` 显示状态 / PID / 章节 / 完成-跳过-失败数
- 「装浏览器扩展」：把 `<app>\extension` 复制进剪贴板并打开浏览器扩展页（选目录那步仍需人工点）
- `Launcher.exe --selftest`：把 dir / node / cli / state / `watch status --json` 写到
  `%LOCALAPPDATA%\cxstudy\launcher-selftest.txt` 后 `Exit(0)` —— **别在自检分支后继续 `Application.Run`，会挂住不退**（踩过）

## 产物门（`scripts/build-launcher.mjs` 里，任一不过就删产物）

1. 两个文件都 > 10MB（小了说明没带 `runtime/node.exe` 或 payload 没内嵌）
2. zip 里必须有 `Launcher.exe` / `runtime/node.exe` / `toolkit/src/cli.mjs` / `BUILD-INFO.json` / `install-launcher.cmd`
3. zip 里 `BUILD-INFO.json` 的 `pkgVersion` == 文件名版本（读回 zip 内容，不信 stage）
4. `Launcher.exe` 字节里能找到「超星小助手」（窗口标题的中文确实进了 exe）

**实测更正（2026-12-01）**：去掉 `/codepage:65001` 在本机**没有复现乱码**，所以它是预防措施，
不是已被证实的故障修复；能证实的是第 4 条检查本身有效（含该串的 exe 命中、不含的不命中）。

## 改界面

只改 `Launcher.cs`（15KB，单文件 WinForms）/ `Installer.cs`。编译用系统自带 csc，不需要装 VS：

```
C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe
```

编译参数（脚本已固化）：`/nologo /target:winexe /optimize /codepage:65001`
`+ /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.Web.Extensions.dll`
安装器还要 `/r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll` 与 `/resource:<zip>,payload.zip`。

坑：

- **csc 输出文件被占用**会报 CS0016 → 先关掉正在跑的 `Launcher.exe` / `setup.exe`
- 安装器解压时必须**剥掉 zip 里的 `cxstudy-assistant/` 前缀**，否则会装成 `app\cxstudy-assistant\...`（踩过）
- exe 没签名，首次运行会被 SmartScreen 拦一次（「更多信息 → 仍要运行」）

## 未做（等用户裁决，不是遗忘）

单实例锁 / 托盘常驻 / 开机自启 / 进度条与剩余时间 / 安装向导页 / 代码签名。
开机自启属持久副作用，必须用户同意后才能加。
