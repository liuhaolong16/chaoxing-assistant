/**
 * 「把这个助手接进你的 AI」的配置生成器。
 *
 * 为什么单独成模块：接入方式各客户端不同，但**我们只该产出两种形状**：
 *   - `mcpServers` 形状（Claude Desktop / Cursor / VS Code 一类配置 JSON）
 *   - `stdio` 描述符（只说明「命令 + 参数」，剩下的字段名由客户端自己定）
 *
 * 不编造第三方私有 schema：WorkBuddy / 千问的具体字段名以客户端为准，
 * 所以这里只给通用 stdio 描述符，并在 note 里写清「粘到该客户端的 MCP 设置里」。
 * 编一个看起来很像的字段名，用户贴进去不生效，比不给还糟。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** 支持的客户端。`shape` 决定产出结构，`file` 是那个配置通常叫什么（帮用户找位置）。 */
export const CLIENTS = [
  {
    id: 'claude-desktop',
    label: 'Claude Desktop',
    shape: 'mcpServers',
    file: 'claude_desktop_config.json',
    where: 'Windows: %APPDATA%\\Claude\\claude_desktop_config.json · macOS: ~/Library/Application Support/Claude/',
  },
  { id: 'cursor', label: 'Cursor', shape: 'mcpServers', file: '.cursor/mcp.json', where: '项目根 .cursor/mcp.json（全局在 Cursor 设置 → MCP）' },
  // VS Code 的 `.vscode/mcp.json` 用 **servers**（每项必带 `type:"stdio"`），不是 `mcpServers`。
  // 顶层 `mcpServers` 属于 Copilot portable 格式（`.mcp.json` / `~/.copilot/mcp-config.json`）。
  // 2026-12-02 外部评审核对 VS Code 官方文档后指出这一点：按旧的 `mcpServers` 贴上去接不上。
  { id: 'vscode', label: 'VS Code (Copilot)', shape: 'servers', file: '.vscode/mcp.json', where: '项目根 .vscode/mcp.json（或用户级 ~/.config/Code/User/mcp.json）' },
  { id: 'workbuddy', label: 'WorkBuddy', shape: 'stdio', file: '客户端设置 → MCP', where: '免费/付费都支持挂本地 MCP server，字段名以客户端为准' },
  { id: 'qwen', label: '千问 Qwen Chat', shape: 'stdio', file: '客户端设置 → MCP', where: '桌面客户端支持一键唤起 MCP，字段名以客户端为准' },
  { id: 'doubao', label: '豆包（远程操控本机）', shape: 'stdio', file: '无需配置 MCP', where: '用「工作任务 → 云电脑 → 添加本地电脑」，让它在电脑上直接跑 cxa 命令' },
  { id: 'generic', label: '任意支持 stdio 的客户端', shape: 'stdio', file: '—', where: '把 command/args 填进它的 MCP server 配置' },
];

export function clientById(id) {
  const c = CLIENTS.find((x) => x.id === id);
  if (!c) {
    throw new Error(`不认识的客户端 "${id}"。可用：${CLIENTS.map((x) => x.id).join(' / ')}`);
  }
  return c;
}

/**
 * 生成配置。
 * @param {string} id 客户端 id
 * @param {{serverPath?: string, nodePath?: string, name?: string}} opts
 * @returns {{client: object, shape: string, config: object, note: string}}
 */
/**
 * 包根（= 本文件所在目录的上一级）。
 *
 * 为什么不用 `process.cwd()`：第四次外部评审实测，`cxa mcp-config` 只在「cwd 恰好是安装目录」
 * 时能用；npm 全局装完的用户不会站在安装目录里，于是**最推荐的安装方式 + 最需要的接 AI 命令**
 * 组合起来直接失败（`✗ 找不到 mcp/server.mjs（D:\DeepSeek\_tmp\mcp\server.mjs）`）。
 * 同目录的 `cxa ai-card` 一直是对的（它从 `import.meta.url` 取根），这里与它对齐。
 */
const PKG_ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

export function buildMcpConfig(id, opts = {}) {
  const client = clientById(id);
  const serverPath = path.resolve(opts.serverPath || path.join(PKG_ROOT, 'mcp', 'server.mjs'));
  const nodePath = opts.nodePath || process.execPath;
  const name = opts.name || 'cxstudy';

  // 路径必须真实存在：贴一份指向不存在文件的配置，用户会以为是客户端坏了
  if (!fs.existsSync(serverPath)) {
    throw new Error(
      `找不到 mcp/server.mjs（${serverPath}）。` +
        `用 --server 指定绝对路径（例如 <安装目录>/mcp/server.mjs）。`,
    );
  }

  const base = { command: nodePath, args: [serverPath] };

  if (client.shape === 'mcpServers') {
    return {
      client,
      shape: client.shape,
      config: { mcpServers: { [name]: base } },
      note: `写进 ${client.file}（${client.where}）；改完重启客户端。`,
    };
  }

  if (client.shape === 'servers') {
    // VS Code 形状：顶层 servers + 每项必须声明 type
    return {
      client,
      shape: client.shape,
      config: { servers: { [name]: { type: 'stdio', ...base } } },
      note: `写进 ${client.file}（${client.where}）；改完在 Copilot 的 MCP 列表里重启这个 server。`,
    };
  }

  // 通用 stdio：额外带一段**人能直接粘进聊天框**的话（= `cxa ai-card` 的同一份内容）。
  // 用户提的要求原话：「cxa mcp-config --client generic 输出同一份」——
  // 同源的理由：会配 MCP 的人要 JSON，不会配的人要一段话；两份文案分头维护必然漂移。
  const card = opts.cardText || null;
  return {
    client,
    shape: client.shape,
    config: { ...base, transport: 'stdio', name, ...(card ? { agentCard: card } : {}) },
    note:
      `${client.where}。这是**通用 stdio 描述符**：字段名以该客户端为准，command/args 照填即可。` +
      (card ? `\n若对方只支持聊天、不支持 MCP：把 \`agentCard\` 那段话整段粘进对话框即可。` : ''),
    ...(card ? { cardText: card } : {}),
  };
}

/** 一次生成全部客户端的配置（给启动器「复制配置」用，也给人对照）。 */
export function buildAll(opts = {}) {
  return CLIENTS.map((c) => {
    try {
      return { id: c.id, ok: true, ...buildMcpConfig(c.id, opts) };
    } catch (e) {
      return { id: c.id, ok: false, reason: e.message };
    }
  });
}
