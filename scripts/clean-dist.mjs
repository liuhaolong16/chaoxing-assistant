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
  console.log('\n（这是预览。要真删：加 --apply；要归档到别的盘：加 --archive <目录>）');
  process.exit(0);
}

// --archive <目录>：不删，**跨卷归档**（copy → 校验大小 → 删源）。
// 为什么需要这条：旧版本的包**无法精确重建**（要 checkout 旧 commit），所以它们有档案价值；
// 但 D 盘被 2.5GB 旧包占着也是浪费。归档比删除安全，比留着省地方。
const archIdx = process.argv.indexOf('--archive');
if (archIdx > 0) {
  const dest = process.argv[archIdx + 1];
  if (!dest) {
    console.error('✖ --archive 后面要给目录');
    process.exit(1);
  }
  if (path.resolve(dest).toUpperCase().startsWith(DIST.toUpperCase())) {
    console.error('✖ 归档目标不能在 dist 里面（那不是归档，是搬家）');
    process.exit(1);
  }
  fs.mkdirSync(dest, { recursive: true });
  let moved = 0;
  let movedBytes = 0;
  const bad = [];
  for (const [v, x] of drop) {
    const vDir = path.join(dest, v);
    fs.mkdirSync(vDir, { recursive: true });
    for (const f of x.files) {
      const to = path.join(vDir, path.basename(f));
      try {
        const sizeBefore = fs.statSync(f).size;
        fs.copyFileSync(f, to);
        const sizeAfter = fs.statSync(to).size;
        if (sizeAfter !== sizeBefore) {
          bad.push(`${path.basename(f)}（大小不符 ${sizeBefore}→${sizeAfter}）`);
          continue;
        }
        fs.rmSync(f, { force: true });
        moved += 1;
        movedBytes += sizeAfter;
      } catch (e) {
        bad.push(`${path.basename(f)}：${e.message}`);
      }
    }
  }
  // release/ 下的旧目录按版本一并搬（保留内部结构）
  if (fs.existsSync(relDir)) {
    for (const d of fs.readdirSync(relDir)) {
      if (keepSet.has(d)) continue;
      const from = path.join(relDir, d);
      const to = path.join(dest, `${d}-release`);
      try {
        fs.cpSync(from, to, { recursive: true });
        fs.rmSync(from, { recursive: true, force: true });
        moved += 1;
      } catch (e) {
        bad.push(`release/${d}：${e.message}`);
      }
    }
  }
  console.log(`\n✓ 已归档 ${moved} 项到 ${dest}（约 ${(movedBytes / 1024 / 1024).toFixed(0)} MB）`);
  if (bad.length) {
    console.log(`⚠ 有 ${bad.length} 项没搬成功（源文件保留，不丢）：`);
    for (const b of bad.slice(0, 5)) console.log(`   ${b}`);
  }
  console.log('（校验方式：比对了复制前后的大小；不一致的不删源文件）');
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
