/**
 * 命令 live 矩阵：把只读命令逐条真跑一遍，记录 exit / 耗时 / 首行 / 形态检查。
 *
 * 为什么需要：用户要求「没有实际跑过的功能全部测试并跑一遍」。
 * 单测只覆盖纯函数，这条矩阵才是「真命令 + 真网络 + 真浏览器」的覆盖证据。
 *
 * 2026-11-29 升级：从「exit 0」升级为「exit 0 + 数据形态对」——
 * 只验退出码会漏掉「命令跑通了但返回空/错结构」的假绿。
 * 形态断言只查结构/类型，不查具体数值（数值会随数据变）。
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

import { CASES, checkExpect } from './cases.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI = path.join(ROOT, 'src', 'cli.mjs');

const rows = [];
for (const [id, args, expect] of CASES) {
  const t0 = Date.now();
  let exit = 0;
  let out = '';
  try {
    out = execFileSync(process.execPath, [CLI, id, ...args], {
      encoding: 'utf8',
      timeout: 120000,
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 8 * 1024 * 1024,
    });
  } catch (e) {
    exit = e.status == null ? -1 : e.status;
    out = (e.stdout || '') + (e.stderr || '');
  }
  const ms = Date.now() - t0;

  // 允许的退出码：默认只认 0。`check` 例外 —— 它的 4 表示「没有红项但有门判不了」，
  // 那正是它该有的诚实结果（2026-12-02 第二次评审 P1：旧实现 3 门 skip 也 exit 0）。
  const allowedExits = Array.isArray(expect?.allowedExits) ? expect.allowedExits : [0];
  const okExit = allowedExits.includes(exit);

  // 形态检查：exit 允许时解析（失败时 stdout 可能不是 JSON）
  let shapeErr = [];
  if (okExit) {
    try {
      const j = JSON.parse(out);
      shapeErr = checkExpect(j, expect);
    } catch {
      shapeErr = ['stdout 不是合法 JSON'];
    }
  }
  const pass = okExit && shapeErr.length === 0;
  const first = (out || '').trim().split(/\r?\n/)[0] || '';
  rows.push({ id, exit, ms, pass, shapeErr, first: first.slice(0, 110) });

  const tag = pass ? '✓' : '✗';
  const exitNote = okExit ? (exit === 0 ? '' : `exit=${exit}(允许)`) : `exit=${exit}`;
  const err = pass ? '' : `  ← ${!okExit ? `exit=${exit}` : shapeErr.join('; ')}`;
  console.log(`${tag} ${id.padEnd(12)} ${String(ms).padStart(6)}ms  ${first.slice(0, 70)}${err}`);
}

const pass = rows.filter((r) => r.pass).length;
console.log(`\n${pass}/${rows.length} 通过（exit 0 且形态对）`);
const bad = rows.filter((r) => !r.pass);
if (bad.length) {
  console.log('\n未通过：');
  for (const r of bad) console.log(`  - ${r.id}: ${r.exit !== 0 ? `exit=${r.exit}` : r.shapeErr.join('; ')}`);
}

if (process.argv.includes('--write')) {
  const n = new Date();
  const pad = (x) => String(x).padStart(2, '0');
  const stamp = `${n.getFullYear()}-${pad(n.getMonth() + 1)}-${pad(n.getDate())} ${pad(n.getHours())}:${pad(n.getMinutes())}`;
  const lines = [
    '# 命令 live 矩阵（只读命令逐条真跑 + 形态检查）',
    '',
    `> 由 \`node scripts/probe-commands.mjs --write\` 生成，${stamp}（本地时间）。`,
    '> 通过 = exit 0 **且**数据形态对（字段是数组/数字，不是具体数值）；未提供结构的命令标「文本」。',
    '> 写类命令（play/notify/heal/feedback/quiz）与会调模型的（exam 备考）不在此列。',
    '',
    '| 命令 | 结果 | 耗时 | 形态 | 首行 |',
    '|---|---|---|---|---|',
    ...rows.map(
      (r) =>
        `| \`cxa ${r.id}\` | ${r.pass ? '✓' : '✗'} | ${(r.ms / 1000).toFixed(1)}s | ${r.shapeErr.length ? r.shapeErr.join('; ') : 'ok'} | ${r.first.replace(/\|/g, '\\|')} |`,
    ),
    '',
    `**结果**：${pass}/${rows.length} 通过。`,
    '',
  ];
  const target = path.join(ROOT, 'docs', 'COMMAND-LIVE-MATRIX.md');
  fs.writeFileSync(target, lines.join('\n'), 'utf8');
  console.log(`已写出 ${target}`);
}
process.exit(pass === rows.length ? 0 : 1);
