# 三分钟开始用

> **唯一需要先读的文件。** 其余按需查（见第 6 节）。
> 要求 Node ≥ 22；**零第三方依赖，不用 npm install**。
> 下文用 `cxa` 代指 `node src/cli.mjs`（`npm i -g .` 后才有真的 `cxa` 命令）。

## 1. 装 + 开箱向导

```bash
git clone https://github.com/liuhaolong16/chaoxing-assistant.git
cd chaoxing-assistant
node src/cli.mjs setup
```

`setup` 走七步：环境 → **登录（必需）** → 验证 → 提醒（可选）→ 装提醒（可选）→ 推送（可选）→ 收尾。
只看计划 `node src/cli.mjs setup --dry-run` ｜ 给 AI 驱动 `node src/cli.mjs setup --json`
**不想要提醒**：`node src/cli.mjs setup --delivery none`（只做登录+验证）。

## 2. 登录（唯一必需的一步）

`setup` 会弹有头浏览器，你扫码或输账号，登录完它自己继续。**它碰不到你的密码**，只存本地 cookie。

不想起浏览器：自己导出 cookie 文件后 `cxa auth import <文件>`。验证：`cxa auth status`。

## 3. 最主要的功能：后台播放过任务点（真实播放，不是刷课）

```bash
cxa courses                              # 先拿 cid / clz
cxa play --cid <id> --clz <id>           # 默认后台 headless（屏幕看不见）；加 --headed 才显示窗口
cxa play --cid <id> --clz <id> --rate 2  # 二倍速；跑完会报「被打回几次、纠回几次」
```

倍速掉回 1x 是平台重置 `playbackRate`：`play` 会守护并在结尾报「被打回 N 次」，没报=没读到统计、别当 2x 播完了；不稳就用 `--rate 1.5`。

它只替你播，**不伪造任务点或学习时长**。播了进度没涨 → 先跑 `cxa check` 看缺哪条。

## 4. 其余常用（提醒之外）

```bash
cxa schedule --today     # 今天上什么课、哪间教室、哪个老师
cxa notices --work       # 老师发了什么、有哪些作业要交
cxa exams                # 考试安排与倒计时
cxa exam --course <课名> # 备考档案（课件按章归组 + 证据分级）
```

## 5. 提醒（可选，不要就跳过）

```bash
cxa remind --delivery                       # 两条路取舍
cxa schedule --ics <目录> --alarm 20        # B：导进手机日历，离线也响
node scripts/install-remind.mjs             # A：先预演计划任务
node scripts/install-remind.mjs --yes       # 真装（工作日 07:00–19:30 每 30 分钟）
```

## 6. 卡住了 / 之后要查什么

| 现象 / 想要 | 先看 |
|---|---|
| 任何异常、没数据 | `cxa auth status`（90% 是登录态过期） |
| 现在能不能用 | `cxa check` |
| 怀疑项目坏了 | `node scripts/selftest.mjs` |
| 全部命令怎么用 | `dsh/skills/cxstudy/SKILL.md` |
| 能力边界 | `AGENT-CONTRACT.md` |
| 提醒两条路取舍 | `docs/REMIND-DELIVERY.md` |
| 无人值守给别人装 | `docs/AUTO-INSTALL.md` |
| 推送通道怎么接 | `docs/PUSH-GUIDE.md` |
| 想升级 / 卸载 | 升级：`git pull`（或 `npm i -g github:liuhaolong16/chaoxing-assistant`）后 `cxa --version`，配置在 repo 外不受影响；卸载：`node scripts/uninstall.mjs` 预演（不删），`--yes` 才真删，细节见 [`docs/UNINSTALL.md`](docs/UNINSTALL.md) |

**六条硬边界**：不伪造任务点、不做考试中答题、不绕过验证码、不做多账号、不分发盗版、不编造复习重点。**授权**：个人自用免费；对外分发、机构部署、商业使用需作者书面授权，见 [`COMMERCIAL.md`](COMMERCIAL.md)；0.23.3 及之前的 MIT 副本继续有效。
