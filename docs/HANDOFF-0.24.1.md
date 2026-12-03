# 收尾交接：cxstudy 0.24.1 / 扩展 0.3.3

日期：2026-12-03
工作仓：`D:\deep seek工作区3\cxstudy-toolkit`
分支：`feat/launcher-0.24.0`
提交：`5768fc6`（已推到 `origin/feat/launcher-0.24.0`，`cc8f718..5768fc6`）

## 一句话结论

同学说的「自动跳转根本不行、视频播完会停」，**根因找到了**：`goNext()` 查找「下一节」时先命中扩展自己的浮窗按钮 `#cx-next`，点下去只是再调一次 `goNext()`，页面原地不动。已修，并用真 Chromium + 跨域 iframe 做了端到端仿真（修复前 FAIL，修复后 PASS）；0.24.1 安装包已重建、安装后版本与扩展版本均已核对。

## 这轮改了什么

1. **`goNext()` 自命中浮窗（主因）**
   - `findNextButton()` / `findBackButton()` 现在跳过整个 `panel`。
   - 旧行为：浮窗里「下一节」是页面上唯一精确匹配，先被选中；点击只触发 `goNext()`，不导航。
2. **跨域视频 iframe 收不到脚本**
   - `extension/manifest.json` matches 从 3 条扩到 6 条：新增 `*/ananas/modules/video/*`、`*/ananas/modules/audio/*`、`*/ananas/modules/*`。
3. **视频播完顶层不知道**
   - 子 frame `ended` → `postMessage({type:'cx.video-ended'})` → 顶层 `scheduleNext()` 1.2s 后跳。
   - 不再只靠后台标签页会被节流到几十秒的 `setInterval`。
4. **顶层把跨域 iframe 误判成“无视频”**
   - 子 frame 每 1.5s 发 `cx.video-state` 心跳；6 秒内有心跳就显示「子窗口视频播放中」，不按 `skipDelayMs` 跳走。
5. **`goNext` 只会点两个按钮**
   - 兜底顺序：下一节按钮 → 目录下一个未完成章节 → 返回课程 → `history.back()` → 用 `courseId/clazzid` 回课程页。
   - 目录查找会遍历 iframe 内文档，并排除当前章节。
6. **短 chapterId 排除失败**
   - 旧代码要求 chapterId ≥5 位数字；短 ID 匹配不上会把当前章节再点一遍。现在按属性值精确比较，不限长度。
7. **cards 直链一刀切**
   - CLI 实测 cards 连播能记账（38/117→43/117），旧门禁与事实矛盾；现在只拦非学习通页面，解码判据交给 `tickTop`。

## 交付物（已生成）

目录：`D:\deep seek工作区3\release-0.24.1\`

| 文件 | 大小 | SHA256 |
|---|---|---|
| `cxstudy-setup-0.24.1.exe` | 35,832,832 | `0bc31430405a430d6515a64394120aaad4e91e296cc676463b3442c26b10d132` |
| `cxstudy-launcher-0.24.1.zip` | 35,718,452 | `144d817d7692d2b5171388abdaeddba0a043110e7fdfed8f9f78b970da08ed40` |
| `SHA256SUMS.txt` | 185 | 与上两行一致 |

源码构建产物同名文件在 `D:\deep seek工作区3\cxstudy-toolkit\dist\`。

## 已做的验证（可复跑）

- `node --test`（在仓库根跑，900 条）：**900 / 0 fail / 7 skip**。
- `node scripts/selftest.mjs`：**29 项全绿**。
- `node scripts/build-launcher.mjs` 产物门：体积、392 条内嵌条目、`BUILD-INFO.pkgVersion=0.24.1`、中文不乱码，全部通过。
- 包内 `extension/manifest.json` = `0.3.3`；`content.js` 含 `panel.contains(el)` 与 `cx.video-state`。
- 解包 `Launcher.exe` FileVersion / ProductVersion = `0.24.1.0`。
- 静默安装到全新目录 `D:\deep seek工作区3\_setupcheck5-0.24.1`：exit 0，安装后 `Launcher.exe` = `0.24.1.0`，安装目录内扩展 = `0.3.3`、含浮窗排除修复。
- 端到端仿真 `test/browser-mock/run.sh`：Linux Chromium 146 + 真扩展 + `mooc2-ans` 跨域 iframe，视频 1s 播完后顶层点到下一章节，输出 `PASS`。修复前同一夹具状态停在「→ 下一节」、`data-clicked` 永不出现。

> 注：Windows 本机 Chrome 146 的 headless 对 `--host-resolver-rules` 报 "Multiple targets are not supported"，没跑成同样的 headless 仿真；Linux Chromium 已跑通，逻辑与扩展代码一致。真实 Chrome 手动验收仍建议做一次。

## 还没做 / 边界（别当成已完成）

- **npm 仍是 0.13.0**，0.24.1 未发布；需要用户 npm 凭据。
- **GitHub Release 未发**，main 未合并。
- **安装包未签名**：没有 PFX 证书，SmartScreen 会提示；不能对外说“已签名”。
- 开发者模式「加载已解压」的扩展，换目录后仍需在 `chrome://extensions` 手动点一次「重新加载」；商店/Chrome 托管更新才会自动刷新页面。
- `FeatureCenter` 的 1080×680 / 150% DPI 缩放仍未做视觉验收（代码在，截图没拿到）。
- 同学侧真实证据仍缺：浏览器、扩展版本、完整课程 URL（studentstudy/cards、有无 enc）、浮窗状态文案、Chrome 扩展页报错。当前修复依据是代码 + 仿真，不等于覆盖所有学校版式。

## 给 DSH 的下一步

1. **先读** `docs/EXTENSION.md` 的「自动连播的正确判据（0.3.3）」与 `CHANGELOG.md` 0.24.1 段，不要按旧文档「不要用直链」继续执行。
2. 在 Windows 仓 `feat/launcher-0.24.0` 上继续；**不要用云主机 `/home/user/Doubao/chats/.../cxstudy-work` 的旧 `c76478d` 覆盖**，它缺 DPI 两个提交。
3. 若要合 main：先跑 `npm run verify:all`，再合并；Release 附件用 `release-0.24.1` 三件套。
4. npm 发布前先确认用户已 `npm login`；不要拿 `GH_TOKEN` 直接 push（会 403）；用 keyring 的 `gho_` token：`git -c credential.helper="!gh auth git-credential" push`。
5. 让同学再试时，优先收三样：①课程页完整 URL；②浮窗状态那行字；③`chrome://extensions` 里本扩展的版本与报错。若仍停，先看状态是「找不到下一节/下一任务点（目录 N 项 · 历史 M 步）」还是「子窗口视频播放中…」，两者指向不同断点。

## 复跑命令

```powershell
cd 'D:\deep seek工作区3\cxstudy-toolkit'
node --test (Get-ChildItem 'test\*.mjs').FullName
node scripts/selftest.mjs
node scripts/build-launcher.mjs
```

Linux 仿真（云主机或 WSL）：

```bash
cd /path/to/cxstudy-toolkit
bash test/browser-mock/run.sh
```

静默安装（PowerShell 直接调用，路径带空格也能正确引用）：

```powershell
& 'D:\deep seek工作区3\release-0.24.1\cxstudy-setup-0.24.1.exe' --silent --dest 'D:\deep seek工作区3\_setupcheck-new'
```

## 版本矩阵

- 产品：0.24.1
- 扩展：0.3.3
- `package.json` / `manifest.json pkgVersion` / `AGENT-CONTRACT.md`：0.24.1
- 分支 HEAD：`5768fc6`
