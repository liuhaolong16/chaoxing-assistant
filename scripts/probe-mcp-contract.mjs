/**
 * MCP 工具契约探针：对 16 个只读工具逐个真 call，检查
 *   ① isError=false  ② 返回正文是合法 JSON。
 *
 * 为什么需要：CLI 层有 live 矩阵与 --json 契约，但 MCP 层没有对应检查——
 * AI 客户端拿到的是 MCP 返回值，这一层坏了 CLI 全绿也发现不了。
 *
 * 写类工具（cx_play / cx_quiz）不在此列（会改平台状态）。
 *
 * 用法：node scripts/probe-mcp-contract.mjs
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PROBE = path.join(ROOT, 'scripts', 'mcp-probe.mjs');
const TMP = path.join(ROOT, '.probe');
fs.mkdirSync(TMP, { recursive: true });

const HY = { courseId: 267033648, classId: 154532263 };
const YQ = { courseId: 266357324, classId: 152673108 };
const XQ = { courseId: 265861871, classId: 151346403 };

/** [工具名, 参数] —— 只读工具，无参的传 {} */
const TOOLS = [
  ['cx_status', {}],
  ['cx_courses', {}],
  ['cx_exams', {}],
  ['cx_notices', {}],
  ['cx_schedule', {}],
  ['cx_today', {}],
  ['cx_inbox', {}],
  ['cx_library', {}],
  ['cx_gates', {}],
  ['cx_chapters', HY],
  ['cx_stats', HY],
  ['cx_signin', HY],
  ['cx_doctor', HY],
  ['cx_work', YQ],
  ['cx_examlist', XQ],
  ['cx_score', YQ],
  ['cx_materials', HY],
  ['cx_pbl', HY],
  // cx_handout 会真下载+抽正文，跑 1-2 分钟；契约必须验，所以放最后
  ['cx_handout', HY],
];

const rows = [];
for (const [name, args] of TOOLS) {
  const f = path.join(TMP, `args-${name}.json`);
  fs.writeFileSync(f, JSON.stringify(args), 'utf8');
  let out = '';
  let timedOut = false;
  try {
    out = execFileSync(process.execPath, [PROBE, 'call', name, '@' + f, '--full'], {
      encoding: 'utf8',
      timeout: 180000,
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 16 * 1024 * 1024,
    });
  } catch (e) {
    out = (e.stdout || '') + (e.stderr || '');
    timedOut = e.killed || e.code === 'ETIMEDOUT';
  }

  const line =
    out.split(/\r?\n/).find((l) => l.includes(`✓ ${name}`) || l.includes(`✗ ${name}`)) || '';
  const isError = /isError=true/.test(line);
  const called = line.includes('✓ ') || line.includes('✗ ');

  // 提取 JSON 正文：只取本工具结果行**之后**的部分（输出里前面还有 initialize/tools-list 的 JSON）
  let json = null;
  const marker = out.includes(`✓ ${name}`) ? `✓ ${name}` : out.includes(`✗ ${name}`) ? `✗ ${name}` : null;
  const tail = marker ? out.slice(out.indexOf(marker)) : out;
  const s = tail.indexOf('{');
  const e = tail.lastIndexOf('}');
  if (s >= 0 && e > s) {
    try {
      json = JSON.parse(tail.slice(s, e + 1));
    } catch {
      /* 不是合法 JSON */
    }
  }
  const hasOk = json && typeof json === 'object' && ('ok' in json || 'error' in json || 'error' in (json || {}));
  const pass = !timedOut && called && !isError && json !== null;
  rows.push({ name, pass, timedOut, isError, called, hasJson: json !== null, first: line.slice(0, 90) });
  console.log(
    `${pass ? '✓' : '✗'} ${name.padEnd(13)} called=${called} isError=${isError} json=${json !== null}${timedOut ? ' TIMEOUT' : ''}  ${line.slice(0, 70)}`,
  );
}

const pass = rows.filter((r) => r.pass).length;
console.log(`\n${pass}/${rows.length} 通过（isError=false 且返回合法 JSON）`);
const bad = rows.filter((r) => !r.pass);
if (bad.length) {
  console.log('\n未通过：');
  for (const r of bad) console.log(`  - ${r.name}: called=${r.called} isError=${r.isError} json=${r.hasJson}${r.timedOut ? ' timeout' : ''}`);
}
process.exit(pass === rows.length ? 0 : 1);
