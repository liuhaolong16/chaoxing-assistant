#!/usr/bin/env node
/**
 * 一页快照的版本必须等于 package.json —— 防止「人读的那页」写错版本而没人发现。
 *
 * 为什么需要：docs/STATUS-SNAPSHOT.md 自称「一页看全」，第一行就写版本号。
 * 我加它当天版本是 0.22.39，几轮后到 0.22.42，页面还写着旧版本——
 * **人看的那页最容易过期，而且任何门都不管它**。
 *
 * 判据：
 *   1. 文件存在且非空
 *   2. 里面出现 `版本 **X.Y.Z**`，且 X.Y.Z == package.json.version
 *   3. 里面引用的 release 目录版本也必须一致
 *   4. 自检条数 / MCP 工具数 若出现，必须与真实值一致（可选：只查版本与 release）
 */
import fs from 'node:fs';
import path from 'node:path';

const doc = path.join(process.cwd(), 'docs', 'STATUS-SNAPSHOT.md');
if (!fs.existsSync(doc)) {
  console.error('✖ 没有 docs/STATUS-SNAPSHOT.md（一页快照不该被删）');
  process.exit(1);
}
const text = fs.readFileSync(doc, 'utf8');
if (!text.trim()) {
  console.error('✖ docs/STATUS-SNAPSHOT.md 是空的');
  process.exit(1);
}

const version = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8')).version;

// 「版本 **X.Y.Z**」
const m = /版本\s*\*\*(\d+\.\d+\.\d+)\*\*/.exec(text);
if (!m) {
  console.error('✖ 一页快照里找不到 `版本 **X.Y.Z**` —— 判不了，按失败处理');
  process.exit(1);
}
const docVersion = m[1];

// release 路径里的版本
const rel = [...text.matchAll(/dist[\\/]release[\\/](\d+\.\d+\.\d+)/g)].map((x) => x[1]);

const problems = [];
if (docVersion !== version) {
  problems.push(`快照写版本 ${docVersion}，package.json 是 ${version}`);
}
for (const v of new Set(rel)) {
  if (v !== version) problems.push(`快照引用 release/${v}，当前版本是 ${version}`);
}

if (problems.length) {
  for (const p of problems) console.error('✗ ' + p);
  console.error('\n✗ 一页快照过期（人看的那页最容易撒谎）');
  process.exit(1);
}

console.log(`✓ 一页快照版本一致（${version}）`);
