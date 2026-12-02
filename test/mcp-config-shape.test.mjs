import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CLIENTS, buildMcpConfig } from '../src/mcp-config.mjs';

// buildMcpConfig 会**校验 server 脚本真实存在**（这是对的），所以测试要喂仓库里那份
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OPTS = { nodePath: process.execPath, serverPath: path.join(ROOT, 'mcp', 'server.mjs') };

/**
 * 各客户端的配置形状 —— **期望值来自各客户端自己的文档，不是从本仓库代码推出来的**。
 *
 * 为什么要写死这张表：只看「代码生成的文档 == 代码生成的配置」是自证循环，
 * 两边可以错成一样。2026-12-02 外部评审就是这么抓到 VS Code 那条的：
 * 生成器与文档都写 `mcpServers`，而 VS Code 读的是 `servers` + `type:"stdio"`。
 *
 * 依据：
 * - VS Code：`.vscode/mcp.json` 顶层 `servers`，每项必带 `type: "stdio"`
 *   https://code.visualstudio.com/docs/agent-customization/mcp-servers
 * - Claude Desktop / Cursor：顶层 `mcpServers`，每项 `command` + `args`
 * - WorkBuddy / 千问 / 豆包 / generic：只给通用 stdio 描述符（字段名以客户端为准，不编造）
 */
const EXPECTED_SHAPE = {
  'claude-desktop': 'mcpServers',
  cursor: 'mcpServers',
  vscode: 'servers',
  workbuddy: 'stdio',
  qwen: 'stdio',
  doubao: 'stdio',
  generic: 'stdio',
};

test('每个客户端的形状与它自己文档规定的一致（外部期望，不是自证）', () => {
  for (const c of CLIENTS) {
    assert.ok(EXPECTED_SHAPE[c.id], `新增了客户端 ${c.id}，请先在 EXPECTED_SHAPE 里写下它的官方形状并附文档链接`);
    assert.equal(
      c.shape,
      EXPECTED_SHAPE[c.id],
      `${c.id} 的配置形状写成 ${c.shape}，但该客户端要的是 ${EXPECTED_SHAPE[c.id]}`,
    );
  }
});

test('VS Code 的配置块是 servers + type:stdio（少 type 就接不上）', () => {
  const { config } = buildMcpConfig('vscode', OPTS);
  assert.ok(config.servers, '顶层必须是 servers');
  assert.equal(config.mcpServers, undefined, '不该出现 mcpServers（那是 Claude/Cursor 的形状）');
  const entry = Object.values(config.servers)[0];
  assert.equal(entry.type, 'stdio');
  assert.equal(typeof entry.command, 'string');
  assert.ok(Array.isArray(entry.args) && entry.args.length > 0);
});

test('Claude Desktop / Cursor 的配置块是 mcpServers + command/args', () => {
  for (const id of ['claude-desktop', 'cursor']) {
    const { config } = buildMcpConfig(id, OPTS);
    assert.ok(config.mcpServers, `${id} 顶层必须是 mcpServers`);
    assert.equal(config.servers, undefined, `${id} 不该出现 servers`);
    const entry = Object.values(config.mcpServers)[0];
    assert.equal(typeof entry.command, 'string');
    assert.ok(Array.isArray(entry.args) && entry.args.length > 0);
    assert.equal(entry.type, undefined, `${id} 的条目不需要 type（写了也不算错，但别把它当成 VS Code 那种形状）`);
  }
});
