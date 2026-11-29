/**
 * MCP 探针：真起一次 server，真发 initialize / tools/list / tools/call。
 *
 * 为什么需要它：`scripts/selftest.mjs` 只握了一次手（tools/list == 11），
 * 证明的是「工具注册了」，不是「工具能跑」。2026-11-29 之前 11 个工具里
 * 只有 2 个被真调用过——其余 9 个的正确性完全没被验证。
 *
 * 用法：
 *   node scripts/mcp-probe.mjs list
 *       → 打印 11 个工具的入参结构
 *   node scripts/mcp-probe.mjs call cx_status '{}'
 *   node scripts/mcp-probe.mjs call cx_materials @args.json
 *       ← **推荐走文件**：PowerShell 会把内联 JSON 的引号吃掉，
 *          `'{"courseId":1}'` 传到 node 会变成 `{courseId:1}`，JSON.parse 直接炸。
 *          用 `@路径` 从文件读，不会踩这个坑。
 *
 * 注意：cx_play / cx_quiz 的 submit 会改平台状态。测它们只用 dryRun / dump / 非法 action，
 * 不要为了"验一遍"去真提交。
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SERVER = path.join(ROOT, 'mcp', 'server.mjs');

const mode = process.argv[2] || 'list';

const child = spawn(process.execPath, [SERVER], { stdio: ['pipe', 'pipe', 'inherit'] });

let buf = '';
const waiters = new Map();
child.stdout.on('data', (d) => {
  buf += d.toString('utf8');
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i).trim();
    buf = buf.slice(i + 1);
    if (!line) continue;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      continue;
    }
    const w = waiters.get(msg.id);
    if (w) {
      waiters.delete(msg.id);
      w(msg);
    }
  }
});

let seq = 0;
function rpc(method, params, timeoutMs = 60000) {
  const id = ++seq;
  const payload = { jsonrpc: '2.0', id, method };
  if (params !== undefined) payload.params = params;
  child.stdin.write(`${JSON.stringify(payload)}\n`);
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => {
      waiters.delete(id);
      reject(new Error(`timeout ${timeoutMs}ms`));
    }, timeoutMs);
    waiters.set(id, (m) => {
      clearTimeout(t);
      resolve(m);
    });
  });
}
const notify = (method, params) =>
  child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`);

const init = await rpc('initialize', {
  protocolVersion: '2024-11-05',
  capabilities: {},
  clientInfo: { name: 'mcp-probe', version: '1' },
});
console.log(
  `initialize: ${init.result ? 'ok' : JSON.stringify(init.error)}  server=${init.result?.serverInfo?.name}@${init.result?.serverInfo?.version}`,
);
notify('notifications/initialized', {});

const list = await rpc('tools/list', {});
const tools = list.result?.tools || [];
console.log(`tools/list: ${tools.length} 个`);

if (mode === 'list') {
  for (const t of tools) {
    const req = t.inputSchema?.required || [];
    const props = Object.keys(t.inputSchema?.properties || {});
    console.log(`- ${t.name}  必填=[${req.join(',')}]  可选=[${props.join(',')}]`);
  }
  child.kill();
  process.exit(0);
}

const name = process.argv[3];
const spec = process.argv.slice(4).find((a) => !a.startsWith('--')) || '{}';
const args = spec.startsWith('@') ? JSON.parse(fs.readFileSync(spec.slice(1), 'utf8')) : JSON.parse(spec);

const started = Date.now();
const res = await rpc('tools/call', { name, arguments: args }, 180000);
const ms = Date.now() - started;
if (res.error) {
  console.log(`✗ ${name}  rpc_error=${JSON.stringify(res.error)}  ${ms}ms`);
} else {
  const isErr = res.result?.isError === true;
  const text = (res.result?.content || []).map((c) => c.text || '').join('\n');
  console.log(`${isErr ? '✗' : '✓'} ${name}  ${ms}ms  bytes=${text.length}  isError=${!!isErr}`);
  // 默认截到 800 字符（人读够用）；契约探针要解析完整 JSON，传 --full
  const limit = process.argv.includes('--full') ? 200000 : 800;
  console.log(text.slice(0, limit));
}
child.kill();
process.exit(0);
