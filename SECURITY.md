# 安全策略（SECURITY）

## 支持范围

只维护**最新发布版本**（当前 0.23.x）。更早的版本不再单独修 —— 升级路径见 `QUICKSTART.md`。

## 怎么报告

**不要开公开 issue**，用下面任一条：

1. GitHub → 本仓库 → **Security** → **Report a vulnerability**（Private advisory，推荐）
2. 如果只想先说一声，可以开一个**不含细节**的 issue，写「安全问题，想私下报」，我回你一个渠道

报告里请带上：影响版本、复现步骤、你观察到的结果、你期望的结果。
**不要**贴 cookie / token / 学号 / 真实姓名 —— 我不需要凭据就能定位大部分问题，需要时我会另说你该提供什么。

## 我会做什么

- **3 个工作日内**确认收到
- 能复现的：给出修复版本号；不能复现的：说明我试了什么、需要你补什么
- 修好后在 CHANGELOG 里记一条（不含利用细节），经你同意再公开

## 这些不算漏洞（本项目已明确不做）

| 你会看到 | 为什么不算 |
|---|---|
| 不能自动答题 / 考试中代答 | 硬边界，见 `AGENT-CONTRACT.md`；不是缺陷 |
| 不能绕过验证码 | 同上 |
| 不能伪造学习时长 / 任务点 | 同上，「真播放 + 平台真记账」是设计目标 |
| 不能在云桌面 / 沙箱里跑 | 设计如此：没有用户登录态，且空闲即回收 |
| 多账号 / 分发盗版 | 不支持，也不打算支持 |

这些是**能力边界**，按 `DISCLAIMER.md` 处理；报成漏洞也不会被当成漏洞修。

## 敏感数据都在哪（自查用）

| 东西 | 位置 | 说明 |
|---|---|---|
| 登录 cookie | `$CXA_HOME/cookies.json`（默认 `~/.cxstudy-toolkit/`） | **等于你的账号**，别提交、别外发 |
| 推送地址 / key | `$CXA_HOME/notify.json` | 可能带 token |
| 客户端配置 | `%LOCALAPPDATA%\cxstudy-assistant\launcher.json` | 同上；旧版本在 `\cxstudy\` |
| 用户 AI 资产 | `$CXA_HOME/assets/` | 学分表等，属用户数据 |
| 播放证据 | `.cxstudy-evidence/play-*.json` | 只含 currentTime 采样，不含凭据 |

`CXA_HOME` 在仓库外，所以这些**不会**被误提交。仓库侧有 `scripts/scan-secrets.mjs` 在 CI 里守。
