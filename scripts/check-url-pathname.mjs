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

/**
 * 把**合法的** `fileURLToPath(...)` 调用（含配平的括号、可能跨行）整段抹成空白。
 *
 * 为什么不用「命中点附近出现过 fileURLToPath 就跳过」这种窗口豁免：第十五位评审实测
 *    const OK  = fileURLToPath(new URL('..', import.meta.url));
 *    const BAD = new URL('..', import.meta.url).pathname;      ← 一行之隔
 * 窗口豁免会让整份文件判 PASS —— 合法写法把违规写法遮住了。
 * 先把合法调用整体抹掉，剩下的 `.pathname` 就只可能来自真违规。
 */
function stripLegalCalls(src) {
  const out = src.split('');
  const KEY = 'fileURLToPath(';
  let i = src.indexOf(KEY);
  while (i !== -1) {
    let j = i + KEY.length;
    let depth = 1;
    while (j < src.length && depth > 0) {
      if (src[j] === '(') depth += 1;
      else if (src[j] === ')') depth -= 1;
      j += 1;
    }
    if (depth !== 0) break; // 括号不配平，放弃抹除（宁可让它按普通代码参与匹配）
    for (let k = i; k < j; k += 1) if (out[k] !== '\n') out[k] = ' ';
    i = src.indexOf(KEY, j);
  }
  return out.join('');
}

const files = SCAN_DIRS.flatMap((d) => walk(path.join(ROOT, d)));
const hits = [];
const SELF = path.basename(fileURLToPath(import.meta.url));

/**
 * 把注释抹成等长空白（保留换行与字符偏移），这样：
 *   ① 注释里出现的 `new URL(...).pathname` 不会误报；
 *   ② 行号还能按偏移算回来。
 */
function blankComments(src) {
  let out = '';
  let i = 0;
  const n = src.length;
  while (i < n) {
    const two = src.slice(i, i + 2);
    if (two === '//') {
      while (i < n && src[i] !== '\n') { out += ' '; i += 1; }
      continue;
    }
    if (two === '/*') {
      out += '  ';
      i += 2;
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) {
        out += src[i] === '\n' ? '\n' : ' ';
        i += 1;
      }
      if (i < n) { out += '  '; i += 2; }
      continue;
    }
    out += src[i];
    i += 1;
  }
  return out;
}

/**
 * 判据不能只按行看。
 *
 * 实测踩过（2026-12-02，本门自己的假绿）：写成
 *     const R = new URL('..', import.meta.url)
 *       .pathname.replace(...)
 * （URL 与 .pathname 分两行）时，逐行版判据判绿 —— 而它在 Windows 上照样 ENOENT。
 * 所以改成在**整份源码**上做正则：允许两者之间最多 80 个字符（跨行/跨括号）。
 */
const BAD = [
  { re: /new URL\([^)]{0,200}\)[\s\S]{0,80}?\.pathname/g, why: 'new URL(...) 取 .pathname' },
  { re: /import\.meta\.url[\s\S]{0,80}?\.pathname/g, why: 'import.meta.url 取 .pathname' },
];

for (const f of files) {
  // 不扫自己：本文件里必然出现这些字面量（判据文本本身）
  if (path.basename(f) === SELF) continue;
  const src = stripLegalCalls(blankComments(fs.readFileSync(f, 'utf8')));
  const found = new Set();
  for (const { re, why } of BAD) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(src)) !== null) {
      // 合法写法已经在 stripLegalCalls 里被抹成空白，走到这里的都是真违规。
      // （以前这里是「命中处前 120 字符内出现 fileURLToPath 就跳过」——
      //   第十五位评审实测：邻行写一句合法的 fileURLToPath(...) 就能把违规行遮住，
      //   门报 PASS(172 文件干净)。窗口式豁免不可靠，改成先把合法调用整体抹掉。）
      const line = src.slice(0, m.index).split('\n').length;
      const key = String(line); // 同一行被两个正则同时命中时只报一次，避免刷屏
      if (found.has(key)) continue;
      found.add(key);
      hits.push({
        file: path.relative(ROOT, f),
        line,
        why,
        code: src.slice(m.index, m.index + m[0].length).trim().replace(/\s+/g, ' ').slice(0, 120),
      });
    }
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
