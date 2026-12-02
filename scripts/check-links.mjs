#!/usr/bin/env node
/**
 * 文档断链检查：md 里互相引用的 [xxx](yyy.md) 是否都存在。
 *
 * 为什么需要它：文档之间互相引用是「一个事实只写一份」的落地方式（见 docs/README.md
 * 的维护约定），但引用关系会随着重命名/拆分失效，用户点进去就是 404。
 *
 * 两个易误报的点，这里都处理了：
 *   1. 反引号里的示例（如 `[名字](文件.md)`）不是真链接 → 先把代码段抹成空格再匹配；
 *   2. 链接是**相对于所在文件**解析的（docs/STATUS.md 里的 `docs/README.md` 会解析成
 *      docs/docs/README.md → 这类是真断链，应当报出来）。
 *
 * 用法：node scripts/check-links.mjs [根目录，默认当前目录]
 * 退出码：0 = 无断链；1 = 有断链；2 = 参数错误
 */
import fs from 'node:fs';
import path from 'node:path';
import { verdict } from './lib/gate-verdict.mjs';

const root = path.resolve(process.argv[2] || process.cwd());
if (!fs.existsSync(root)) {
  console.error(`根目录不存在：${root}`);
  process.exit(2);
}

function walk(d, acc = []) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === '.git') continue;
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p, acc);
    else if (e.name.endsWith('.md')) acc.push(p);
  }
  return acc;
}

const files = walk(root);
const broken = [];

for (const f of files) {
  const text = fs.readFileSync(f, 'utf8');
  // 把行内代码（`...`）抹成等长空格：保留字符偏移，行号才准
  const masked = text.replace(/`[^`\n]*`/g, (m) => ' '.repeat(m.length));
  const re = /\]\(([^)\s#]+\.md)(?:#[^)]*)?\)/g;
  let m;
  while ((m = re.exec(masked))) {
    const target = m[1];
    if (/^https?:/i.test(target)) continue;
    const abs = path.resolve(path.dirname(f), target);
    if (!fs.existsSync(abs)) {
      const line = masked.slice(0, m.index).split('\n').length;
      broken.push({ from: path.relative(root, f), to: target, line });
    }
  }
}

console.log(`扫描 ${files.length} 个 md，断链 ${broken.length} 处`);
for (const b of broken) console.log(`  ${b.from}:${b.line} -> ${b.to}`);
verdict('links', broken.length === 0, `断链 ${broken.length} 处`);
process.exit(broken.length === 0 ? 0 : 1);
