# Claude Desktop

> 由 `scripts/gen-client-docs.mjs` 从 `src/mcp-config.mjs` 生成，**不要手改**。
> 改了配置形状就重新生成：`node scripts/gen-client-docs.mjs`

- 客户端 id：`claude-desktop`
- 配置形状：`mcpServers`
- 配置文件：claude_desktop_config.json
- 位置：Windows: %APPDATA%\Claude\claude_desktop_config.json · macOS: ~/Library/Application Support/Claude/

## 配置片段

```json
{
  "mcpServers": {
    "cxstudy": {
      "command": "node",
      "args": [
        "<安装目录>/mcp/server.mjs"
      ]
    }
  }
}
```

> 写进 claude_desktop_config.json（Windows: %APPDATA%\Claude\claude_desktop_config.json · macOS: ~/Library/Application Support/Claude/）；改完重启客户端。

## 怎么验证

- 把上面的 JSON 按你的客户端要求保存（位置见「配置文件」一节）
- **完全退出**客户端再重开 —— 大多数客户端只在启动时读配置，改完不重启等于没改
- 问它一句「用 cx_status 看一下我的登录态」；能调出工具名就说明接上了
- 调不动时先跑 `node <安装目录>/mcp/server.mjs` —— 它立刻退出并打印用法，说明进程能起来

## 接上了但用不对？

| 现象 | 多半是 |
|---|---|
| 客户端里看不到工具 | 配置没被读到（路径不对/没重启），或客户端版本不支持 MCP |
| 工具在但一调就失败 | 多半是登录态没了：先跑 `cxa auth status`，再跑 `cxa setup` |
| 提示找不到 node | 客户端可能用了精简 PATH：把 `command` 改成 node 的绝对路径 |
| Windows 下路径带空格 | JSON 里用正斜杠或双反斜杠；不要用 `shell: true` 拼命令 |

## 这个客户端不支持 MCP？

跑 `cxa ai-card`（或点启动器里的「复制给 AI 的一段话」），把打印出的整段中文
粘进它的聊天框。那段话里有本机路径、版本、能问什么，以及「它连不上时会明说」的约定。

## 这个客户端适合干什么

支持完整 MCP，是首选接入方式：29 个工具都能直接调，
不用记命令、不用看 `--help`。
