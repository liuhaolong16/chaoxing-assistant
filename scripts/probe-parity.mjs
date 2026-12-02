// 「同一能力、两个入口」对账探针。
//
// 为什么单独立一道门：2026-12-02 第三次外部评审实测到两个入口给出不同答案——
//   `cxa exams --json` → 2 场（2025 年已结束，因为 `--json` 被当成了 `--all`）
//   `cx_exams {}`（MCP）→ 0 场（正确）
// 文档把两者写成同一能力的两个入口，用户/接进来的 AI 却会拿到相反结论。
// 这类缺陷**任何单侧门都发现不了**，只能对账。
//
// 判据：对每一对（CLI 命令, MCP 工具），取一个**条数**或**门数**，两边必须相等。
// 取不到（未登录/超时）→ 这一对判「未验证」，并且**退出码非 0**（判不了不算通过）。
import { spawn, spawnSync } from 'node:child_process';

const pairs = [
  {
    name: '考试条数',
    cli: ['src/cli.mjs', 'exams', '--json'],
    cliPick: (j) => (Array.isArray(j.exams) ? j.exams.length : null),
    mcp: 'cx_exams',
    mcpPick: (j) => (Array.isArray(j.exams) ? j.exams.length : null),
  },
  {
    name: '判据门数',
    cli: ['src/cli.mjs', 'check', '--json'],
    cliPick: (j) => (Array.isArray(j.gates) ? j.gates.length : null),
    mcp: 'cx_gates',
    mcpPick: (j) => (Array.isArray(j.results) ? j.results.length : null),
  },
];

function runCli(argv) {
  const r = spawnSync(process.execPath, argv, { encoding: 'utf8', timeout: 180000 });
  try {
    return JSON.parse(r.stdout);
  } catch {
    return null;
  }
}

function rpcAll(calls) {
  return new Promise((resolve) => {
    const server = spawn(process.execPath, ['mcp/server.mjs'], { stdio: ['pipe', 'pipe', 'pipe'] });
    let buf = '';
    const got = new Map();
    server.stdout.on('data', (c) => {
      buf += c.toString('utf8');
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line) continue;
        try {
          const m = JSON.parse(line);
          if (m.id && !got.has(m.id)) {
            got.set(m.id, m);
            if (got.size === calls.length) {
              server.stdin.end();
              server.kill();
              resolve(calls.map((c, idx) => got.get(idx + 2)));
            }
          }
        } catch {
          /* 忽略非 JSON 行 */
        }
      }
    });
    server.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'parity', version: '0' } } }) + '\n');
    calls.forEach((c, idx) => {
      server.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: idx + 2, method: 'tools/call', params: { name: c, arguments: {} } }) + '\n');
    });
    setTimeout(() => {
      server.kill();
      resolve(calls.map((c, idx) => got.get(idx + 2)));
    }, 180000);
  });
}

function payload(msg) {
  try {
    return JSON.parse(msg?.result?.content?.[0]?.text || 'null');
  } catch {
    return null;
  }
}

const mcpMsgs = await rpcAll(pairs.map((p) => p.mcp));
let failed = 0;
let unverified = 0;

for (let i = 0; i < pairs.length; i++) {
  const p = pairs[i];
  const cliJson = runCli(p.cli);
  const cliN = cliJson ? p.cliPick(cliJson) : null;
  const mcpPayload = payload(mcpMsgs[i]) || {};
  const mcpN = p.mcpPick(mcpPayload);
  const ok = typeof cliN === 'number' && typeof mcpN === 'number' && cliN === mcpN;
  if (!ok && (cliN === null || mcpN === null)) unverified += 1;
  else if (!ok) failed += 1;
  console.log(
    `${ok ? '✓' : cliN === null || mcpN === null ? '○' : '✗'} ${p.name}：CLI=${cliN} / MCP=${mcpN}` +
      (ok ? '' : cliN === null || mcpN === null ? '（取不到 → 判不了，不算通过）' : '（两个入口给出不同答案）'),
  );
  // 判不了时**把拿到的字段名打出来**，否则下一个人只能靠猜（本项目已踩过多次）
  if (!ok) console.log(`   实际拿到：CLI keys=${cliJson ? Object.keys(cliJson).join(',') : '(不是 JSON)'} / MCP keys=${Object.keys(mcpPayload).join(',') || '(空)'}`);
}

console.log(`\n${pairs.length - failed - unverified}/${pairs.length} 一致（未验证 ${unverified}）`);
process.exit(failed || unverified ? 1 : 0);
