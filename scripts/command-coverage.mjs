#!/usr/bin/env node
/**
 * 命令覆盖体检：manifest 里登记的命令，**本机到底跑过没有、成功过没有**。
 *
 * 数据源是引擎自己写的 usage.jsonl（`src/evolve/usage.mjs` 每次命令执行完追加一行），
 * 不是手写清单 —— 所以「跑过」有据可查。
 *
 *   node scripts/command-coverage.mjs            表格 + 结论（有未跑过的就 exit 1）
 *   node scripts/command-coverage.mjs --json     机器可读
 *
 * 判定四态（不混用）：
 *   never    —— usage.jsonl 里一条记录都没有（= 真没跑过）
 *   selftest —— 不是用 `cxa xxx` 触发的（如 mcp 是 stdio 服务），由 selftest 真跑一遍
 *   usage    —— 最后一次是**参数错**（缺 --xxx / 未知主题），不是功能缺陷
 *   failing  —— 最后一次失败，且不像参数错
 *   ok       —— 有记录且最后一次成功
 *
 * 为什么单列 usage：`cxa quiz --help`、`cxa info --help` 这类探测都会被记成 ok:false，
 * 不区分的话报表会把「我敲错参数」当成「功能坏了」（本轮真踩到：6 个 failing 里 4 个是这个）。
 */

// 这些命令不是通过 `cxa xxx` 触发的：mcp 是 stdio 服务，selftest 第 5 阶段会 spawn 它做 tools/list。
const SELFTEST_EXERCISED = new Set(['mcp']);
const USAGE_ERR = /^(需要 |缺少 |未知主题|未知命令|用法:|不认识的子命令)/;
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const asJson = process.argv.includes('--json');

const home = process.env.CXA_HOME || path.join(os.homedir(), '.cxstudy-toolkit');
const usageFile = path.join(home, 'usage.jsonl');

const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
// "cxa ext status" → 取第一个词之后的命令名；"cxa discuss " 末尾空格要裁掉
const cmds = [...new Set(manifest.capabilities.map((c) => String(c.cli || '').trim().replace(/^cxa\s+/, '').split(/\s+/)[0]).filter(Boolean))].sort();

/** cmd → { n, ok, last:{ts,ok,reason} } */
const stats = new Map();
let lines = 0;
if (fs.existsSync(usageFile)) {
  for (const line of fs.readFileSync(usageFile, 'utf8').split(/\r?\n/)) {
    if (!line.trim()) continue;
    let r;
    try { r = JSON.parse(line); } catch { continue; }
    lines += 1;
    const c = String(r.cmd || '').trim();
    if (!c) continue;
    const e = stats.get(c) || { n: 0, ok: 0, last: null };
    e.n += 1;
    if (r.ok) e.ok += 1;
    // 最后一条：按出现顺序（usage.jsonl 是 append-only，最后写入的就在最后）
    e.last = { ts: r.ts, ok: !!r.ok, reason: r.reason || null, degraded: r.degraded || null };
    stats.set(c, e);
  }
}

const rows = cmds.map((c) => {
  const s = stats.get(c);
  if (!s) {
    if (SELFTEST_EXERCISED.has(c)) return { cmd: c, state: 'selftest', runs: 0, ok: 0, last: null };
    return { cmd: c, state: 'never', runs: 0, ok: 0, last: null };
  }
  const failed = s.last && s.last.ok === false;
  const state = failed ? (USAGE_ERR.test(String(s.last.reason || '')) ? 'usage' : 'failing') : 'ok';
  return { cmd: c, state, runs: s.n, ok: s.ok, last: s.last };
});

const never = rows.filter((r) => r.state === 'never');
const failing = rows.filter((r) => r.state === 'failing');
const usage = rows.filter((r) => r.state === 'usage');

if (asJson) {
  console.log(JSON.stringify({ usageFile, lines, total: rows.length, never: never.map((r) => r.cmd), failing: failing.map((r) => r.cmd), rows }, null, 2));
  process.exit(never.length || failing.length ? 1 : 0);
}

console.log(`usage: ${usageFile}（${lines} 条记录）`);
console.log(`manifest 登记命令: ${rows.length}\n`);
console.log('命令'.padEnd(12) + '状态'.padEnd(9) + '次数      成功   最后一条');
for (const r of rows) {
  const last = r.last ? `${r.last.ts || '?'} ${r.last.ok ? 'ok' : 'FAIL'}${r.last.reason ? ' · ' + String(r.last.reason).slice(0, 40) : ''}` : '-';
  console.log(r.cmd.padEnd(12) + r.state.padEnd(9) + String(r.runs).padEnd(10) + String(r.ok).padEnd(7) + last);
}

console.log('');
if (never.length) console.log(`✖ 从没跑过（${never.length}）: ${never.map((r) => r.cmd).join(', ')}`);
if (failing.length) console.log(`✖ 最后一次失败（${failing.length}）: ${failing.map((r) => r.cmd).join(', ')}`);
if (usage.length) console.log(`· 最后一次是参数错（${usage.length}，不是功能缺陷）: ${usage.map((r) => r.cmd).join(', ')}`);
const selfTestOnly = rows.filter((r) => r.state === 'selftest');
if (selfTestOnly.length) console.log(`· 由 selftest 覆盖（不是 cxa 直接调用）: ${selfTestOnly.map((r) => r.cmd).join(', ')}`);
if (!never.length && !failing.length) {
  const okN = rows.filter((r) => r.state === 'ok').length;
  console.log(`✓ ${rows.length} 个登记命令都有实际运行记录：${okN} 个最后一次成功，${usage.length} 个最后一次只是参数错，${selfTestOnly.length} 个由 selftest 覆盖`);
}
process.exit(never.length || failing.length ? 1 : 0);
