#!/usr/bin/env node
/**
 * 路径解码门：**不许用 `new URL(...).pathname` 当本地路径**。
 *
 * 为什么需要（2026-12-02 实测）：
 *   本机仓库放在一个**含空格且含中文**的目录下，
 *   `check-release-ref.mjs` 里写了
 *       const ROOT = new URL('..', import.meta.url).pathname.replace(...)
 *   → ROOT 变成 `D:\deep%20...%E5%B7%A5...`（百分号编码没解），
 *   读 package.json 直接 ENOENT。这条在纯 ASCII 路径下**永远不会暴露**，
 *   所以它一路活到了发布之后。
 *
 * 同类还有两处历史注释（make-offline-zip / scan-secrets）都在提醒这件事 ——
 * 说明这个坑被踩过多次。加门比加注释可靠：注释不会红。
 *
 * 正确写法：`fileURLToPath(new URL('..', import.meta.url))`。
 *
 * 判据：扫 scripts/ src/ mcp/ 下所有 .mjs，凡是**非注释行**里出现 `.pathname` 且同一行
 * 既没有 fileURLToPath 也没有 `new URL(...).pathname` 的豁免注释 → 判红。
 * 空扫描（一个文件都没读到）算失败，不算通过。
 *
 * 用法：node scripts/check-url-pathname.mjs [--json]
 * 退出码：0 干净 / 1 有违规
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { verdict } from './lib/gate-verdict.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const AS_JSON = process.argv.includes('--json');
const SCAN_DIRS = ['scripts', 'src', 'mcp'];

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === 'node_modules') continue;
      walk(p, out);
    } else if (e.name.endsWith('.mjs')) {
      out.push(p);
    }
  }
  return out;
}

const files = SCAN_DIRS.flatMap((d) => walk(path.join(ROOT, d)));
const hits = [];
const SELF = path.basename(fileURLToPath(import.meta.url));

for (const f of files) {
  // 不扫自己：本文件里必然出现 '.pathname' 这个字面量（判据文本本身）
  if (path.basename(f) === SELF) continue;
  const lines = fs.readFileSync(f, 'utf8').split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i];
    const t = raw.trim();
    // 跳过注释行（含 JSDoc 的 ` * ` 行）——本门管的是代码，不是说明文字
    if (t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')) continue;
    if (!t.includes('.pathname')) continue;
    // 只有「把一个 URL 对象直接当路径用」才算违规：
    // 必须是同一行里既构造了 URL（new URL( 或 import.meta.url）又在取 .pathname。
    if (!t.includes('new URL(') && !t.includes('import.meta.url')) continue;
    // 同一行已经在用 fileURLToPath 的，属于合法用法
    if (t.includes('fileURLToPath')) continue;
    hits.push({ file: path.relative(ROOT, f), line: i + 1, code: t.slice(0, 120) });
  }
}

const ok = hits.length === 0 && files.length > 0;

if (AS_JSON) {
  console.log(JSON.stringify({ scanned: files.length, hits }, null, 2));
} else if (ok) {
  console.log(`✓ 没有把 URL.pathname 当本地路径用（扫了 ${files.length} 个 .mjs）`);
} else if (!files.length) {
  console.log('✗ 一个 .mjs 都没扫到 —— 判不了，按失败算');
} else {
  console.log(`✗ 有 ${hits.length} 处把 URL.pathname 当本地路径（路径含空格/中文时会 ENOENT）：`);
  for (const h of hits) console.log(`  ${h.file}:${h.line}  ${h.code}`);
  console.log("  改法：用 fileURLToPath(new URL('..', import.meta.url))");
}

verdict('url-pathname', ok, ok ? `${files.length} 个文件干净` : `${hits.length} 处违规`);
process.exit(ok ? 0 : 1);
