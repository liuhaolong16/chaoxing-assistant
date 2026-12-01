#!/usr/bin/env node
/**
 * 清理 dist 里堆积的旧构建产物（默认**只预览不删**）。
 *
 * 为什么需要：每次 build-launcher 都会留一个 ~33MB 的 setup 和一个 zip，
 * 本机实测 dist 已经到 **2829 MB / 38 个 setup 包**。这些是可重建产物，
 * 不该无限堆着，但**删产物仍需人点头**，所以默认 dry-run。
 *
 * 用法：
 *   node scripts/clean-dist.mjs                只列出会删什么、能腾多少（默认）
 *   node scripts/clean-dist.mjs --keep 2       保留最新 2 个版本（默认 2）
 *   node scripts/clean-dist.mjs --apply        真的删（需显式 --apply）
 */
import fs from 'node:fs';
import path from 'node:path';

const DIST = path.join(process.cwd(), 'dist');
if (!fs.existsSync(DIST)) {
  console.log('· 没有 dist 目录');
  process.exit(0);
}

const keepIdx = process.argv.indexOf('--keep');
const keep = keepIdx > 0 ? Number(process.argv[keepIdx + 1]) || 2 : 2;
const apply = process.argv.includes('--apply');

// 收集所有版本号（从 setup / zip 文件名里取）
const versions = new Map(); // version -> { files: [], mtime }
for (const f of fs.readdirSync(DIST)) {
  const m = /^cxstudy-(?:setup|launcher)-(\d+\.\d+\.\d+)\.(exe|zip)$/.exec(f);
  if (!m) continue;
  const v = m[1];
  const full = path.join(DIST, f);
  const st = fs.statSync(full);
  const cur = versions.get(v) || { files: [], mtime: 0, size: 0 };
  cur.files.push(full);
  cur.size += st.size;
  cur.mtime = Math.max(cur.mtime, st.mtimeMs);
  versions.set(v, cur);
}

const sorted = [...versions.entries()].sort((a, b) => b[1].mtime - a[1].mtime);
const keepSet = new Set(sorted.slice(0, keep).map(([v]) => v));
const drop = sorted.filter(([v]) => !keepSet.has(v));

const totalSize = [...versions.values()].reduce((n, x) => n + x.size, 0);
const dropSize = drop.reduce((n, [, x]) => n + x.size, 0);

console.log(`dist 里共 ${versions.size} 个版本，合计 ${(totalSize / 1024 / 1024).toFixed(0)} MB`);
console.log(`保留最新 ${keep} 个：${[...keepSet].join(', ') || '(无)'}`);
if (!drop.length) {
  console.log('· 没有需要清理的旧版本');
  process.exit(0);
}
console.log(`\n可清理 ${drop.length} 个版本，约 ${(dropSize / 1024 / 1024).toFixed(0)} MB：`);
for (const [v, x] of drop.slice(0, 10)) {
  console.log(`  ${v}  ${x.files.length} 个文件  ${(x.size / 1024 / 1024).toFixed(0)} MB`);
}
if (drop.length > 10) console.log(`  …还有 ${drop.length - 10} 个版本`);

// release 目录里只保留最新
const relDir = path.join(DIST, 'release');
if (fs.existsSync(relDir)) {
  const oldRel = fs.readdirSync(relDir).filter((d) => !keepSet.has(d));
  if (oldRel.length) {
    console.log(`\nrelease/ 下也可清理 ${oldRel.length} 个旧版本目录：${oldRel.join(', ')}`);
  }
}

if (!apply) {
  console.log('\n（这是预览。要真删：加 --apply）');
  process.exit(0);
}

let freed = 0;
for (const [, x] of drop) {
  for (const f of x.files) {
    try {
      fs.rmSync(f, { force: true });
      freed += 1;
    } catch (e) {
      console.log(`  ✖ 删不掉 ${path.basename(f)}: ${e.message}`);
    }
  }
}
if (fs.existsSync(relDir)) {
  for (const d of fs.readdirSync(relDir)) {
    if (keepSet.has(d)) continue;
    fs.rmSync(path.join(relDir, d), { recursive: true, force: true });
  }
}
console.log(`\n✓ 已删 ${freed} 个文件，释放约 ${(dropSize / 1024 / 1024).toFixed(0)} MB`);
