/**
 * --json 契约探针：验证每个只读命令加 --json 后，stdout 是**合法 JSON**。
 *
 * 为什么需要：--json 是对脚本用户的承诺（机器可读）。若某命令忽略 --json、
 * 仍输出人类文本，调用方 JSON.parse 会炸——这种缺陷功能测试看不出来。
 *
 * 用法：node scripts/probe-json-contract.mjs
 * 退出码：全部是合法 JSON → 0；否则 1。
 */
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { CASES } from './cases.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI = path.join(ROOT, 'src', 'cli.mjs');

const rows = [];
for (const [id, args] of CASES) {
  let out = '';
  let exit = 0;
  try {
    out = execFileSync(process.execPath, [CLI, id, ...args], {
      encoding: 'utf8',
      timeout: 120000,
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 8 * 1024 * 1024,
    });
  } catch (e) {
    exit = e.status == null ? -1 : e.status;
    out = e.stdout || '';
  }

  let okJson = false;
  let keys = '';
  try {
    const j = JSON.parse(out);
    okJson = true;
    keys = Object.keys(j).slice(0, 4).join(',');
  } catch {
    /* 不是 JSON */
  }
  const first = (out || '').trim().split(/\r?\n/)[0] || '';
  rows.push({ id, exit, okJson, keys, first: first.slice(0, 90) });
  console.log(
    `${okJson ? '✓' : '✗'} ${id.padEnd(12)} exit=${String(exit).padStart(2)} json=${okJson ? 'yes' : 'NO '} keys=${keys || '-'} | ${first.slice(0, 60)}`,
  );
}

const pass = rows.filter((r) => r.okJson).length;
console.log(`\n${pass}/${rows.length} 输出合法 JSON`);
const bad = rows.filter((r) => !r.okJson);
if (bad.length) {
  console.log('\n不是 JSON 的命令：');
  for (const r of bad) console.log(`  - ${r.id}: ${r.first}`);
}
process.exit(pass === rows.length ? 0 : 1);
