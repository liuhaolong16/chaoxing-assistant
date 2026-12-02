/**
 * 分层门的判据：**必须能翻红**。
 *
 * 一个只会打印 ✓ 的检查没有价值。这里用最小夹具树证明三件事：
 *   1. 违规的依赖会红（api → browser）；
 *   2. 注释里的 import **不算**依赖（JSDoc 类型标注曾被误报过一次）；
 *   3. 合法的依赖（flows → browser、api → api）不会红。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(ROOT, 'scripts', 'layering-check.mjs');
const TMP = process.env.CXA_TEST_TMP || path.join(ROOT, '.cxstudy-tmp', 'layering-test');

function fixture(name, files) {
  const dir = path.join(TMP, name);
  fs.rmSync(dir, { recursive: true, force: true });
  for (const [rel, content] of Object.entries(files)) {
    const p = path.join(dir, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, content, 'utf8');
  }
  return dir;
}

function run(root) {
  const r = spawnSync(process.execPath, [SCRIPT, '--root', root, '--json'], { encoding: 'utf8' });
  let parsed = null;
  try {
    parsed = JSON.parse(r.stdout);
  } catch {
    // 保留原文，断言时能看到
  }
  return { code: r.status, out: `${r.stdout}${r.stderr}`, json: parsed };
}

test('正控：合法分层不报（flows 用 browser 是允许的，api 用 api 也允许）', () => {
  const dir = fixture('clean', {
    'src/api/a.mjs': "import { b } from './b.mjs';\nexport const a = b;\n",
    'src/api/b.mjs': 'export const b = 1;\n',
    'src/flows/f.mjs': "import { x } from '../browser/x.mjs';\nexport const f = x;\n",
    'src/browser/x.mjs': 'export const x = 2;\n',
  });
  const r = run(dir);
  assert.equal(r.code, 0, `期望 0，实际 ${r.code}\n${r.out}`);
  assert.equal(r.json.violations.length, 0);
});

test('负控：src/api 依赖 src/browser 必须红，且点名到行', () => {
  const dir = fixture('violation', {
    'src/api/a.mjs': "// 头注释\nimport { cdp } from '../browser/cdp.mjs';\nexport const a = cdp;\n",
    'src/browser/cdp.mjs': 'export const cdp = 1;\n',
  });
  const r = run(dir);
  assert.equal(r.code, 1, `期望 1，实际 ${r.code}\n${r.out}`);
  assert.equal(r.json.violations.length, 1);
  assert.equal(r.json.violations[0].rule, 'api-no-browser');
  assert.equal(r.json.violations[0].from, 'src/api/a.mjs');
  assert.equal(r.json.violations[0].line, 2, '行号要指向真 import 那一行（注释占第 1 行）');
});

test('负控：注释/JSDoc 里的 import 不算依赖（不能误报）', () => {
  const dir = fixture('comment-only', {
    'src/api/a.mjs': [
      '/**',
      " * @param {import('../browser/cdp.mjs').ChromeSession} session",
      ' */',
      '// import { x } from "../browser/x.mjs";',
      'export const a = 1;',
    ].join('\n'),
    'src/browser/cdp.mjs': 'export const cdp = 1;\n',
  });
  const r = run(dir);
  assert.equal(r.code, 0, `注释不该算依赖，实际 ${r.code}\n${r.out}`);
});

test('负控：mcp 直接 import cli 要红（壳不许套壳）', () => {
  const dir = fixture('mcp-cli', {
    'mcp/server.mjs': "import { cli } from '../src/cli.mjs';\nexport const s = cli;\n",
    'src/cli.mjs': 'export const cli = 1;\n',
  });
  const r = run(dir);
  assert.equal(r.code, 1);
  assert.equal(r.json.violations[0].rule, 'mcp-no-cli');
});
