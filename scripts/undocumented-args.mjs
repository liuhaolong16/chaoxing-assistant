#!/usr/bin/env node
/**
 * 参数必须有人看得到：每个 CLI 参数至少要在「解析处之外」出现一次。
 *
 * 为什么：`--test-seconds`（播 N 秒就停）存在很久，但从没写进任何文档，
 * 连写它的人（本项目的 Agent）都忘了它——于是差点重新实现一遍。
 * **能力存在但没人知道，等于不存在。**
 *
 * 判据：对每个 arg/has/num('x')，统计 `--x` / `'x'` / `"x"` 在 src/cli.mjs 里的总出现次数。
 * 只出现 1 次 = 只在解析处用过，从来没在任何给人看的文本（USAGE、log 用法、报错提示）里出现 → 红。
 *
 * 这个判据是启发式（不管文案写得好不好），但它能拦住「加了参数忘了写说明」这一类。
 */
import fs from 'node:fs';
import path from 'node:path';

const cliPath = path.join(process.cwd(), 'src', 'cli.mjs');
if (!fs.existsSync(cliPath)) {
  console.error('✖ 找不到 src/cli.mjs');
  process.exit(2);
}
const cli = fs.readFileSync(cliPath, 'utf8');

const names = new Set();
for (const m of cli.matchAll(/\b(?:arg|has|num)\(\s*'([a-z][a-z0-9-]*)'/g)) names.add(m[1]);

if (names.size < 10) {
  console.error(`✖ 只扫到 ${names.size} 个参数，明显不对（正则或文件被改坏了）`);
  process.exit(1);
}

const hidden = [];
for (const n of names) {
  const re = new RegExp(`--${n}\\b|'${n}'|"${n}"`, 'g');
  const count = (cli.match(re) || []).length;
  if (count <= 1) hidden.push(n);
}

if (hidden.length) {
  console.error(`✗ ${hidden.length} 个参数只在解析处出现，从没写进任何说明：`);
  for (const n of hidden) console.error(`   --${n}`);
  console.error('\n✗ 能力存在但没人知道，等于不存在。把它们写进 USAGE（说清干什么 + 什么时候用）。');
  process.exit(1);
}

console.log(`✓ ${names.size} 个 CLI 参数全部有说明（没有「只在解析处出现」的）`);
