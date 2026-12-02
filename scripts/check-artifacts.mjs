#!/usr/bin/env node
/**
 * 发版产物新鲜度门（供 release-preflight 调用，不进日常 verify-all）。
 *
 * 为什么：版本号字符串一致 != 代码一致。0.23.7 曾出现 setup.exe 停在 15:19、
 * 源码 HEAD 已到 15:52，两者同叫 0.23.7；SHA256SUMS 全对也没用，它只证明
 * 「发布目录自洽」，不证明「发布目录 == 当前源码」。
 * CI 不产出安装包，所以这条判据只在**发版前**跑，不放进日常全链。
 *
 * 判据：
 *   1. 含代码/装载说明的产物，mtime >= 最近一次「影响分发内容」的提交时间；
 *   2. SHA256SUMS.txt 每项都存在且哈希相符（自己算，不依赖外部 sha256sum）；
 *   3. 静态法务文件只查存在 + 哈希，不要求 mtime。
 *
 * 判不了（git 取不到 / 文件缺失 / 校验表格式错）一律 FAIL。
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const OWN_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT_IDX = process.argv.indexOf('--root');
const ROOT = ROOT_IDX >= 0 ? path.resolve(process.argv[ROOT_IDX + 1]) : path.resolve(OWN_DIR, '..');
const AS_JSON = process.argv.includes('--json');

const checks = [];
const add = (name, ok, detail) => checks.push({ name, ok, detail });

// 只跟踪**会被打进分发包**的路径。scripts/ 下大量 check-*/verify-* 是开发期门，
// 它们的提交不该让 35MB 安装包凭空「过期」。
const RUNTIME_PATHS = [
  'src', 'mcp', 'package.json', 'manifest.json', 'AGENT-CONTRACT.md',
  'scripts/pack-release.mjs', 'scripts/build-launcher.mjs', 'scripts/make-offline-zip.mjs',
  'scripts/install-remind.mjs', 'scripts/setup.mjs', 'scripts/uninstall.mjs',
  'docs/AI-START-HERE.md', 'docs/AI-安装引导.md', 'docs/PUSH-GUIDE.md',
  'LICENSE', 'COMMERCIAL.md', 'NOTICE.md',
];

