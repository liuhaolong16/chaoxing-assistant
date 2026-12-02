// MCP 协议探针：验证「失败是否按协议显形」。
// 目标：cx_chapters 缺参必须回 isError:true（而不是把错误藏在 content 里当成功）。
// 另外验证正常调用不带 isError，避免把所有成功都标成失败。
import { spawn } from 'node:child_process';

const server = spawn(process.execPath, ['mcp/server.mjs'], { cwd: process.cwd(), stdio: ['pipe', 'pipe', 'pipe'] });
let buf = '';
const pending = new Map();
server.stdout.on('data', (c) => {
  buf += c.toString('utf8');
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
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    }
  }
});
server.stderr.on('data', () => {});

let seq = 1;
function rpc(method, params) {
  const id = seq++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`超时: ${method}`)), 20000);
    pending.set(id, (m) => {
      clearTimeout(timer);
      resolve(m);
    });
    server.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });
}

const results = [];
function check(name, cond, detail) {
  results.push({ name, ok: !!cond, detail });
  console.log(`${cond ? '✓' : '✗'} ${name}${cond ? '' : `  ← ${detail}`}`);
}

try {
  await rpc('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'probe', version: '0' } });

  // 1) 缺参 → 失败必须带 isError
  const bad = await rpc('tools/call', { name: 'cx_chapters', arguments: {} });
  check('缺参时 isError=true', bad.result?.isError === true, `实际 isError=${JSON.stringify(bad.result?.isError)}`);
  const badText = bad.result?.content?.[0]?.text || '';
  check('缺参时正文仍带原因（人能读）', /error|personId|课程/.test(badText), badText.slice(0, 120));

  // 2) 正常调用（只读、便宜）→ 不应带 isError
  //
  // 判据不能只写 `isError === undefined`（第十五位评审 2026-12-02 点名）：
  // 调用整个失败、返回空对象、甚至 RPC 层报错时，`result` 都是 undefined，
  // 于是 `result?.isError` 也是 undefined —— 三种完全不同的结局被同一个「通过」盖住。
  // 正确写法：**先要求这次调用真的成功**（有 result、content 非空），再看 isError 缺省。
  const ok = await rpc('tools/call', { name: 'cx_status', arguments: {} });
  const okText = ok.result?.content?.[0]?.text || '';
  check(
    '正常调用不带 isError',
    !!ok.result && okText.length > 0 && ok.result.isError === undefined,
    `result 存在=${!!ok.result} 正文长度=${okText.length} isError=${JSON.stringify(ok.result?.isError)}`,
  );

  // 3) 未知工具 → JSON-RPC error（不是假装成功）
  const unknown = await rpc('tools/call', { name: 'cx_not_a_tool', arguments: {} });
  check('未知工具回 JSON-RPC error', !!unknown.error, JSON.stringify(unknown).slice(0, 120));
} finally {
  server.stdin.end();
  server.kill();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} 通过`);
process.exit(failed.length ? 1 : 0);
