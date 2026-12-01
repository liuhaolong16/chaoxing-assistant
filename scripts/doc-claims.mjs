// 文档漂移判据：docs 里写「无 src/api/xxx.mjs」的地方，如果那个模块其实已经存在，就红。
//
// 为什么需要：NOT-DONE.md 里写着「讨论区：无 src/api/discussion.mjs、无命令」，
// 但 `src/api/discuss.mjs` + `cxa discuss` 早就有了——文档比实现旧，读的人会被误导。
// 这条判据只查「说没有、其实有」这一个方向，范围窄但可判定。
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(process.argv[2] || '.');
const DOCS = path.join(ROOT, 'docs');
const API = path.join(ROOT, 'src', 'api');

/** 从一段文本里抽出它声称「不存在」的 api 模块名 */
export function claimedMissing(text) {
  const out = new Set();
  // 「无 src/api/discussion.mjs」「没有 src/api/group.mjs」「不存在 interaction.mjs」
  const re = /(?:无|没有|不存在)\s*`?(?:src\/api\/)?([a-z][a-z0-9-]*)\.mjs`?/g;
  for (const m of String(text).matchAll(re)) out.add(m[1]);
  return [...out];
}

/**
 * 名字相近的已存在模块：文档写 `discussion.mjs`，实际叫 `discuss.mjs`。
 * 只差前缀/单复数/短后缀时算「疑似同一个能力」，报 warn —— 因为严格说它确实没有同名文件。
 */
export function nearMatch(mod, apiDir = API) {
  if (!fs.existsSync(apiDir)) return [];
  const all = fs.readdirSync(apiDir).filter((f) => f.endsWith('.mjs')).map((f) => f.replace(/\.mjs$/, ''));
  return all.filter((name) => {
    if (name === mod) return false;
    const a = mod.toLowerCase();
    const b = name.toLowerCase();
    return (a.startsWith(b) || b.startsWith(a)) && Math.abs(a.length - b.length) <= 4;
  });
}

/** 返回 [{file, module, exists}] —— exists=true 表示文档过期 */
export function auditDocs({ docsDir = DOCS, apiDir = API } = {}) {
  const rows = [];
  if (!fs.existsSync(docsDir)) return rows;
  for (const f of fs.readdirSync(docsDir).filter((x) => x.endsWith('.md'))) {
    const text = fs.readFileSync(path.join(docsDir, f), 'utf8');
    for (const mod of claimedMissing(text)) {
      const exists = fs.existsSync(path.join(apiDir, `${mod}.mjs`));
      rows.push({ file: `docs/${f}`, module: mod, exists, near: exists ? [] : nearMatch(mod, apiDir) });
    }
  }
  return rows;
}

const isMain = String(process.argv[1] || '').split(path.sep).join('/').endsWith('scripts/doc-claims.mjs');
if (isMain || process.argv.includes('--run')) {
  const rows = auditDocs();
  const stale = rows.filter((r) => r.exists);
  if (!rows.length) {
    console.log('（docs 里没有「无 xxx.mjs」这类断言，跳过）');
  }
  for (const r of stale) {
    console.log(`✗ ${r.file} 说没有 \`${r.module}.mjs\`，但 src/api/${r.module}.mjs 已存在`);
  }
  const near = rows.filter((r) => !r.exists && r.near && r.near.length);
  for (const r of near) {
    console.log(`⚠ ${r.file} 说没有 ` + r.module + '.mjs，但存在相近的 ' + r.near.map((n) => n + '.mjs').join(' / ') + '（大概率是同一能力改了名，文档要更新）');
  }
  if (stale.length) {
    console.log(`\n文档过期 ${stale.length} 处（说没有、其实有）。改文档，不要改实现。`);
    process.exitCode = 1;
  } else if (rows.length) {
    console.log(`✓ 文档里 ${rows.length} 处「无 xxx.mjs」的断言都还对得上`);
  }
}
