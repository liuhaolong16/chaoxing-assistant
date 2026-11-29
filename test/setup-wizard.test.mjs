import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { STEPS } from '../src/setup/steps.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const run = (args) => execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'setup.mjs'), ...args], {
  encoding: 'utf8',
  cwd: ROOT,
});

test('setup --dry-run --json：七步齐全、done=true、可被 AI 直接解析', () => {
  const out = run(['--dry-run', '--json']);
  const j = JSON.parse(out);
  assert.equal(j.steps.length, STEPS.length);
  assert.deepEqual(
    j.steps.map((s) => s.id),
    STEPS.map((s) => s.id),
  );
  assert.equal(j.dryRun, true);
  assert.equal(j.done, true, `没走完：${JSON.stringify(j.steps.filter((s) => s.status === 'fail'))}`);
  assert.equal(j.counts.fail, 0);
  // 状态只能是这五种之一，不能出现别的词
  for (const s of j.steps) assert.ok(['ok', 'skip', 'fail', 'blocked', 'pending'].includes(s.status));
});

test('setup --delivery none：提醒整体跳过（用户不要提醒时不该装任何东西）', () => {
  const j = JSON.parse(run(['--dry-run', '--json', '--delivery', 'none']));
  const byId = Object.fromEntries(j.steps.map((s) => [s.id, s]));
  assert.equal(byId.delivery.status, 'skip');
  assert.equal(byId.install.status, 'skip');
  assert.equal(byId.push.status, 'skip');
  assert.equal(byId.summary.status, 'ok');
});

test('登录/验证是必需的两步：不因可选步骤跳过而被跳过', () => {
  const j = JSON.parse(run(['--dry-run', '--json', '--delivery', 'none']));
  const byId = Object.fromEntries(j.steps.map((s) => [s.id, s]));
  assert.notEqual(byId.login.status, 'pending', '登录必须被执行（本机已有 cookie 时是 skip）');
  assert.equal(byId.verify.status, 'ok', '验证必须真跑过（dry-run 也调真接口）');
  assert.ok(byId.verify.evidence && typeof byId.verify.evidence.courses === 'number', '必须报课程数');
});

test('CLI 与脚本两个入口都能通（不能只有一个能跑）', () => {
  const out = execFileSync(process.execPath, [path.join(ROOT, 'src', 'cli.mjs'), 'setup', '--dry-run', '--json'], {
    encoding: 'utf8',
    cwd: ROOT,
  });
  const j = JSON.parse(out);
  assert.equal(j.done, true);
  assert.equal(j.steps.length, STEPS.length);
});
