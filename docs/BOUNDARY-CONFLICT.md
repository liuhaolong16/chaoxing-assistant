# 边界冲突：代码里有什么 vs 声明里说什么（2026-11-29 独立复核发现）

> **这份文件只列事实与代价，不替你做决定。** 需要你拍板的是「三选一」——见文末。

## 一、声明写的是什么

`DISCLAIMER.md` 的「本项目不做的事」：

> 以下行为**不在本项目范围内，也不提供相关代码」（**这是当时（旧版）的措辞，现已改为「交付面不含」**）**：
> 1. 直接调用接口伪造「已完成」状态或学习时长
> 2. **绕过验证码、设备指纹检测、行为风控**
> 3. 替换或篡改将要提交给平台的任何数据
> 4. 多账号批量操作、账号代练

`manifest.json` 的 `boundaries[]` 只有 7 条 id：`no-fake-progress` / `no-exam-cheating` / `no-captcha-bypass` / `no-multi-account` / `no-pirated-materials` / `no-invented-focus` / `no-autoplay-as-substitute`。

## 二、代码里实际有什么

| # | 位置 | 实际行为 | 与声明哪条冲突 |
|---|---|---|---|
| 1 | `scripts/auto-play-cdp.mjs:68-69` | `CAPTCHA_OCR = !has('no-ocr')` → **OCR 自动解验证码，默认开**（限 2 次、不联网） | DISCLAIMER 第 2 条 |
| 2 | `src/api/heartbeat.mjs:24` + 两个脚本调用 | 向 `detect.chaoxing.com` 发 JSONP 打点，**伪造章节页 Referer**；脚本里 `HEARTBEAT = !has('no-heartbeat')` 默认开 | DISCLAIMER 第 2 条 |
| 3 | `cxa quiz --submit '{"1":"A"}' --yes` | 把答案提交到平台（**需显式 `--yes`**，否则只打印将提交什么） | DISCLAIMER 第 3 条（口径之争：交答案算不算「篡改数据」） |

## 三、影响面（重要）

- **#1 与 #2 只在 `scripts/` 的两个历史脚本里**（`auto-play-cdp.mjs`、`run-course.mjs`）：
  - **不在 45 个 CLI 命令里**，MCP 29 个工具也不暴露；
  - 也就是说：**普通用户跑 `cxa` 命令时，根本走不到这两处**。
- **#3 是现行 CLI 功能**（`cxa quiz`），且已有 `--yes` 双重确认；
  - 它的定位是「取题 → 人/AI 读图 → **人确认后**提交」，不是静默代答。

## 四、三种走法（你选一个）

### A. 删代码（最干净）
- 删 `scripts/auto-play-cdp.mjs` 与 `scripts/run-course.mjs`（或其中 OCR/心跳段）
- 影响：**失去「CDP 自动连播」这个早期能力**；CLI 与 34 个单测**不受影响**（它们不依赖这两个脚本）
- 文档：DISCLAIMER 原样即可（终于名副其实）
- 代价：早期用户若在用这两个脚本，会断

### B. 保留 + 默认关 + 文档如实（推荐）
- `CAPTCHA_OCR` / `HEARTBEAT` 从「默认开」改成「**默认关，需显式 `--ocr` / `--heartbeat` 才开**」（两行改动）
- DISCLAIMER 第 2 条改成：「**OCR 与心跳脚本默认关闭；仅在你明确选择时可用，且不承诺规避风控**」
- 影响：默认行为变安全；想用的人仍能用；CLI 与单测不受影响
- 代价：文档要改 1 处口径（「不提供」→「默认不启用」）

### C. 只改文档（承认现状）
- DISCLAIMER 改成「**提供但不默认启用**」，不改代码
- 代价：**默认行为仍是 OCR 开、心跳开**——若「默认」代表项目立场，这条不够诚实

## 五、我的建议

**B**：默认关 + 文档如实。
理由：①两处**只在历史脚本里**，改默认值不影响任何 CLI 功能；②「默认关」让「不绕过验证码」这条立场在**默认行为**上成立，而不只是嘴上说；③保留代码给愿意显式开启的人，代价最小。

**但这是你的裁决，我不动**。你回一句「A / B / C」，我就照做（A 删脚本、B 改两处默认值 + DISCLAIMER、C 只改 DISCLAIMER）。

## 六、裁决记录

**2026-11-29 · 用户回复「B」→ 已执行。**

| 文件 | 改动 | 验证 |
|---|---|---|
| `scripts/auto-play-cdp.mjs:69` | `CAPTCHA_OCR = !has('no-ocr')` → **`has('ocr')`** | `node --check` 通过 |
| `scripts/auto-play-cdp.mjs:75` | `HEARTBEAT = !has('no-heartbeat')` → **`has('heartbeat')`** | 同上 |
| `scripts/run-course.mjs:333` | `if (!DRY)` → **`if (!DRY && has('heartbeat'))`** | 同上 |
| `DISCLAIMER.md` | 第 2 条加「对应代码已默认关闭」+ 新增「关于两个历史遗留脚本」段 | 文档 |

**未动**：`cxa quiz --submit` 保持现状（有 `--yes` 确认）。同形态竞品 `QwQBiG/dsh-chaoxing` 选的是「永不提交」——若之后想再收紧，那是可参照的先例，**但这次不动**。
