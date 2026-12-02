/**
 * 打包预检：`npm pack --dry-run` 之后逐条断言，任何一条不过就退出 1。
 *
 * 为什么需要：`package.json` 的 `files` 白名单里写着 `workbuddy` / `extension` / `dsh` / `docs`，
 * 但**没人验证过它们真的存在、也没有垃圾混进包里**。发版前跑一次，比发完再撤回便宜。
 *
 * 用法：node scripts/pack-check.mjs
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { SHIP_DOCS } from './lib/ship-docs.mjs';

const ROOT = process.argv[2] || process.cwd();
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

// 1) files 白名单每项必须真实存在（写进去却不存在 = 静默少发文件）
const missing = (pkg.files || []).filter((f) => !fs.existsSync(path.join(ROOT, f)));

// 2) 跑 dry-run 拿文件清单
// 不依赖 PATH 里的 npm：优先用「Node 自带的那份」npm-cli.js（本机实测 PATH 里没有 npm 命令）。
const isWin = process.platform === 'win32';
const npmCli = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
let meta;
try {
  const out = fs.existsSync(npmCli)
    ? execFileSync(process.execPath, [npmCli, 'pack', '--dry-run', '--json'], {
        cwd: ROOT,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      })
    : execFileSync(isWin ? 'npm.cmd' : 'npm', ['pack', '--dry-run', '--json'], {
        cwd: ROOT,
        encoding: 'utf8',
        shell: isWin,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
  meta = JSON.parse(out)[0];
} catch (e) {
  // 判不了就退 2：跳过不算通过（写成 0 会把「npm 没跑起来」显示成「打包没问题」）
  console.error('✗ npm pack --dry-run 没跑成，**预检判不了，不算通过**：');
  console.error(String(e.stdout || e.message).slice(0, 400));
  process.exit(2);
}
const files = meta.files || [];
const names = files.map((f) => f.path);

// 3) 垃圾断言：这些一旦进包，用户装到的就是「开发垃圾」
const JUNK = [
  [/^dist\//, 'dist/ 离线 zip'],
  [/^\.probe/, '.probe* 探针产物'],
  [/\.log$/, '*.log 日志'],
  [/^\.cxstudy/, '.cxstudy* 运行态'],
  [/^\.git\//, '.git/'],
  [/^autoplay/, 'autoplay 日志/脚本产物'],
];

const junk = [];
for (const n of names) {
  for (const [re, label] of JUNK) {
    if (re.test(n)) junk.push(`${n}（${label}）`);
  }
}

// 4) 体积
//
// 口径修正（0.23.0）：以前量的是**解包体积**（各文件 size 之和），而用户真正下载的是
// **压缩后的 tarball**。同一份包实测「解包 1.76MB / 压缩 687KB」，用解包体积卡 1.5MB
// 会把「文档正常增长」直接判死，也看不出「到底哪个文件把包撑大了」。
// 现在：压缩体积是**硬门**（用户下载大小），解包体积只作信息行。
const packed = meta.size || 0;
const unpacked = files.reduce((a, f) => a + (f.size || 0), 0);

// 5) 发布面文档白名单：package.json 的 docs 项必须与 scripts/lib/ship-docs.mjs 双向一致，
//    否则「包内只有几份必读文档」这句话又会变成假的。
const pkgDocs = (JSON.parse(fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8')).files || []).filter((f) => f.startsWith('docs/'));
const extraInPkg = pkgDocs.filter((f) => !SHIP_DOCS.includes(f));
const missingFromPkg = SHIP_DOCS.filter((f) => !pkgDocs.includes(f));

const checks = [
  ['files 白名单每项都存在', missing.length === 0, missing.join(', ')],
  ['包里没有垃圾', junk.length === 0, junk.slice(0, 8).join('; ')],
  ['tarball < 1.5MB', packed > 0 && packed < 1536 * 1024, `${(packed / 1024).toFixed(0)}KB（解包 ${(unpacked / 1024).toFixed(0)}KB）`],
  [
    'docs 白名单与 ship-docs 一致',
    extraInPkg.length === 0 && missingFromPkg.length === 0,
    [...extraInPkg.map((f) => `多:${f}`), ...missingFromPkg.map((f) => `少:${f}`)].join(', '),
  ],
  ['包里有 CLI 入口 src/cli.mjs', names.includes('src/cli.mjs'), ''],
  ['包里有 MCP server mcp/server.mjs', names.includes('mcp/server.mjs'), ''],
  ['包里有 LICENSE', names.includes('LICENSE'), ''],
  ['包里有 COMMERCIAL.md', names.includes('COMMERCIAL.md'), ''],
  ['包里有 NOTICE.md', names.includes('NOTICE.md'), ''],
  ['包里有商业授权书模板', names.includes('COMMERCIAL-LICENSE-TEMPLATE.md'), ''],
  ['包里有 Node 许可证', names.includes('licenses/NODE-LICENSE.txt'), ''],
  ['包里有 SKILL（AI 客户端要用）', names.some((n) => n.endsWith('dsh/skills/cxstudy/SKILL.md')), ''],
  // llms.txt 第一条就是「先读 docs/AI-安装引导.md」——包里有这个文件，那句话才成立
  ['包里有 docs/AI-安装引导.md', names.includes('docs/AI-安装引导.md'), ''],
  // `files` 里写的是**目录** docs/AI-CLIENTS：目录为空时 npm 会一声不响地什么都不带，
  // 所以必须点名检查里面确实有文件（抽查索引页，它一定在）。
  ['包里有 docs/AI-CLIENTS/README.md', names.includes('docs/AI-CLIENTS/README.md'), ''],
];

let bad = 0;
for (const [label, ok, detail] of checks) {
  console.log(`${ok ? '✓' : '✗'} ${label}${detail ? `  → ${detail}` : ''}`);
  if (!ok) bad++;
}
console.log(`\n打包预检：${checks.length - bad}/${checks.length} 通过（共 ${names.length} 个文件，tarball ${(packed / 1024).toFixed(0)}KB / 解包 ${(unpacked / 1024).toFixed(0)}KB）${bad ? ' —— 有红项，别发' : ''}`);
process.exit(bad ? 1 : 0);
