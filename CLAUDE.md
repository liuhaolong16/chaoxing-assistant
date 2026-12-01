# 超星学习通小助手 · Claude Code 入口

> **铁律**：浏览器动作必须在**用户本机**、用**本机真实 Chrome/Edge**。不要用宿主自带浏览器，也不要在虚拟桌面/沙箱/云桌面里跑（空闲即回收、且没有用户的 Chrome 与登录态）。先 `cxa doctor` 看「本机浏览器」是否绿。

**新人/新 AI 先读 `QUICKSTART.md`**（70 行内：装 → 登录 → 验证 → 后台播放 →（可选）提醒）。
要执行就一条命令：`cxa setup`（加 `--dry-run` 只看计划，加 `--json` 拿机器可读回执）。

读 `AGENT-CONTRACT.md`。那是契约：能力边界、决策树、五个必踩的坑、演进规则。

- 操作手册（42 条命令怎么用）→ `dsh/skills/cxstudy/SKILL.md`
- 机器可读的能力清单 → `manifest.json`
- 索引式说明（想做什么 → 读哪份）→ `llms.txt`
- 人读 → `README.md`

**先跑 `cxa auth status`。** 90% 的"没数据"是登录态失效。
