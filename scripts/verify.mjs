/**
 * 交付前验证：串行跑三个探针，把结果写成带日期/提交号的凭证 docs/VERIFY-STATUS.json。
 *
 * 为什么需要：三个探针各自能跑，但没有「某个提交在某个时间验证过什么」的凭证——
 * 汇报时说「都绿了」时，别人无法复核是哪一版、什么时候、通过了多少条。
 *
 * 用法：node scripts/verify.mjs [--quiet]
 * 退出码：三项全过 → 0；否则 1。
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const quiet = process.argv.includes('--quiet');

const STEPS = [
  ['live-matrix', 'scripts/probe-commands.mjs'],
  ['json-contract', 'scripts/probe-json-contract.mjs'],
  ['mcp-contract', 'scripts/probe-mcp-contract.mjs'],
  ['smoke', 'scripts/smoke.mjs'],
];

/** 从输出里取最后一行形如 "21/21 通过" 的汇总。 */
function summaryOf(out) {
  const lines = String(out || '')
    .split(/\r?\n/)
    .filter((l) => /\d+\/\d+/.test(l));
  return lines.length ? lines[lines.length - 1].trim() : '';
}

const results = [];
for (const [name, script] of STEPS) {
  const t0 = Date.now();
  let out = '';
  let ok = true;
  try {
    out = execFileSync(process.execPath, [path.join(ROOT, script)], {
      encoding: 'utf8',
      timeout: 900000,
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 64 * 1024 * 1024,
    });
  } catch (e) {
    ok = false;
    out = (e.stdout || '') + (e.stderr || '');
  }
  const ms = Date.now() - t0;
  const summary = summaryOf(out);
  results.push({ name, ok, ms, summary });
  if (!quiet) console.log(`${ok ? '✓' : '✗'} ${name.padEnd(14)} ${String(ms).padStart(7)}ms  ${summary}`);
}

let commit = '';
try {
  commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
} catch {
  commit = '(no git)';
}

// 本地时间戳（不用 toISOString 的 UTC）
const n = new Date();
const pad = (x) => String(x).padStart(2, '0');
const at = `${n.getFullYear()}-${pad(n.getMonth() + 1)}-${pad(n.getDate())} ${pad(n.getHours())}:${pad(n.getMinutes())}`;

const allOk = results.every((r) => r.ok);
const status = {
  at,
  commit,
  allOk,
  results,
  note: '凭证只代表跑的时刻；代码改动后需重跑。四项：live-matrix（真跑+形态）/ json-contract（--json 合法）/ mcp-contract（MCP isError+JSON）/ smoke（关键段齐全）',
};
fs.writeFileSync(path.join(ROOT, 'docs', 'VERIFY-STATUS.json'), JSON.stringify(status, null, 2) + '\n', 'utf8');

console.log(
  `\n${allOk ? '✓ 全部通过' : '✗ 有未通过项'}（${results.filter((r) => r.ok).length}/${results.length} 项） · commit=${commit} · ${at}`,
);
console.log(`凭证已写 docs/VERIFY-STATUS.json`);
process.exit(allOk ? 0 : 1);
