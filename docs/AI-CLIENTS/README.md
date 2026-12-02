# 接入你的 AI（客户端清单）

> 由 `scripts/gen-client-docs.mjs` 生成，**不要手改**。

三种接法，按你的客户端选：

| 接法 | 适合 | 怎么做 |
|---|---|---|
| **MCP**（首选） | Claude Desktop / Cursor / VS Code | 贴配置 → 重启 → 直接对话 |
| **通用 stdio** | WorkBuddy / 千问 / 任意支持 MCP 的客户端 | 填 command + args |
| **远程操控本机** | 豆包 | 让它在你电脑上跑 `cxa ... --json` |

## 客户端一览

| 客户端 | id | 形状 | 文档 |
|---|---|---|---|
| Claude Desktop | `claude-desktop` | `mcpServers` | [claude-desktop.md](claude-desktop.md) |
| Cursor | `cursor` | `mcpServers` | [cursor.md](cursor.md) |
| VS Code (Copilot) | `vscode` | `mcpServers` | [vscode.md](vscode.md) |
| WorkBuddy | `workbuddy` | `stdio` | [workbuddy.md](workbuddy.md) |
| 千问 Qwen Chat | `qwen` | `stdio` | [qwen.md](qwen.md) |
| 豆包（远程操控本机） | `doubao` | `stdio` | [doubao.md](doubao.md) |
| 任意支持 stdio 的客户端 | `generic` | `stdio` | [generic.md](generic.md) |

一条命令拿到上面任何一个的配置：

```bash
cxa mcp-config --client claude-desktop     # 打印 JSON
cxa mcp-config --all                       # 看全部客户端状态
```
