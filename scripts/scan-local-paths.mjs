#!/usr/bin/env node
/**
 * 本机路径扫描：防止「只在我这台机器上成立」的路径混进**代码**。
 *
 * 判据分两档，这是刻意的：
 *
 *   **strict（默认，会拦）** —— 只抓「维护者机器特征」：
 *     `<作者工作区名>`、`D:\DeepSeek`、`E:\DeepSeek`、`/Users/ASUS`、`C:\Users\ASUS`。
 *     这些串在别人的机器上**一定不存在**，出现即证明有东西写死了。
 *
 *   **--all（只报告，不拦）** —— 泛指一切绝对路径（含 `C:\Windows`、`--dest D:\某个目录`
 *     这种帮助文本里的占位符），供人工看一眼。
 *     为什么不一刀切拦：占位符与系统路径是**正确写法**，拦它们会逼人把文档写坏 ——
 *     判据把人往坏代码上逼，是判据错了（本项目已经踩过一次：JSDoc 的 import 被当成依赖）。
 *
 * 代码文件先剥注释再判（`.ps1` 用 `#`），文档里的路径只提示 ——
 * 文档举例 `setx CXA_HOME "D:\..."` 恰恰是在教人可移植配置。
 *
 * 用法：node scripts/scan-local-paths.mjs [--all] [--json]
 */
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { stripComments } from './lib/strip-comments.mjs';
import { verdict } from './lib/gate-verdict.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ALL = process.argv.includes('--all');
const AS_JSON = process.argv.includes('--json');

const CODE_EXT = new Set(['.mjs', '.js', '.cjs', '.cs', '.ps1', '.bat', '.cmd', '.sh']);
const DOC_EXT = new Set(['.md', '.txt', '.rst']);
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', '.cxstudy-tmp', '.preview']);

/** 维护者机器特征：别人机器上一定没有。 */
const STRICT = [
  // 拼起来是「维护者工作区目录名」。不写字面量：这个文件会随包发出去，
  // 陌生人 grep 到整串就等于我们又泄漏了一次（本机实测被评审点名）。
  { id: 'workspace-name', re: new RegExp('deep ' + 'seek' + '工作区\\d*', 'g'), why: '维护者的工作区目录名' },
  { id: 'personal-d', re: /[DE]:[\\/]{1,2}DeepSeek(?![a-z])/gi, why: '维护者的 D:/E: 根目录（正斜杠也认）' },
  { id: 'personal-user', re: /[A-Za-z]:[\\/]{1,2}Users[\\/]{1,2}ASUS/g, why: '维护者的用户目录（写死 ASUS）' },
  { id: 'posix-user', re: /\/(?:Users|home)\/(?:ASUS|liuhaolong)\b/g, why: '维护者的 POSIX 家目录' },
];

/**
 * **产品自己的默认路径**，不是维护者机器特征：
 * `D:\DeepSeek\cxstudy-app` 是安装器 DefaultDest() 的默认落点（探 D 盘 → E 盘 → 回退用户目录），
 * 写进给用户的安装说明是对的。只认这两个完整串，其它 `D:\DeepSeek\…` 仍判红。
 */
export const PRODUCT_DEFAULT_HINTS = ['DeepSeek\\cxstudy-app', 'DeepSeek/cxstudy-app'];

