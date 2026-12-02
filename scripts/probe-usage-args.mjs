/**
 * USAGE 接线检查：USAGE 里列出的每个 `--参数`，对应命令的函数体里到底有没有用到。
 *
 * 为什么需要它：2026-11-29 实际踩到——`cxa schedule --ics` 的 `toICS` 函数早就有、
 * cli 也 import 了、schedule.mjs 头注释还写着「导出 .ics」，但 `cmdSchedule` 从头到尾
 * **没调它**，用户拿到的是「打印课表 + 目录里什么都没有」。这类 bug 比「没实现」更隐蔽：
 * 代码搜得到、注释写着，只有实际跑才暴露。
 *
 * 判据（三态，宁可漏报也不误报）：
 *   has('x') / arg('x') / num('x') 任一出现 → 认为「处理过」
 *   三者都没有 → USAGE 列了但函数里完全没处理（红色）
 *
 * 历史负控：修复前的 `schedule --ics` 正是「三者都没有」的形态，本检查会报红。
 *
 * 用法：node scripts/probe-usage-args.mjs
 * 退出码：有红项 → 1；否则 0。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = fs.readFileSync(path.join(ROOT, 'src', 'cli.mjs'), 'utf8');

const uStart = SRC.indexOf('const USAGE = `');
const uEnd = SRC.indexOf('`;', uStart + 10);
const usage = SRC.slice(uStart, uEnd);

/** 由共享 helper 处理、不在单个 cmd 函数体里的通用参数 */
const COMMON = new Set(['cid', 'clz', 'cpi', 'course', 'json', 'headed', 'verbose', 'nsite', 'pwd', 'debug']);
/** 命令名 → 函数名（不规则的那些） */
const FN = { examlist: 'cmdExamList' };

const rows = [];
for (const line of usage.split('\n')) {
  const m = line.match(/^\s+cxa ([a-z][a-z0-9-]*)(.*)$/);
  if (!m) continue;
  const args = [...m[2].matchAll(/--([a-z][a-z0-9-]*)/g)].map((x) => x[1]);
  if (args.length) rows.push({ cmd: m[1], args: [...new Set(args)] });
}

// 连字符命令必须能推导出 camelCase 处理器名：
//   mcp-config → cmdMcpConfig（旧实现只大写第一个字母，推成 `cmdMcp-config`，永远找不到）
// 这不是放宽判据 —— 判据仍是「每个带参命令都要有自己的 cmd 函数」，只是名字推导修对了。
const cap = (s) =>
  s
    .split(/[-_]/)
    .filter(Boolean)
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join('');
function bodyOf(cmd) {
  const fnName = FN[cmd] || `cmd${cap(cmd)}`;
  const start = SRC.search(new RegExp(`async function ${fnName}\\(`));
  if (start < 0) return '';
  const rest = SRC.slice(start + 10);
  const next = rest.search(/\n(async )?function [a-zA-Z]/);
  return rest.slice(0, next < 0 ? rest.length : next);
}

const bad = [];
let checked = 0;
for (const { cmd, args } of rows) {
  const body = bodyOf(cmd);
  if (!body) {
    bad.push(`${cmd}: 找不到 ${FN[cmd] || 'cmd' + cap(cmd)}()`);
    continue;
  }
  for (const a of args) {
    if (COMMON.has(a)) continue;
    checked++;
    const used =
      body.includes(`has('${a}')`) || body.includes(`has("${a}")`) ||
      body.includes(`arg('${a}'`) || body.includes(`arg("${a}"`) ||
      body.includes(`num('${a}'`) || body.includes(`num("${a}"`);
    if (!used) bad.push(`${cmd} --${a}：USAGE 列了，但 ${FN[cmd] || 'cmd' + cap(cmd)}() 里完全没处理`);
  }
}

for (const b of bad) console.log(`✗ ${b}`);
console.log(`\n检查 ${rows.length} 条带参命令 / ${checked} 个参数：${bad.length ? bad.length + ' 处问题' : '全部有处理'}`);
process.exit(bad.length ? 1 : 0);
