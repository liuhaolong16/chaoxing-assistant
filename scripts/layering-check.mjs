#!/usr/bin/env node
/**
 * 分层门：把「架构上谁不许依赖谁」变成可执行判据。
 *
 * 为什么需要它：这个项目现在有四个入口（CLI / MCP / 桌面客户端 / 文件协议），
 * 但它们必须共用**一份引擎**。分层一旦破，最先坏掉的不是功能，而是可测性——
 * `src/api/*` 一旦 import 了 `src/browser/*`，纯 HTTP 层就再也不能在没有 Chrome 的机器上跑。
 *
 * 四条规则（都能翻红）：
 *   1. src/api/**  不得 import src/browser/**   —— HTTP 层不许依赖 CDP
 *   2. src/**      不得 import scripts/**       —— 引擎不许依赖开发脚本
 *   3. mcp/**      不得 import src/cli.mjs      —— 壳不许套壳（MCP 应该调 src/api，不是调 CLI）
 *   4. src/**      不得 import test/**          —— 产品代码不许依赖测试
 *
 * 退出码：0 无违例 / 1 有违例 / 2 用法错误。
 */
import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const rootArgIdx = argv.indexOf('--root');
const ROOT = path.resolve(rootArgIdx >= 0 ? argv[rootArgIdx + 1] : process.cwd());
const AS_JSON = argv.includes('--json');

const SCAN_DIRS = ['src', 'mcp', 'scripts'];

/** 规则：返回 null 表示通过，返回字符串表示违例原因。 */
const RULES = [
  {
    name: 'api-no-browser',
    test: (from, to) => from.startsWith('src/api/') && to.startsWith('src/browser/'),
    why: 'HTTP 层（src/api）不得依赖浏览器层（src/browser）：纯接口必须能在没有 Chrome 的机器上跑',
  },
  {
    name: 'src-no-scripts',
    test: (from, to) => from.startsWith('src/') && to.startsWith('scripts/'),
    why: '引擎（src）不得依赖开发脚本（scripts）：脚本会变、会被删，引擎要能单独发布',
  },
  {
    name: 'mcp-no-cli',
    test: (from, to) => from.startsWith('mcp/') && to === 'src/cli.mjs',
    why: 'MCP 是壳，不得 import src/cli.mjs：壳套壳会让参数解析与输出格式互相污染',
  },
  {
    name: 'src-no-test',
    test: (from, to) => from.startsWith('src/') && to.startsWith('test/'),
    why: '产品代码不得依赖测试代码',
  },
];

function walk(dir, out = []) {
  let ents;
  try {
    ents = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
      walk(p, out);
    } else if (e.name.endsWith('.mjs') || e.name.endsWith('.cjs')) {
      out.push(p);
    }
  }
  return out;
}

// 去注释的实现在 scripts/lib/strip-comments.mjs —— 扫本机路径的判据也要用同一份。
// 两边各写一份迟早漂（一处改了另一处没改，判据就一半灵一半不灵）。
import { stripComments } from './lib/strip-comments.mjs';
import { verdict } from './lib/gate-verdict.mjs';

/** 抽出所有静态 import / export-from / 动态 import() 的相对目标（带行号）。 */
function importsOf(file) {
  const text = stripComments(fs.readFileSync(file, 'utf8'));
  const out = [];
  const push = (spec, index) => {
    if (!spec.startsWith('.')) return; // 只看相对路径
    const line = text.slice(0, index).split('\n').length;
    out.push({ spec, line });
  };
  for (const m of text.matchAll(/(?:from|import)\s+['"]([^'"]+)['"]/g)) push(m[1], m.index);
  for (const m of text.matchAll(/import\(\s*['"]([^'"]+)['"]\s*\)/g)) push(m[1], m.index);
  return out;
}

const violations = [];
const files = SCAN_DIRS.flatMap((d) => walk(path.join(ROOT, d)));
for (const abs of files) {
  const from = path.relative(ROOT, abs).replace(/\\/g, '/');
  for (const imp of importsOf(abs)) {
    const targetAbs = path.resolve(path.dirname(abs), imp.spec);
    let to = path.relative(ROOT, targetAbs).replace(/\\/g, '/');
    if (!to.endsWith('.mjs') && !to.endsWith('.cjs')) to += '.mjs'; // 无扩展名的相对引用
    for (const rule of RULES) {
      if (rule.test(from, to)) {
        violations.push({ rule: rule.name, from, to, line: imp.line, why: rule.why });
      }
    }
  }
}

if (AS_JSON) {
  console.log(JSON.stringify({ ok: violations.length === 0, files: files.length, violations }, null, 2));
} else if (violations.length) {
  console.log(`✗ 分层违例 ${violations.length} 处（扫了 ${files.length} 个文件）\n`);
  for (const v of violations) {
    console.log(`  ${v.from}:${v.line}  →  ${v.to}`);
    console.log(`    规则 ${v.rule}：${v.why}`);
  }
} else {
  console.log(`✓ 分层清晰：${files.length} 个文件、${RULES.length} 条规则，0 违例`);
}

verdict('layering', violations.length === 0, `违例 ${violations.length} 处`);
process.exit(violations.length === 0 ? 0 : 1);
