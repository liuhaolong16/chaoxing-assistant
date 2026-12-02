#!/usr/bin/env node
/**
 * 文档里的命令参数，必须真的存在。
 *
 * 为什么需要：`live-matrix` 已经保证「文档里的 `cxa <子命令>` 都真实存在」，
 * 但**参数**没人管。于是会出现这种很难发现的东西：
 *   QUICKSTART 写 `cxa play --headed`，而 `play` 的 USAGE 行里没有 `[--headed]`
 *   —— 功能是真的（代码里 `has('headed')` 在用），但用户在 `--help` 里看不到它。
 * 反过来更糟：文档写了 `--rate2` 这种笔误，没人会红，用户照抄就报 unknown flag。
 *
 * 判据：文档代码块里 `cxa <子命令> ... --flag` 的每个 flag，必须出现在
 *   ①该子命令的 USAGE 行，或 ②全局参数表（`--headed` / `--json` 这类每个命令都认的）。
 *
 * 只看 **fenced 代码块**：正文里随口提到的 `--xxx` 不算命令示例。
 * 退出码：0 通过 / 1 有违例。`--json` 出机器可读。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { verdict } from './lib/gate-verdict.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const AS_JSON = process.argv.includes('--json');

const CLI = path.join(ROOT, 'src', 'cli.mjs');

/**
 * 扫哪些文档：仓库根的 `.md` + `docs/` 下的 `.md`，**排除历史记录类**。
 *
 * 为什么要排除：`docs/DELIVERY-2026-12-01.md`、`HANDOFF.md` 这类记录「某天跑了什么」，
 * 里面的命令是**当时的事实**；参数后来改名了也不该回头改记录（改了等于篡改）。
 * 这和 `scan-local-paths.mjs` 里 HISTORICAL 的判据是同一个道理。
 */
const HISTORICAL = [
  'HANDOFF.md',
  'docs/HANDOFF.md',
  'docs/LIVE-',
  'docs/DELIVERY-',
  'docs/ROADMAP.md',
  'docs/STUDENT-NEEDS.md',
  'docs/STATUS-SNAPSHOT.md',
  'docs/STATUS.md',
];
const isHistorical = (rel) => HISTORICAL.some((p) => rel === p || rel.startsWith(p));

function docFiles() {
  const out = [];
  for (const e of fs.readdirSync(ROOT, { withFileTypes: true })) {
    if (e.isFile() && e.name.endsWith('.md')) out.push(e.name);
  }
  const docsDir = path.join(ROOT, 'docs');
  if (fs.existsSync(docsDir)) {
    const walk = (dir) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const abs = path.join(dir, e.name);
        if (e.isDirectory()) walk(abs);
        else if (e.name.endsWith('.md')) out.push(path.relative(ROOT, abs).replace(/\\/g, '/'));
      }
    };
    walk(docsDir);
  }
  return out.filter((rel) => !isHistorical(rel)).sort();
}

const DOCS = docFiles();

const cliText = fs.readFileSync(CLI, 'utf8');

/** 全局参数：USAGE 里以两个空格 + `--flag` 开头的说明行。 */
const globalFlags = new Set();
for (const m of cliText.matchAll(/^\s{2,}--([a-z0-9-]+)/gm)) globalFlags.add(m[1]);

// `--json` / `--help` 由 cli.mjs 入口统一处理，每个命令都认，但不会出现在「参数表」的独立行里。
// 不收进来会把「文档里写 cxa xxx --json」误判成未知参数（行内扫描一开就暴露了）。
globalFlags.add('json');
globalFlags.add('help');

/** 每个子命令的 USAGE 行（`cxa <sub> ...`），取其出现的全部 flag。 */
const usageFlags = new Map(); // sub -> Set(flag)
for (const line of cliText.split('\n')) {
  const m = line.match(/^\s*cxa\s+([a-z][a-z0-9-]*)\s+(.*)$/);
  if (!m) continue;
  const sub = m[1];
  const rest = m[2];
  const set = usageFlags.get(sub) || new Set();
  for (const f of rest.matchAll(/--([a-z0-9-]+)/g)) set.add(f[1]);
  usageFlags.set(sub, set);
}

/**
 * 从 markdown 里抽**行内 code** 里的 cxa 命令（第十位评审实测：
 * 只扫 fenced 会漏掉 docs 里 489 处 `cxa ... --flag` 行内写法，门因此假绿）。
 */