function lastRuntimeCommit() {
  try {
    const out = execFileSync(
      'git',
      ['log', '-1', '--format=%H%x09%ct', '--', ...RUNTIME_PATHS],
      { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    ).trim();
    const [hash, ts] = out.split('\t');
    if (!hash || !Number(ts)) return null;
    return { hash: hash.slice(0, 7), ms: Number(ts) * 1000, iso: new Date(Number(ts) * 1000).toISOString() };
  } catch {
    return null;
  }
}

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function parseSums(file) {
  const items = [];
  const bad = [];
  for (const raw of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const m = line.match(/^([0-9a-fA-F]{64})\s+\*?(.+?)\s*$/);
    if (!m) { bad.push(line); continue; }
    const rel = m[2].replace(/\\/g, '/');
    // 校验表是不可信输入：拒绝绝对路径与 .. 穿越
    if (rel.startsWith('/') || /^[A-Za-z]:/.test(rel) || rel.split('/').includes('..')) {
      bad.push(line);
      continue;
    }
    items.push({ hash: m[1].toLowerCase(), rel });
  }
  return { items, bad };
}

function fmtAgo(ms, base) {
  const sec = Math.max(0, Math.round((base - ms) / 1000));
  return sec < 60 ? `${sec} 秒` : `${Math.round(sec / 60)} 分钟`;
}

let version = null;
try {
  version = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
} catch {
  // 读不到留 null，下面统一按 FAIL 报
}
add('读取版本号', Boolean(version), version ? `当前版本 ${version}` : 'package.json 读不到或不是合法 JSON');

const releaseDir = version ? path.join(ROOT, 'dist', 'release', version) : null;
const sumsFile = releaseDir ? path.join(releaseDir, 'SHA256SUMS.txt') : null;

// 含代码 / 装载说明，必须随分发内容变更重建；法务静态文件不在此列
const FRESH = version ? [
  `dist/cxstudy-setup-${version}.exe`,
  `dist/cxstudy-launcher-${version}.zip`,
  `dist/release/${version}/chaoxing-assistant-${version}-offline.zip`,
  `dist/release/${version}/chaoxing-assistant-${version}-windows.zip`,
  `dist/release/${version}/INSTALL.md`,
  `dist/release/${version}/SHA256SUMS.txt`,
] : [];

let sums = { items: [], bad: [] };
if (sumsFile && fs.existsSync(sumsFile)) {
  try {
    sums = parseSums(sumsFile);
    add('SHA256SUMS 格式', sums.bad.length === 0 && sums.items.length > 0,
      sums.bad.length ? `${sums.bad.length} 行无法解析或含越界路径：${sums.bad[0]}` : `${sums.items.length} 项可解析`);
  } catch (e) {
    add('SHA256SUMS 格式', false, `读不到校验表：${e.message}`);
  }
} else {
  add('SHA256SUMS 格式', false, `校验表不存在：${sumsFile || '(版本未知)'}`);
}

let shaOk = 0;
const shaBad = [];
for (const it of sums.items) {
  const abs = path.join(releaseDir, it.rel);
  try {
    if (sha256(abs) === it.hash) shaOk += 1;
    else shaBad.push(`${it.rel} 哈希不符`);
  } catch {
    shaBad.push(`${it.rel} 文件缺失或读不到`);
  }
}
if (sums.items.length) {
  add('发布目录 SHA256', shaBad.length === 0,
    shaBad.length ? `${shaOk}/${sums.items.length} 对上；${shaBad.slice(0, 3).join('；')}` : `${shaOk}/${sums.items.length} 全部对上`);
}

// --after-ms 供负控 / CI 指定「必须晚于某个时间点」；不传则取 git 里最近一次分发内容提交
const AFTER_IDX = process.argv.indexOf('--after-ms');
const afterOverride = AFTER_IDX >= 0 ? Number(process.argv[AFTER_IDX + 1]) : NaN;
const commit = Number.isFinite(afterOverride) && afterOverride > 0
  ? { hash: '(人工基准)', ms: afterOverride, iso: new Date(afterOverride).toISOString() }
  : lastRuntimeCommit();
add('定位最近一次分发内容提交', Boolean(commit),
  commit ? `${commit.hash} @ ${commit.iso}` : 'git 取不到提交时间（可能不是仓库）');

const stale = [];
const missing = [];
const freshOk = [];
for (const rel of FRESH) {
  try {
    const st = fs.statSync(path.join(ROOT, rel));
    if (commit && st.mtimeMs < commit.ms) stale.push(`${rel}（早 ${fmtAgo(st.mtimeMs, commit.ms)}）`);
    else freshOk.push(rel);
  } catch {
    missing.push(rel);
  }
}
if (version) {
  add('产物齐全', missing.length === 0,
    missing.length ? `缺 ${missing.length} 项：${missing.slice(0, 3).join('、')}` : `${FRESH.length}/${FRESH.length} 项都在`);
  add('产物不早于分发内容提交', stale.length === 0 && Boolean(commit),
    stale.length
      ? `${stale.length}/${FRESH.length} 项过期：${stale.slice(0, 3).join('；')} —— 按 HANDOFF §6.2 重建全部产物`
      : `${freshOk.length} 项均不早于 ${commit ? commit.hash : '?'}`);
}

const failed = checks.filter((c) => !c.ok);
const ok = failed.length === 0;
const summary = ok
  ? `产物与源码同树：${shaOk}/${sums.items.length} 项 SHA 对上，${freshOk.length} 项不早于 ${commit.hash}`
  : `${failed.length} 项未过：${failed.map((c) => c.name).join('、')}；SHA ${shaOk}/${sums.items.length}，过期 ${stale.length} 项`;

if (AS_JSON) {
  // 失败时也必须输出合法 JSON，供 release-preflight 解析
  console.log(JSON.stringify({ ok, version, lastRuntimeCommit: commit, shaOk, shaTotal: sums.items.length, stale, missing, checks, summary }, null, 2));
} else {
  console.log(`# 发版产物新鲜度 · ${version || '(未知版本)'}\n`);
  for (const c of checks) console.log(`${c.ok ? '✓' : '✗'} ${c.name}  — ${c.detail}`);
  if (stale.length || missing.length) {
    console.log('\n## 重建（先停 Launcher，旧产物移到备份目录，不要删）\n');
    console.log('  node scripts\\build-launcher.mjs');
    console.log('  node scripts\\make-offline-zip.mjs');
    console.log('  node scripts\\pack-release.mjs');
    console.log('  node scripts\\pack-release.mjs --check');
  }
  console.log(`\n${ok ? '✓' : '✗'} ${summary}`);
}

process.exit(ok ? 0 : 1);
