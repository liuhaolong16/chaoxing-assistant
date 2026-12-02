# 超星小助手 v0.23.0 — 发布说明

> 这一版不加花哨功能，主题是**「发得出去、别人装得上、AI 接得进」**：
> 把分发面与架构上的窟窿补掉，每一项都配一条**会翻红的判据**（不是"我看过了"）。

## 三条命令开始用

```bash
git clone https://github.com/liuhaolong16/chaoxing-assistant.git
cd chaoxing-assistant
node src/cli.mjs setup
```

`setup` 走七步：环境 → 登录 → 验证 → 提醒（可选）→ 装提醒（可选）→ 推送（可选）→ 收尾。
不想装提醒：`node src/cli.mjs setup --delivery none`。只想看计划：`setup --dry-run`。

**不需要 `npm install`** —— 这个项目零第三方依赖。

## 装不上 / 行为不对时，先跑这两个

```bash
cxa doctor                     # 能力自检：环境/登录/客户端版本/扩展/课程…
node scripts/selftest.mjs      # 29 项自检（含 858 条单测）
```

`doctor` 的每一行只有三种状态：`pass` / `skip` / `fail`。
**`skip` 是"判不了"，不是"没问题"** —— 例如客户端没开时拿不到它的版本，就是 `skip`。

## 本版你最可能感觉到的变化

| 变化 | 你要做什么 |
|---|---|
| 桌面客户端数据目录改名 `cxstudy` → `cxstudy-assistant` | 装新版会自动迁移；旧目录里属于官方「学习通」客户端的文件不要删 |
| 客户端 / 命令行 / 浏览器扩展是**三个独立产物** | 升了命令行不等于客户端和扩展也升级了：`cxa doctor` 会告诉你哪个旧了 |
| 离线包改由自写 ZIP 生成 | 以前的反斜杠条目在 macOS/Linux 上解压不出来，现在不会了 |

## 把助手接进你自己的 AI

```bash
cxa mcp-config --client claude-desktop   # 也可 cursor / vscode / workbuddy / qwen / doubao / generic
```

豆包这类**只支持自定义指令的客户端**，官方建议是让它直接在你电脑上跑命令：

```bash
cxa today --json
```

—— 我们不给豆包编 MCP 字段名（那是猜的），只给确定性命令，让它自己决定怎么用。

## 你可以自己验这个包

离线包（zip）里包含完整的 `test/` 与 `scripts/`，所以它**能自证**：

```bash
node scripts/selftest.mjs    # 29 项，绿了再信
```

这条自检**也是发版门的一部分**：每次构建离线包都会解压一次、在无网络环境下真跑它，
绿了才允许发布。

## 已知限制（不藏着）

- **不做**：考试中答题、伪造任务点、绕过验证码、多账号、分发盗版。
- **扩展版本读不出时**（开发者模式加载）会显示「版本未知」，不会猜一个号。
- **macOS/Linux** 的浏览器自动化支持有限，主要在 Windows 上验证；`install.sh` 提供安装入口。

## 数字（发版时实测）

| 项 | 值 |
|---|---|
| 命令 / MCP 工具 | 45 / 29 |
| 单测 / 自检 | 858 条 / 29 项 |
| 发版门 | 16 步（`npm run verify:all`） |
| npm 包 | 200 文件 / tarball ≈612KB |
| 离线包 | 365 条目 / ≈1.6MB |
