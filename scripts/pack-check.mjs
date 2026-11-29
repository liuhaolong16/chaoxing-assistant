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
const bytes = files.reduce((a, f) => a + (f.size || 0), 0);

const checks = [
  ['files 白名单每项都存在', missing.length === 0, missing.join(', ')],
  ['包里没有垃圾', junk.length === 0, junk.slice(0, 8).join('; ')],
  // 1.5MB 是拍的上限（实测 154 文件 / 1.2MB）：超过这个量级通常意味着误打包了大文件
  ['包体积 < 1.5MB', bytes < 1536 * 1024, `${(bytes / 1024).toFixed(0)}KB`],
  ['包里有 CLI 入口 src/cli.mjs', names.includes('src/cli.mjs'), ''],
  ['包里有 MCP server mcp/server.mjs', names.includes('mcp/server.mjs'), ''],
  ['包里有 LICENSE', names.includes('LICENSE'), ''],
  ['包里有 SKILL（AI 客户端要用）', names.some((n) => n.endsWith('dsh/skills/cxstudy/SKILL.md')), ''],
];

let bad = 0;
for (const [label, ok, detail] of checks) {
  console.log(`${ok ? '✓' : '✗'} ${label}${detail ? `  → ${detail}` : ''}`);
  if (!ok) bad++;
}
console.log(`\n打包预检：${checks.length - bad}/${checks.length} 通过（共 ${names.length} 个文件，${(bytes / 1024).toFixed(0)}KB）${bad ? ' —— 有红项，别发' : ''}`);
process.exit(bad ? 1 : 0);