function inlineCxa(md) {
  const out = [];
  md.split('\n').forEach((line, i) => {
    for (const m of line.matchAll(/`(cxa\s+[^`]+)`/g)) {
      out.push({ no: i + 1, text: m[1], inline: true });
    }
  });
  return out;
}

/** 从 markdown 里抽 fenced 代码块的行。 */
function fencedLines(md) {
  const out = [];
  let inBlock = false;
  md.split('\n').forEach((line, i) => {
    if (/^\s*```/.test(line)) {
      inBlock = !inBlock;
      return;
    }
    if (inBlock) out.push({ no: i + 1, text: line });
  });
  return out;
}

const problems = [];
const checked = [];
const missingSub = new Set();

for (const rel of DOCS) {
  const abs = path.join(ROOT, rel);
  if (!fs.existsSync(abs)) continue;
  const md = fs.readFileSync(abs, 'utf8');
  for (const { no, text } of fencedLines(md)) {
    // 只认真正以 cxa 开头的命令行（注释/占位行跳过）
    const cmd = text.replace(/^\s*\$?\s*/, '');
    if (!/^cxa\s/.test(cmd)) continue;
    if (cmd.includes('<') && !/--[a-z]/i.test(cmd)) continue;
    const subMatch = cmd.match(/^cxa\s+([a-z][a-z0-9-]*)/);
    if (!subMatch) continue;
    const sub = subMatch[1];
    const flags = [...cmd.matchAll(/--([a-z0-9-]+)/g)].map((m) => m[1]);
    if (!flags.length) continue;

    const known = usageFlags.get(sub);
    if (!known) {
      missingSub.add(sub);
      continue;
    }
    for (const f of flags) {
      checked.push(`${sub} --${f}`);
      if (known.has(f) || globalFlags.has(f)) continue;
      problems.push({ doc: rel, line: no, sub, flag: `--${f}`, cmd: cmd.trim() });
    }
  }

  // 行内 code 也是声明（同一套校验，标 inline 便于报错时区分）
  for (const { no, text } of inlineCxa(md)) {
    // 只认真正以 cxa 开头的命令行（注释/占位行跳过）
    const cmd = text.replace(/^\s*\$?\s*/, '');
    if (!/^cxa\s/.test(cmd)) continue;
    if (cmd.includes('<') && !/--[a-z]/i.test(cmd)) continue;
    const subMatch = cmd.match(/^cxa\s+([a-z][a-z0-9-]*)/);
    if (!subMatch) continue;
    const sub = subMatch[1];
    const flags = [...cmd.matchAll(/--([a-z0-9-]+)/g)].map((m) => m[1]);
    if (!flags.length) continue;
  
    const known = usageFlags.get(sub);
    if (!known) {
      missingSub.add(sub);
      continue;
    }
    for (const f of flags) {
      checked.push(`${sub} --${f}`);
      if (known.has(f) || globalFlags.has(f)) continue;
      problems.push({ doc: rel, line: no, sub, flag: `--${f}`, cmd: cmd.trim() });
    }
  }
}

if (AS_JSON) {
  console.log(JSON.stringify({ ok: problems.length === 0, checked: checked.length, problems, unknownSubs: [...missingSub] }, null, 2));
} else {
  console.log(
    `扫了 ${checked.length} 个「子命令 + 参数」组合；全局参数 ${globalFlags.size} 个；子命令 USAGE ${usageFlags.size} 条`,
  );
  if (missingSub.size) console.log(`· 文档里出现但 USAGE 没有的子命令：${[...missingSub].join('、')}`);
  if (problems.length) {
    console.log(`\n✗ 文档用了不存在的参数 ${problems.length} 处：\n`);
    for (const p of problems) {
      console.log(`  ${p.doc}:${p.line}  cxa ${p.sub} ${p.flag}`);
      console.log(`    该子命令的 USAGE 里没有 ${p.flag}，全局参数表里也没有 → 用户照抄会报未知参数`);
    }
  } else {
    console.log('✓ 文档里用到的参数都真实存在（子命令 USAGE 或全局参数表）');
  }
}

verdict('doc-flags', problems.length === 0, `违例 ${problems.length} 处`);
process.exit(problems.length === 0 ? 0 : 1);
