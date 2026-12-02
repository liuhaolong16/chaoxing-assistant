# 参与贡献（CONTRIBUTING）

先读 `AGENTS.md`（给改代码的 Agent/人）与 `AGENT-CONTRACT.md`（能力边界）。
这份只写**提交前的四条硬规矩**，以及本地怎么把门跑绿。

## 一、改之前：先证明这条判据能红

这个仓库里所有「门」都必须能翻红。加判据的标准动作是四步：

1. **先写大白话**：这条门要拦什么？误报什么？
2. **先让它红**：造一份必然违规的输入，跑一次，记下失败输出
3. **再写到绿**：改实现（**不是改夹具**）
4. **常数负控**：把判定实现临时换成「永远返回 true」，此前翻红的夹具必须全部变绿 ——
   不变绿说明夹具压根没打到判据

> 实测教训：体积门第一次负控用了 2MB 零字节文件，压缩后只有 3KB，门根本不红。
> 换成**不可压缩的随机字节**才红。负控不真，门就是装饰。

## 二、中文文本只用编辑器改

`Get-Content -Raw` + `Set-Content -Encoding UTF8` 会把 UTF-8 按 ANSI 解码再编码，
**整文件 CJK 乱码**。改 `.md/.mjs/.py` 一律用编辑器（本会话是 `edit`/`write` 工具）。
只有纯 ASCII 的机械替换才允许用 shell。

`.ps1` 含中文时**必须带 UTF-8 BOM**（`scripts/fix-cs-bom.mjs` 会补），否则 PowerShell 5.1
按 ANSI 读，报「意外的标记 }」且行号偏移几百行。

## 三、不许改测试来让测试过

如果判据和实现冲突，先在 PR/提交信息里说清：**是标准变了，还是实现变了**。
- 标准变了（业务规则改了）→ 改判据 + 说明为什么，并在 CHANGELOG 记
- 实现错了 → 改实现

把断言改松、把 fixture 改成「能过」，属于把门拆了。

## 四、本地怎么跑

```bash
npm run verify:all      # CI 的全部判据（8 步，约 20-40 秒）—— 推送前必须绿
npm run selftest        # 只跑 28 项自检（含 821 条单测）
npm run check:layering  # 只看分层（4 条依赖规则）
```

`verify:all` 与 `.github/workflows/ci.yml` **是同一份判据**：CI 只调这一条命令。
加门改 `scripts/verify-all.mjs`，别去 CI 里另写一份（历史上就是这么分裂出「本机绿、CI 红」的）。

## 提交信息写法

- 第一行：`type(scope): 一句话说清改了什么`，type 用 `feat/fix/docs/test/chore`
- 正文回答**为什么**，尤其是踩过的坑：写「现象 → 真相 → 怎么绕」，
  下一个人不知道你为什么用 UTC 不用 TZID。

## 加新能力的检查清单

- [ ] `src/` 里实现（纯函数优先，能单测）
- [ ] 接 CLI（`src/cli.mjs` 的 `case` + `USAGE` 一行）
- [ ] 接 MCP（`mcp/server.mjs` 的工具表，含 `inputSchema`）
- [ ] 若动了「接别人的 AI」的配置形状：`node scripts/gen-client-docs.mjs` 重新生成
      `docs/AI-CLIENTS/`（8 份，由 `src/mcp-config.mjs` 生成，**不要手改**）
- [ ] `manifest.json` 加一条能力（`cli` / `mcp` / `kind` / `inputs` / `returns`）
- [ ] `dsh/skills/cxstudy/SKILL.md` 写一句（**它有 9000 字符上限**，先想清楚删什么）
- [ ] 启动器「功能中心」加一个入口（否则 `gui-coverage` 会红）
- [ ] 夹具来自真实响应（**不要手写理想 HTML**），并脱敏后自证脱干净
- [ ] `npm run verify:all` 全绿
