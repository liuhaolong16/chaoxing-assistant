# WorkBuddy

> 由 `scripts/gen-client-docs.mjs` 从 `src/mcp-config.mjs` 生成，**不要手改**。
> 改了配置形状就重新生成：`node scripts/gen-client-docs.mjs`

- 客户端 id：`workbuddy`
- 配置形状：`stdio`
- 配置文件：客户端设置 → MCP
- 位置：免费/付费都支持挂本地 MCP server，字段名以客户端为准

## 配置片段

```json
{
  "command": "node",
  "args": [
    "<安装目录>/mcp/server.mjs"
  ],
  "transport": "stdio",
  "name": "cxstudy"
}
```

> 免费/付费都支持挂本地 MCP server，字段名以客户端为准。这是**通用 stdio 描述符**：字段名以该客户端为准，command/args 照填即可。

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

这类客户端的 MCP 字段名各家不同，所以这里只给**通用 stdio 描述符**
（`command` + `args`），你按界面上的字段一一对应填进去即可。

如果它支持「导入 JSON」，直接把上面的片段贴进去更快。
