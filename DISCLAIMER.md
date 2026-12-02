# 免责声明与使用边界

## 中文

本工具用于**你自己账号**的课程信息读取、进度查看与浏览器自动化，定位是「个人学习管理工具」，不是「刷课工具」。

**请先读这一条**：

> **能否让任务点变成「已完成」，取决于四个条件是否同时成立**（2026-11-28 更正）。
> 本项目早期版本曾断言「只有浏览器扩展才能让任务点变绿」——**那个结论是错的**。
> 实际是：① 从 `studentcourse` 章节列表点击进入（带对 `enc`）；
> ② `enc` 是客户端 MD5 签名（不是服务端发的）；③ 真实 Chrome profile + cookies；
> ④ 关掉后台节流。**四条齐了才记账，缺一条视频照样播但任务点不绿。**
> `cxa play` 已实现这四条；`extension/` 扩展是另一条**等价**路径。
> 原因与实测证据见 [docs/PROGRESS-FINDINGS.md](docs/PROGRESS-FINDINGS.md)。
> 任何声称本工具能「刷完课程」「一晚上搞定一学期」的说法都与事实不符——视频时长仍然一秒一秒走。

### 本项目不做的事

以下行为**不在本项目的交付面内**——`cxa` 的 46 个命令与 29 个 MCP 工具都不含这些能力，
作者也不主张、不推荐用它们：

> ⚠️ 但要说实话：**仓库与发布包里确实带着两份早期实验脚本和一个协作模板**，
> 它们含验证码 OCR 与「真人属性心跳」代码（默认关闭，需显式开关）。
> 见下方「关于历史遗留脚本与模板」——这是「保留历史证据」，不是「推荐使用」。

1. 直接调用接口伪造「已完成」状态或学习时长
2. 绕过验证码、设备指纹检测、行为风控（**历史脚本 `auto-play-cdp` / `run-course` 里对应的 OCR 与心跳代码已默认关闭**，见下方「关于历史遗留脚本与模板」）
3. 替换或篡改将要提交给平台的任何数据
4. 多账号批量操作、账号代练

### 关于历史遗留脚本与模板（2026-11-29 说明，2026-12-02 补 `workbuddy/`）

随包有 **4 个文件**带相关能力，都不在 CLI（`cxa`）的 46 个命令里，也没有被 `cxa` 或 MCP 工具 import：

- `scripts/auto-play-cdp.mjs`、`scripts/run-course.mjs`（早期实验脚本）
- `src/api/heartbeat.mjs`（向 `detect.chaoxing.com/api/monitor` 发「真人属性」心跳；
  只有历史脚本会调用，`cxa` 与 MCP 都不 import）
- `workbuddy/captcha-helper.template.mjs`（截图 → 视觉 API → 写答案的**模板**；
  不填 API key 不工作，配套说明见 `docs/CAPTCHA-AI-HELP.md`）

它们包含验证码 OCR 与「真人属性心跳」两段代码——**默认关闭**，只有显式传 `--ocr` / `--heartbeat` 才启用。
上面的「不做」清单指**本项目的主张与交付面**：`cxa` 命令与 MCP 工具都不含这两项。
历史脚本里保留这段代码是为了**不销毁历史证据**，不是推荐使用；若你不需要它们，删掉整个文件即可。

### 使用者需自行承担的

1. **遵守所在学校/机构的规定**。多数院校把「代替学习的行为」明确列为学术不端；`cxa play` 的**自动播放若被用于代替本人观看课程，同样可能构成违规**。本工具提供的是播放控制能力，不是学时豁免；使用前请确认所在机构的规定，后果由使用者承担。
2. **遵守超星学习通的服务条款**。自动化访问可能违反其用户协议。
3. **账号安全**。本工具在本机保存登录凭据（`~/.cxstudy-toolkit/`），该文件等同于你的账号，请勿提交到任何仓库或发送给他人。
4. **平台改版风险**。接口与页面结构随时可能变化，工具不保证长期可用。

### 凭据处理

- 所有登录凭据只写入本机 `~/.cxstudy-toolkit/`，权限 `600`
- 仓库内含 `scripts/scan-secrets.mjs`，提交前会扫描是否误带凭据
- 本项目不含任何真实账号、puid、学校名或 cookie

### 许可证意义上的

本项目自 0.23.4 起适用 [`LICENSE`](LICENSE) 中的《CXSTUDY TOOLKIT 授权条款 v1.0》：个人自用免费；对外分发和商业使用需作者书面授权。0.23.3 及之前以 MIT 发布的副本继续适用 MIT。作者不对使用后果提供任何担保。

---

## English

This toolkit is a **personal study-management and browser-automation tool** for **your own account**. It is **not** a course-completion bypass.

**Read this first**:

> **Whether a task point becomes "completed" depends on which browser runs it** — and on that browser having the
> course-scoped cookies Chaoxing issues (`<courseid>enc / ut / cpi / t`).
> `cxa play` (CLI, headless or headed) **can** get credited: measured 2026-11-28, platform counter 38 → 43.
> The `extension/` loaded into **your own logged-in browser** also works and shows a live overlay.
> Both still play in real time — no claim of "finish a whole course overnight" is true.
> See [docs/PROGRESS-FINDINGS.md](docs/PROGRESS-FINDINGS.md) for the measurements.
> No claim of "finish a whole course overnight" is true — the video still plays in real time.

Out of scope for the delivered surface (`cxa`'s 46 commands and the 29 MCP tools contain none of these;
the author does not endorse or recommend them):

> To be precise: the repository and release bundles **do** carry two early experimental scripts,
> one collaboration template, and the heartbeat module (all disabled by default, explicit switches required).
> See "Legacy scripts and template" below.

1. Calling internal endpoints to fabricate completion status or study time
2. Bypassing CAPTCHA, device fingerprinting, or behavioural risk control
3. Tampering with any data submitted to the platform
4. Multi-account automation or account farming

You are responsible for complying with your institution's academic-integrity policy and the platform's terms of service. Credentials are stored locally at `~/.cxstudy-toolkit/` and are the user's responsibility to protect.

Starting with 0.23.4, this project is governed by the CXSTUDY TOOLKIT License v1.0 in [`LICENSE`](LICENSE): personal use is free; redistribution and commercial use require prior written permission from the author. Copies released under the MIT License up to 0.23.3 remain under MIT. No warranty of any kind is provided.
