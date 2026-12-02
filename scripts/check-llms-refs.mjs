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
  }
}

const ok = problems.length === 0;
if (AS_JSON) {
  console.log(JSON.stringify({ ok, checked, unique: seen.size, problems }, null, 2));
} else {
  console.log(`llms.txt 里的路径：${checked} 处引用 / ${seen.size} 个不同路径`);
  if (ok) console.log('✓ 全部存在，且「包内」的说法与 npm 包白名单一致');
  else {
    console.log(`\n✗ ${problems.length} 处有问题：`);
    for (const p of problems) console.log(`  ${p}`);
    console.log('\n  llms.txt 是 AI 的索引页，指错等于让接进来的 AI 撞墙。');
  }
}

process.exit(ok ? 0 : 1);
