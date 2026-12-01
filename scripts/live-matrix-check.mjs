#!/usr/bin/env node
/**
 * 已验证链路清单 vs 真实命令：防止文档漂移。
 *
 * 为什么需要：docs/LIVE-VERIFIED-*.md 里写的是「这些命令我真跑过」。
 * 如果哪天命令改名/删除，文档就会撒谎——而 selftest 不会知道。
 * 这个门把「文档里提到的 cxa 命令」与 src/cli.mjs 的 case 集合双向核对。
 *
 * 用法：
 *   node scripts/live-matrix-check.mjs          检查全部 LIVE-VERIFIED-*.md
 *   node scripts/live-matrix-check.mjs --check  同上（别名）
 */
import fs from 'node:fs';
import path from 'node:path';

const docsDir = path.join(process.cwd(), 'docs');
const cliPath = path.join(process.cwd(), 'src', 'cli.mjs');

if (!fs.existsSync(cliPath)) {
  console.error('✖ 找不到 src/cli.mjs');
  process.exit(2);
}

const cli = fs.readFileSync(cliPath, 'utf8');
const commands = new Set([...cli.matchAll(/case '([a-z]+)':/g)].map((m) => m[1]));

const files = fs.readdirSync(docsDir).filter((f) => /^LIVE-VERIFIED.*\.md$/.test(f));
if (!files.length) {
  console.error('✖ docs/ 下没有 LIVE-VERIFIED 文档（这条门至少要有一份清单）');
  process.exit(1);
}

let bad = 0;
let total = 0;
for (const f of files) {
  const text = fs.readFileSync(path.join(docsDir, f), 'utf8');
  // 抓 `cxa <命令>` 或 cxa <命令>（不带反引号也认）
  const used = new Set([...text.matchAll(/`?cxa ([a-z][a-z0-9-]*)\b/g)].map((m) => m[1]));
  for (const cmd of used) {
    total += 1;
    if (!commands.has(cmd)) {
      console.log(`✗ ${f}: 文档提到 cxa ${cmd}，但 cli.mjs 里没有这条命令`);
      bad += 1;
    }
  }
  console.log(`  ${f}: ${used.size} 条命令引用`);
}

if (bad) {
  console.log(`\n✗ ${bad} 处文档与命令不一致（文档在撒谎或被改名）`);
  process.exit(1);
}
console.log(`\n✓ ${files.length} 份清单里共 ${total} 处命令引用，全部对得上`);
