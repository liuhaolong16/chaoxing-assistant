/**
 * 仓库地址一致性门：文档里所有 GitHub 地址必须与 package.json 的 repository 一致。
 *
 * 为什么需要：README 曾经把 owner 写成 `liuhao16`（少了 `long`），
 * 用户复制第一条 `git clone` 就 404——**而这种错 `check-links` 查不出来**，
 * 因为它只验「md 文件之间的相对链接」，不验 URL 内容。
 *
 * 用法：node scripts/check-repo-url.mjs
 * 退出码：0 一致 / 1 不一致 / 2 读不到 package.json 的仓库地址
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.argv[2] || process.cwd();
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const rawRepo = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url;
const m = String(rawRepo || '').match(/github\.com\/([^/]+)\/([^/]+?)(?:\.git)?$/);
if (!m) {
  console.error('✗ package.json 里没有可解析的 GitHub repository 地址');
  process.exit(2);
}
const owner = m[1];
const repo = m[2];

const SKIP_DIR = new Set(['node_modules', '.git', 'dist', '.probe', '.probe-tmp', '.cxstudy-tmp', '.cxstudy-evidence', '.cxstudy-questions', 'bin']);
const files = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIR.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(md|txt|json|ps1|cmd)$/.test(e.name)) files.push(p);
  }
})(ROOT);

const hits = [];
for (const f of files) {
  const text = fs.readFileSync(f, 'utf8');
  // 只查「看起来指向本项目」的地址：path 里的仓库名与本仓库同名。
  // 第三方仓库（竞品参考、依赖链接）不归这条门管——否则 ROADMAP 里的竞品会被误报。
  const reUrl = new RegExp(`github\\.com\\/([A-Za-z0-9_.-]+)\\/(${repo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})(?!\\w)`, 'gi');
  for (const mm of text.matchAll(reUrl)) {
    const [, o] = mm;
    if (o.toLowerCase() !== owner.toLowerCase()) {
      const line = text.slice(0, mm.index).split('\n').length;
      hits.push({ file: path.relative(ROOT, f), line, found: `${o}/${repo}` });
    }
  }
  const reShort = new RegExp(`github:([A-Za-z0-9_.-]+)\\/(${repo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})(?!\\w)`, 'gi');
  for (const mm of text.matchAll(reShort)) {
    const [, o] = mm;
    if (o.toLowerCase() !== owner.toLowerCase()) {
      const line = text.slice(0, mm.index).split('\n').length;
      hits.push({ file: path.relative(ROOT, f), line, found: `github:${o}/${repo}` });
    }
  }
}

if (hits.length) {
  console.error(`✗ 仓库地址不一致（应为 ${owner}/${repo}，来自 package.json）：`);
  for (const h of hits) console.error(`  ${h.file}:${h.line}  ${h.found}`);
  console.error('\n用户会复制这些地址去 clone，错的地址直接 404。');
  process.exit(1);
}
console.log(`✓ 文档里的 GitHub 地址都与 package.json 一致（${owner}/${repo}，共扫 ${files.length} 个文件）`);
