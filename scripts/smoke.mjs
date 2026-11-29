/**
 * 输出完整性冒烟检查：跑高频人类可读命令，断言**关键段确实出现在输出里**。
 *
 * 为什么需要它：exit 0 和单测都抓不到「命令跑通了但少了整整一段」——
 * 2026-11-29 连续两轮踩到同一个坑：brief 缺「待办/作业」、plan 缺「待办/作业」，
 * 单测全绿、探针全绿，只有实际跑一遍才看得出。
 *
 * 用法：node scripts/smoke.mjs
 * 退出码：全部含关键段 → 0；否则 1。
 */
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI = path.join(ROOT, 'src', 'cli.mjs');

const HY = { cid: '267033648', clz: '154532263' };

/** [名称, 参数, 必须出现的关键段] */
const CASES = [
  ['today', [], ['今天', '待办']],
  ['brief', [], ['## 今天', '## 待办 / 作业', '## 未来']],
  ['plan', [], ['--- 待办 / 作业', '--- 汇总']],
  ['stats', ['--cid', HY.cid, '--clz', HY.clz], ['排名', '任务完成数']],
  ['exams', [], ['考试']],
  ['notices', [], ['通知']],
];

const rows = [];
for (const [name, args, musts] of CASES) {
  const t0 = Date.now();
  let out = '';
  let exit = 0;
  try {
    out = execFileSync(process.execPath, [CLI, name, ...args], {
      encoding: 'utf8',
      timeout: 180000,
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 16 * 1024 * 1024,
    });
  } catch (e) {
    exit = e.status == null ? -1 : e.status;
    out = (e.stdout || '') + (e.stderr || '');
  }
  const ms = Date.now() - t0;
  const missing = musts.filter((m) => !out.includes(m));
  const pass = exit === 0 && missing.length === 0;
  rows.push({ name, pass, ms, missing, lines: out.split(/\r?\n/).length });
  console.log(
    `${pass ? '✓' : '✗'} ${name.padEnd(9)} exit=${String(exit).padStart(2)} ${String(ms).padStart(6)}ms ${String(rows.at(-1).lines).padStart(3)} 行` +
      (missing.length ? `  缺：${missing.join(' / ')}` : ''),
  );
}

const pass = rows.filter((r) => r.pass).length;
console.log(`\n${pass}/${rows.length} 通过（exit 0 且关键段齐全）`);
const bad = rows.filter((r) => !r.pass);
if (bad.length) {
  console.log('\n未通过：');
  for (const r of bad) console.log(`  - ${r.name}: 缺 ${r.missing.join(' / ')}`);
}
process.exit(pass === rows.length ? 0 : 1);
