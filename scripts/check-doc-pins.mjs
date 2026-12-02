#!/usr/bin/env node
/**
 * 文档里「钉死的版本」必须等于 package.json 的版本。
 *
 * 为什么需要（第十二位评审的漏网证明）：
 *   把 README 的安装 pin 改成 `#v0.99.99`，`verify:all` 仍 20/20 全绿 ——
 *   20 道门里没有一步校验这件事。而它恰恰是每个用户照抄的**第一条命令**：
 *   pin 写 0.23.6，装出来就是 0.23.6，而 0.23.7 修的正是「学生以为 1x、平台记 2x」。
 *
 * 判什么：
 *   任何形如 `pkg#vX.Y.Z` / `github:owner/repo#vX.Y.Z` 的 pin，都必须等于当前版本。
 *   写成 `#main` / `#latest` 的不查（那不是钉死版本）。
 *
 * 判不了（读不到 package.json / 没有文档）算 FAIL，不算通过。
 *
 * 用法：node scripts/check-doc-pins.mjs [--json]
 * 退出码：0 一致 / 1 有漂移
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { verdict } from './lib/gate-verdict.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const AS_JSON = process.argv.includes('--json');

const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;

/** 要扫的文件：能被人照抄命令的文档 + 技能说明。 */
const CANDIDATES = [
  'README.md',
  'INSTALL.md',
  'QUICKSTART.md',
  'README-FIRST.txt',
  'AGENTS.md',
  'llms.txt',
];

const inDocs = fs
  .readdirSync(path.join(ROOT, 'docs'))
  .filter((f) => f.endsWith('.md'))
  .map((f) => path.join('docs', f));

const files = [...CANDIDATES, ...inDocs].filter((f) => fs.existsSync(path.join(ROOT, f)));

// `github:owner/repo#v1.2.3` 或 `pkg#v1.2.3`
const PIN = /#v(\d+\.\d+\.\d+)/g;

const drifts = [];
let scanned = 0;
for (const f of files) {
  const text = fs.readFileSync(path.join(ROOT, f), 'utf8');
  scanned += 1;
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    PIN.lastIndex = 0;
    let m;
    while ((m = PIN.exec(lines[i])) !== null) {
      if (m[1] !== version) {
        drifts.push({ file: f, line: i + 1, pinned: m[1], raw: lines[i].trim().slice(0, 120) });
      }
    }
  }
}

const ok = drifts.length === 0 && scanned > 0;

if (AS_JSON) {
  console.log(JSON.stringify({ version, scanned, drifts }, null, 2));
} else if (ok) {
  console.log(`✓ 文档里钉死的版本都是 ${version}（扫了 ${scanned} 个文件）`);
} else if (!scanned) {
  console.log('✗ 一个候选文档都没读到 —— 判不了，按失败算');
} else {
  console.log(`✗ 文档里钉死的版本与 package.json（${version}）不一致 ${drifts.length} 处：`);
  for (const d of drifts) console.log(`  ${d.file}:${d.line}  写的是 v${d.pinned}  — ${d.raw}`);
  console.log(`  改法：把 #v${drifts[0].pinned} 改成 #v${version}（用户照抄的第一条命令，装错版本就是装错产品）`);
}

verdict('doc-pins', ok, ok ? `都是 ${version}` : `${drifts.length} 处漂移`);
process.exit(ok ? 0 : 1);
