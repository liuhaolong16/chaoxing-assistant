/**
 * 命令 live 矩阵：把只读命令逐条真跑一遍，记录 exit / 耗时 / 首行。
 *
 * 为什么需要：用户要求「没有实际跑过的功能全部测试并跑一遍」。
 * 单测只覆盖纯函数，这条矩阵才是「真命令 + 真网络 + 真浏览器」的覆盖证据。
 *
 * 用法：node scripts/probe-commands.mjs [--write]
 *   --write 把结果写成 docs/COMMAND-LIVE-MATRIX.md
 *
 * 只跑 read 类；写类（play/notify/heal/feedback/quiz）与会调模型的（exam 备考）不在此列。
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI = path.join(ROOT, 'src', 'cli.mjs');
const CID = '267033648';
const CLZ = '154532263';

/** [能力 id, 参数数组, 备注] */
const CASES = [
  ['courses', ['--json']],
  ['chapters', ['--cid', CID, '--clz', CLZ, '--json']],
  ['stats', ['--cid', CID, '--clz', CLZ, '--json']],
  ['signin', ['--cid', CID, '--clz', CLZ, '--json']],
  ['today', ['--json']],
  ['work', ['--cid', '266357324', '--clz', '152673108', '--json']],
  ['examlist', ['--cid', '265861871', '--clz', '151346403', '--json']],
  ['score', ['--cid', '266357324', '--clz', '152673108', '--json']],
  ['pbl', ['--cid', CID, '--clz', CLZ, '--json']],
  ['exams', ['--json']],
  ['notices', ['--json']],
  ['materials', ['--cid', CID, '--clz', CLZ, '--json']],
  ['schedule', ['--json']],
  ['plan', ['--json']],
  ['brief', ['--json']],
  ['pan', ['--json']],
  ['doctor', ['--cid', CID, '--clz', CLZ, '--json']],
  ['check', ['--cid', CID, '--clz', CLZ, '--json']],
  ['audit', ['--json']],
  ['library', ['--json']],
];

const rows = [];
for (const [id, args] of CASES) {
  const t0 = Date.now();
  let exit = 0;
  let first = '';
  try {
    const out = execFileSync(process.execPath, [CLI, id, ...args], {
      encoding: 'utf8',
      timeout: 120000,
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 8 * 1024 * 1024,
    });
    first = (out || '').trim().split(/\r?\n/)[0] || '';
  } catch (e) {
    exit = e.status == null ? -1 : e.status;
    first = ((e.stdout || '') + (e.stderr || '')).trim().split(/\r?\n/)[0] || e.message;
  }
  const ms = Date.now() - t0;
  rows.push({ id, exit, ms, first: first.slice(0, 110) });
  console.log(`${exit === 0 ? '✓' : '✗'} ${id.padEnd(12)} ${String(ms).padStart(6)}ms  ${first.slice(0, 90)}`);
}

const pass = rows.filter((r) => r.exit === 0).length;
console.log(`\n${pass}/${rows.length} 通过`);

if (process.argv.includes('--write')) {
  const n = new Date();
  const pad = (x) => String(x).padStart(2, '0');
  const stamp = `${n.getFullYear()}-${pad(n.getMonth() + 1)}-${pad(n.getDate())} ${pad(n.getHours())}:${pad(n.getMinutes())}`;
  const lines = [
    '# 命令 live 矩阵（只读命令逐条真跑）',
    '',
    `> 由 \`node scripts/probe-commands.mjs --write\` 生成，${stamp}（本地时间）。`,
    '> 写类命令（play/notify/heal/feedback/quiz）与会调模型的（exam 备考）不在此列。',
    '',
    '| 命令 | exit | 耗时 | 首行 |',
    '|---|---|---|---|',
    ...rows.map((r) => `| \`cxa ${r.id}\` | ${r.exit} | ${(r.ms / 1000).toFixed(1)}s | ${r.first.replace(/\|/g, '\\|')} |`),
    '',
    `**结果**：${pass}/${rows.length} 通过。`,
    '',
  ];
  const target = path.join(ROOT, 'docs', 'COMMAND-LIVE-MATRIX.md');
  fs.writeFileSync(target, lines.join('\n'), 'utf8');
  console.log(`已写出 ${target}`);
}
process.exit(pass === rows.length ? 0 : 1);