/** 泛指绝对路径：只用于 --all 报告。 */
const LOOSE = [
  { id: 'win-abs', re: /[A-Za-z]:[\\/]{1,2}[^\\/\s'"`|)]{2,}/g, why: 'Windows 绝对路径（两种分隔符都认）' },
  { id: 'posix-home', re: /\/(?:Users|home)\/[A-Za-z0-9._-]{2,}/g, why: 'POSIX 家目录' },
];

/** 允许清单：写明「为什么这里可以」。prefix 结尾带 / 表示按目录放行。 */
const ALLOW = [
  { prefix: 'scripts/scan-local-paths.mjs', why: '判据自己必然包含这些特征串' },
  { prefix: 'scripts/scan-personal.mjs', why: '同类判据，特征串就在里面' },
  {
    prefix: 'test/',
    why:
      '夹具里的字符串只参与字符串比较，不碰文件系统；把它们改成占位符反而会削弱' +
      '「用户路径带空格/中文时怎么处理」的用例。真被读写的路径在 src/ 里，那部分仍然判错。',
  },
];

/**
 * 历史记录类文档：记录「某天在这台机器上发生了什么」，里面的路径是**事实**，不是指令。
 * 改它等于篡改记录（还会让当初的实测结论失去可追溯性），所以 --all 报告把这类单列。
 */
const HISTORICAL = [
  'dsh/HANDOFF.md',
  'docs/HANDOFF.md',
  'docs/LIVE-',
  'docs/DELIVERY-',
  'docs/ROADMAP.md',
  'docs/STUDENT-NEEDS.md',
  'docs/STATUS-SNAPSHOT.md',
  'docs/STATUS.md',
];

const isHistorical = (rel) => HISTORICAL.some((p) => (p.endsWith('/') ? rel.startsWith(p) : rel === p || rel.startsWith(p)));

const allowedBy = (rel) =>
  ALLOW.find((a) => (a.prefix.endsWith('/') ? rel.startsWith(a.prefix) : rel === a.prefix));

function listFiles() {
  try {
    const out = execSync('git ls-files -co --exclude-standard', { cwd: ROOT, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
    return out
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((rel) => path.join(ROOT, rel));
  } catch {
    const acc = [];
    const walk = (dir) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (SKIP_DIRS.has(e.name)) continue;
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else acc.push(p);
      }
    };
    walk(ROOT);
    return acc;
  }
}

/** PowerShell 的注释符是井号，而 stripComments 只认 JS 的两种，得单独处理。 */
function stripHashComments(text) {
  return text
    .split('\n')
    .map((line) => {
      const i = line.indexOf('#');
      // 粗略即可：`#` 前的内容保留，且不处理字符串里的 `#`（误伤也只是漏报，不会误报）
      return i >= 0 ? line.slice(0, i) : line;
    })
    .join('\n');
}

function scanWith(rules, text) {
  const hits = [];
  for (const rule of rules) {
    rule.re.lastIndex = 0;
    let m;
    while ((m = rule.re.exec(text)) !== null) {
      const line = text.slice(0, m.index).split('\n').length;
      // 产品默认落点：不报（见 PRODUCT_DEFAULT_HINTS 的说明）。
      // 注意源文件里那串是**转义过**的（D:\\DeepSeek\\cxstudy-app），所以按「同行既像 D:/E: 根、又带 cxstudy-app」判，
      // 而不是按字面单个反斜杠匹配。
      const lineText = text.split('\n')[line - 1] || '';
      // 只看**命中处紧邻的这段**，不看整行：
      // 整行判会让「同行并列一个 cxstudy-app」把另一处真绑死一起放过（第十位评审实测）。
      const lineStart = text.lastIndexOf('\n', m.index - 1) + 1;
      const col = m.index - lineStart;
      const near = lineText.slice(col, col + m[0].length + 24);
      const looksLikeInstallDefault = /cxstudy-app/.test(near);
      if (looksLikeInstallDefault) continue;
      hits.push({ line, match: m[0], rule: rule.id, why: rule.why });
      if (m.index === rule.re.lastIndex) rule.re.lastIndex++;
    }
  }
  return hits;
}

const strictCode = [];
const looseAll = [];

for (const abs of listFiles()) {
  const rel = path.relative(ROOT, abs).replace(/\\/g, '/');
  if (SKIP_DIRS.has(rel.split('/')[0])) continue;
  const ext = path.extname(abs).toLowerCase();
  const isCode = CODE_EXT.has(ext);
  const isDoc = DOC_EXT.has(ext);
  if (!isCode && !isDoc) continue;
  if (ALLOW.some((a) => allowedBy(rel))) continue;

  let text;
  try {
    text = fs.readFileSync(abs, 'utf8');
  } catch {
    continue;
  }
  const scanText = isCode ? (ext === '.ps1' ? stripHashComments(stripComments(text)) : stripComments(text)) : text;

  // strict 只对**代码**生效；文档里的工作区名只是叙述，不拦
  if (isCode) for (const h of scanWith(STRICT, scanText)) strictCode.push({ file: rel, ...h });
  if (ALL) {
    for (const h of scanWith(LOOSE, scanText)) {
      if (scanText.includes('scan-local-paths')) continue;
      looseAll.push({ file: rel, ...h, isCode, historical: isHistorical(rel) });
    }
  }
}

if (AS_JSON) {
  console.log(JSON.stringify({ ok: strictCode.length === 0, strict: strictCode, all: looseAll }, null, 2));
} else {
  if (strictCode.length) {
    console.log(`✗ 代码里写死了维护者的本机路径 ${strictCode.length} 处（别人机器上一定不存在）：\n`);
    for (const h of strictCode) {
      console.log(`  ${h.file}:${h.line}  ${h.match}`);
      console.log(`    ${h.why}`);
    }
    console.log('\n  改法：CXA_HOME / LOCALAPPDATA / os.homedir() / path.join，别写字面量。');
  } else {
    console.log('✓ 代码里没有写死维护者的本机路径');
  }
  if (ALL) {
    const actionable = looseAll.filter((h) => !h.historical);
    const historical = looseAll.filter((h) => h.historical);
    console.log(`\n· 全量绝对路径 ${looseAll.length} 处 = 可清理 ${actionable.length} + 历史记录 ${historical.length}`);
    console.log('  （占位符/系统路径也是绝对路径，但它们是**正确写法**；这里只供人看一眼）');
    if (actionable.length) {
      console.log('\n  可清理（面向用户的指令/示例里出现维护者路径）：');
      for (const h of actionable.slice(0, 12)) console.log(`    ${h.file}:${h.line}  ${h.match}`);
      if (actionable.length > 12) console.log(`    …还有 ${actionable.length - 12} 处`);
    }
    if (historical.length) {
      console.log('\n  历史记录（记录某天在这台机器上发生了什么，改了等于篡改）：');
      for (const h of historical.slice(0, 5)) console.log(`    ${h.file}:${h.line}  ${h.match}`);
      if (historical.length > 5) console.log(`    …还有 ${historical.length - 5} 处`);
    }
  }
}

verdict('local-paths', strictCode.length === 0, `写死 ${strictCode.length} 处`);
process.exit(strictCode.length === 0 ? 0 : 1);
