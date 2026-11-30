#!/usr/bin/env node
/**
 * 版本号唯一的改动入口。
 *
 * 为什么需要它：版本号散在三个地方——`package.json`、`manifest.json`、`AGENT-CONTRACT.md` 的三元组。
 * 手改必然漏一处，漏了以后「包是 0.15.2、契约还写 0.15.0」这种漂移没人看得出来（它不影响任何测试）。
 *
 * 用法：
 *   node scripts/bump-version.mjs --check         只核对，三处不一致就退出码 1（可直接进 CI / 自检）
 *   node scripts/bump-version.mjs patch           0.15.2 → 0.15.3（修 bug、改文案、改行为）
 *   node scripts/bump-version.mjs minor           0.15.2 → 0.16.0（加命令 / 加能力）
 *   node scripts/bump-version.mjs major           0.15.2 → 1.0.0
 *   node scripts/bump-version.mjs 0.20.0          直接指定
 *   node scripts/bump-version.mjs patch --dry-run 只打印会改成什么，不写盘
 *
 * 纪律：改完必须重新读盘核对（不信内存里的值），不一致就报错退出。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PKG = path.join(ROOT, 'package.json');
const MANIFEST = path.join(ROOT, 'manifest.json');
const CONTRACT = path.join(ROOT, 'AGENT-CONTRACT.md');

const read = (p) => fs.readFileSync(p, 'utf8');

/** 从三处源头各读一个版本号；读不到就是 null（不是空串冒充） */
export function readVersions() {
  const pkg = JSON.parse(read(PKG));
  const man = JSON.parse(read(MANIFEST));
  const contract = read(CONTRACT);
  const m = contract.match(/pkgVersion\s+([0-9]+\.[0-9]+\.[0-9]+)/);
  return {
    package: pkg.version ?? null,
    manifest: man.pkgVersion ?? null,
    contract: m ? m[1] : null,
  };
}

/** 三处是否一致；返回 {ok, versions, drift[]} */
export function checkVersions(v = readVersions()) {
  const vals = Object.values(v);
  const uniq = [...new Set(vals)];
  const ok = vals.every((x) => typeof x === 'string' && x.length > 0) && uniq.length === 1;
  return { ok, versions: v, drift: ok ? [] : Object.entries(v).filter(([, x]) => x !== uniq[0]) };
}

/** '1.2.3' + 'patch' → '1.2.4' */
export function bumpSemver(version, kind) {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(version || ''));
  if (!m) throw new Error(`版本号不是 x.y.z 形式: ${version}`);
  let [major, minor, patch] = m.slice(1).map(Number);
  if (kind === 'patch') patch += 1;
  else if (kind === 'minor') {
    minor += 1;
    patch = 0;
  } else if (kind === 'major') {
    major += 1;
    minor = 0;
    patch = 0;
  } else if (/^\d+\.\d+\.\d+$/.test(kind)) return kind;
  else throw new Error(`不认识的版本类型: ${kind}（用 patch / minor / major / x.y.z）`);
  return `${major}.${minor}.${patch}`;
}

/** 把三个文件里的版本号改成 next；返回每个文件是否真的改了 */
export function applyVersion(next) {
  const before = readVersions();
  const changed = {};

  // package.json：只替换 version 字段，保留其余格式
  let pkg = read(PKG);
  const pkgNext = pkg.replace(/("version"\s*:\s*")[^"]+(")/, `$1${next}$2`);
  changed.package = pkgNext !== pkg;
  if (changed.package) fs.writeFileSync(PKG, pkgNext, 'utf8');

  // manifest.json：pkgVersion
  let man = read(MANIFEST);
  const manNext = man.replace(/("pkgVersion"\s*:\s*")[^"]+(")/, `$1${next}$2`);
  changed.manifest = manNext !== man;
  if (changed.manifest) fs.writeFileSync(MANIFEST, manNext, 'utf8');

  // AGENT-CONTRACT.md：三元组里的 pkgVersion 行
  let con = read(CONTRACT);
  const conNext = con.replace(/(pkgVersion\s+)[0-9]+\.[0-9]+\.[0-9]+/, `$1${next}`);
  changed.contract = conNext !== con;
  if (changed.contract) fs.writeFileSync(CONTRACT, conNext, 'utf8');

  return { before, changed };
}

function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const mode = args.find((a) => !a.startsWith('--')) || '--check';

  if (mode === '--check') {
    const r = checkVersions();
    if (r.ok) {
      console.log(`✓ 版本一致: ${Object.values(r.versions)[0]}（package / manifest / contract）`);
      return 0;
    }
    console.error('✖ 版本不一致:');
    for (const [k, v] of Object.entries(r.versions)) console.error(`   ${k}: ${v ?? '(读不到)'}`);
    console.error('修法: node scripts/bump-version.mjs <patch|minor|major|x.y.z>');
    return 1;
  }

  const cur = checkVersions();
  if (!cur.ok) {
    // 已经漂移就先拦住：在漂移状态下 bump 会把三处改成同一个新值，等于掩盖了历史不一致
    console.error('✖ 三处版本已经不一致，先修好再 bump:');
    for (const [k, v] of Object.entries(cur.versions)) console.error(`   ${k}: ${v ?? '(读不到)'}`);
    return 1;
  }

  const from = Object.values(cur.versions)[0];
  const next = bumpSemver(from, mode);
  if (next === from) {
    console.error(`✖ 目标版本与当前相同（${from}），没有可改的`);
    return 1;
  }

  if (dryRun) {
    console.log(`（dry-run）${from} → ${next}；会改 package.json / manifest.json / AGENT-CONTRACT.md`);
    return 0;
  }

  const { changed } = applyVersion(next);
  // 不信内存：重新读盘核对
  const after = checkVersions();
  if (!after.ok || Object.values(after.versions)[0] !== next) {
    console.error('✖ 写盘后核对失败:');
    for (const [k, v] of Object.entries(after.versions)) console.error(`   ${k}: ${v ?? '(读不到)'}`);
    return 1;
  }
  console.log(`✓ ${from} → ${next}`);
  for (const [k, v] of Object.entries(changed)) console.log(`   ${k}: ${v ? '已改' : '未变（本来就一致？）'}`);
  console.log('   下一步: node scripts/selftest.mjs');
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(main());
}
