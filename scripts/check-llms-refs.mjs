#!/usr/bin/env node
/**
 * `llms.txt` 是**给 AI 客户端的唯一索引页**：它说「去读哪个文件」，AI 就去读。
 * 所以它里面的路径一旦写错，后果不是"排版难看"，而是**接进来的 AI 直接撞空**。
 *
 * 实测（2026-12-02）：llms.txt 指向 4 个根本不存在的文档 ——
 *   docs/功能清单.md / docs/排障.md / docs/架构说明.md / docs/宿主适配.md
 * （仓库里实际叫 FEATURE-MATRIX / TROUBLESHOOTING / ARCHITECTURE / LOCAL-BROWSER-POLICY）。
 * 同时它把 ARCHITECTURE / API / AI-CLIENT-INTEGRATION 标成「仓库内，包里不带」，
 * 而这三份**恰恰在 npm 包内**（见 scripts/lib/ship-docs.mjs）。
 *
 * 为什么一直没被发现：`check-links.mjs` 只查 Markdown 链接 `[x](y)`，
 * 而这四份是用**反引号**写的路径 —— 反引号里的路径从来没被任何门检查过。
 *
 * 本脚本查两件事：
 *   1. llms.txt 里每个反引号路径都真实存在（按仓库根解析，也认 toolkit/ 下的）
 *   2. 标了「包内」的那一行，引用的 docs/*.md 必须在 SHIP_DOCS 白名单里
 *      （「包内」是对用户的承诺，不能凭印象写）
 *
 * 只读 llms.txt，不改任何文件。用法：node scripts/check-llms-refs.mjs [--json]
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { SHIP_DOCS } from './lib/ship-docs.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const AS_JSON = process.argv.includes('--json');

const text = fs.readFileSync(path.join(ROOT, 'llms.txt'), 'utf8');
const lines = text.split(/\r?\n/);

/** 从一行里取出「看起来是文件路径」的反引号片段 */
function pathTokens(line) {
  const out = [];
  for (const m of line.matchAll(/`([^`]+)`/g)) {
    const raw = m[1].trim();
    // 只要「像文件」的：带 / 的、或以常见扩展名结尾的
    if (!/^[\w./\u4e00-\u9fa5-]+$/.test(raw)) continue;
    if (!(raw.includes('/') || /\.(?:md|json|txt|mjs)$/.test(raw))) continue;
    // 命令、URL、占位符不算
    if (/^(?:npm|node|npx|git|cxa|gh)\b/.test(raw) || raw.includes('<') || raw.includes('*')) continue;
    // 运行时目录（.captcha-tmp/ 这种）本来就不该存在，不算「指向错」
    if (raw.startsWith('.')) continue;
    out.push(raw);
  }
  return out;
}

/**
 * 解析一个引用。llms.txt 里三种写法都合法：
 *   - 相对仓库根：docs/API.md、scripts/selftest.mjs
 *   - 只说文件名：SKILL.md（实际在 dsh/skills/cxstudy/）、AUTO-INSTALL.md（实际在 docs/）
 *   - 安装后的目录概念：toolkit/（用户的包解压后就是这个名字，仓库里当然没有）
 * 所以按「候选目录清单」逐个试，全不中才算指向错。
 */
const SEARCH_DIRS = ['', 'docs/', 'dsh/skills/cxstudy/', 'scripts/', 'mcp/', 'src/', 'extension/'];
function resolveRef(raw) {
  if (raw === 'toolkit/' || raw === 'toolkit') return { kind: 'concept', hit: 'toolkit/' };
  const p = raw.replace(/\/+$/, '');
  for (const d of SEARCH_DIRS) {
    const full = path.join(ROOT, d, p);
    if (fs.existsSync(full)) return { kind: 'file', hit: path.relative(ROOT, full).replace(/\\/g, '/') };
  }
  return { kind: 'missing', hit: null };
}

const problems = [];
const seen = new Set();
const shippedClaims = []; // 「包内」声明，第二层要拿 npm 包实际文件清单核
let packEvidence = '';
let checked = 0;

for (const [i, line] of lines.entries()) {
  const tokens = pathTokens(line);
  if (!tokens.length) continue;
  const claimsShipped = line.includes('包内') && !line.includes('包里不带');

  for (const t of tokens) {
    checked += 1;
    seen.add(t);
    const r = resolveRef(t);
    if (r.kind === 'concept') continue;
    if (r.kind === 'missing') {
      problems.push(`llms.txt:${i + 1} 指向不存在的路径「${t}」`);
      continue;
    }
    // 「包内」是对用户的承诺：引用的 docs/*.md 必须在 npm 包白名单里
    if (claimsShipped && /^docs\/.+\.md$/.test(r.hit) && !SHIP_DOCS.includes(r.hit)) {
      problems.push(`llms.txt:${i + 1} 说「包内」，但「${r.hit}」不在 npm 包白名单里（见 scripts/lib/ship-docs.mjs）`);
    }
    if (claimsShipped) shippedClaims.push({ line: i + 1, token: t, hit: r.hit });
  }
}

/**
 * 「包内」的**真证据**：跑一次 `npm pack --dry-run --json`，拿用户实际下载到的文件清单，
 * 逐个核对这些声明。
 *
 * 为什么非要多这一层：白名单（SHIP_DOCS）与 package.json 的 `files` 是两份手写清单，
 * 它们一致 ≠ 包里真有这个文件 —— 2026-12-02 外部评审的原话是「门与被检对象同源，
 * 绿的是内部一致，不是对外正确」。所以这里不信任何清单，只信 tarball 里实际有什么。
 */
function realPackFileList() {
  // 用与仓库一致的 npm（Node 自带的那份），避免 `spawnSync('npm')` 在 Windows 上拿不到
  const candidates = [
    path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    path.join(path.dirname(process.execPath), '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  ];
  const npmCli = candidates.find((p) => fs.existsSync(p));
  if (!npmCli) throw new Error('找不到 npm-cli.js（不猜路径）');
  const r = spawnSync(process.execPath, [npmCli, 'pack', '--dry-run', '--json', '--ignore-scripts'], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 120000,
  });
  if (r.status !== 0) throw new Error(`npm pack --dry-run 失败（exit ${r.status}）：${(r.stderr || r.stdout || '').slice(-300)}`);
  const json = JSON.parse(r.stdout);
  const entry = Array.isArray(json) ? json[0] : json;
  const files = (entry.files || []).map((f) => String(f.path).replace(/\\/g, '/'));
  if (!files.length) throw new Error('npm pack 返回的文件清单是空的（空清单不能当成「都对」）');
  return new Set(files);
}

// ---- 第二层：「包内」的声明，拿 tarball 里实际有的文件当期望值 ----
if (shippedClaims.length) {
  let packSet;
  try {
    packSet = realPackFileList();
  } catch (e) {
    // 判不了就显形 —— 不能因为「白名单说它在」就当通过
    problems.push(`「包内」声明共 ${shippedClaims.length} 条，但拿不到 npm 包文件清单，无法验证：${e.message}`);
    shippedClaims.length = 0;
  }
  if (packSet) {
    let verified = 0;
    for (const c of shippedClaims) {
      if (packSet.has(c.hit)) verified += 1;
      else problems.push(`llms.txt:${c.line} 说「${c.token}」是包内，但 npm 包里没有这个文件`);
    }
    packEvidence = `${verified}/${shippedClaims.length} 条已用 npm pack 实际清单核对（tarball 共 ${packSet.size} 个文件）`;
    if (AS_JSON) console.log(JSON.stringify({ packFileCount: packSet.size, shippedClaims: shippedClaims.length, verified }));
  }
}

const ok = problems.length === 0;
if (AS_JSON) {
  console.log(JSON.stringify({ ok, checked, unique: seen.size, packEvidence, problems }, null, 2));
} else {
  console.log(`llms.txt 里的路径：${checked} 处引用 / ${seen.size} 个不同路径`);
  if (packEvidence) console.log(`  包内声明：${packEvidence}`);
  if (ok) console.log('✓ 全部存在；「包内」的说法与 npm 包白名单一致，且逐条在 tarball 里找到');
  else {
    console.log(`\n✗ ${problems.length} 处有问题：`);
    for (const p of problems) console.log(`  ${p}`);
    console.log('\n  llms.txt 是 AI 的索引页，指错等于让接进来的 AI 撞墙。');
  }
}

process.exit(ok ? 0 : 1);
