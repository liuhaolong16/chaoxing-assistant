// 「同一能力、两个入口」对账探针。
//
// 为什么单独立一道门：2026-12-02 第三次外部评审实测到两个入口给出不同答案——
//   `cxa exams --json` → 2 场（2025 年已结束，因为 `--json` 被当成了 `--all`）
//   `cx_exams {}`（MCP）→ 0 场（正确）
// 文档把两者写成同一能力的两个入口，用户/接进来的 AI 却会拿到相反结论。
// 这类缺陷**任何单侧门都发现不了**，只能对账。
//
// 2026-12-02 晚修了两处**探针自身**的错（都是「看着像服务端坏了」的假红）：
//   1. 统计回执时把 initialize（id=1）也算一条 → 第二对永远拿不到 → 报「MCP=null 取不到」
//   2. 判据门只比**条数**（CLI 6 / MCP 4）→ 红，但那 4 门是文档写明的子集
//      （cx_gates 明确不含 reachable/authentic）。条数不同不等于答案不同。
//      ⇒ 改成**按门 id 比状态**：共同覆盖的门必须逐条一致；两边各自独有的门如实列出（不算失败）。
import { spawn, spawnSync } from 'node:child_process';

const pairs = [
  {
    name: '考试条数',
    kind: 'count',
    cli: ['src/cli.mjs', 'exams', '--json'],
    cliPick: (j) => (Array.isArray(j.exams) ? j.exams.length : null),
    mcp: 'cx_exams',
    mcpPick: (j) => (Array.isArray(j.exams) ? j.exams.length : null),
  },
  {
    name: '课程条数',
    kind: 'count',
    cli: ['src/cli.mjs', 'courses', '--json'],
    cliPick: (j) => (Array.isArray(j.courses) ? j.courses.length : null),
    mcp: 'cx_courses',
    mcpPick: (j) => (Array.isArray(j.courses) ? j.courses.length : null),
  },
  {
    name: '判据门状态',
    kind: 'gates',
    cli: ['src/cli.mjs', 'check', '--json'],
    cliPick: (j) => (Array.isArray(j.gates) ? j.gates : null),
    mcp: 'cx_gates',
    mcpPick: (j) => (Array.isArray(j.results) ? j.results : null),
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
          // 只统计 **tools/call 的回执**（id 从 2 起）；initialize 的回执是 id=1。
          if (m.id >= 2 && !got.has(m.id)) {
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
  const mcpJson = payload(mcpMsgs[i]);
  const cliVal = cliJson ? p.cliPick(cliJson) : null;
  const mcpVal = mcpJson ? p.mcpPick(mcpJson) : null;

  if (cliVal == null || mcpVal == null) {
    unverified += 1;
    console.log(`○ ${p.name}：取不到 → 判不了，不算通过（CLI=${JSON.stringify(cliVal)} / MCP=${JSON.stringify(mcpVal)}）`);
    continue;
  }

  if (p.kind === 'count') {
    const same = cliVal === mcpVal;
    console.log(`${same ? '✓' : '✗'} ${p.name}：CLI=${cliVal} / MCP=${mcpVal}${same ? '' : '（两个入口给出不同答案）'}`);
    if (!same) failed += 1;
    continue;
  }

  // gates：按门 id 逐条比状态
  const cliMap = new Map(cliVal.map((g) => [g.id, g.status]));
  const mcpMap = new Map(mcpVal.map((g) => [g.id, g.status]));
  const shared = [...cliMap.keys()].filter((id) => mcpMap.has(id));
  const onlyCli = [...cliMap.keys()].filter((id) => !mcpMap.has(id));
  const onlyMcp = [...mcpMap.keys()].filter((id) => !cliMap.has(id));
  const diffs = shared.filter((id) => cliMap.get(id) !== mcpMap.get(id));

  if (diffs.length) {
    failed += 1;
    console.log(`✗ ${p.name}：共同覆盖的 ${shared.length} 门里有 ${diffs.length} 门状态不一致`);
    for (const id of diffs) console.log(`    ${id}：CLI=${cliMap.get(id)} / MCP=${mcpMap.get(id)}`);
  } else if (!shared.length) {
    unverified += 1;
    console.log(`○ ${p.name}：两边没有共同覆盖的门 → 判不了`);
  } else {
    console.log(`✓ ${p.name}：共同覆盖 ${shared.length} 门状态一致（${shared.join(' ')}）`);
  }
  if (onlyCli.length) console.log(`    仅 CLI 有（文档已声明）：${onlyCli.join(' ')}`);
  if (onlyMcp.length) console.log(`    仅 MCP 有：${onlyMcp.join(' ')}`);
}

console.log('');
console.log(`${pairs.length - failed - unverified}/${pairs.length} 一致（未验证 ${unverified}）`);
process.exit(failed === 0 && unverified === 0 ? 0 : 1);
