import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  batContent,
  durationArg,
  hhmmToMin,
  isPathSafe,
  pickRunnerDir,
  preflight,
} from '../src/remind/install-helpers.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.resolve(HERE, '..', 'scripts', 'install-remind.mjs');

test('install-remind --help：交付面必须有 --push-url（粘一条地址就能用）与 --yes 门槛', () => {
  const out = execFileSync(process.execPath, [SCRIPT, '--help'], { encoding: 'utf8' });
  assert.match(out, /--push-url/, '给别的用户最省事的入口不能缺');
  assert.match(out, /--notify/, '通道+key 也要留着');
  assert.match(out, /--yes/, '必须说明要显式 --yes 才真装');
  assert.match(out, /持久副作用|必须显式/, '要写明这是持久副作用');
});

test('durationArg 必须给 H:mm（"12:00"），不能给裸小时——schtasks 会报「无效持续时间值」', () => {
  assert.equal(durationArg('07:30', '19:30'), '12:00');
  assert.equal(durationArg('08:00', '18:00'), '10:00');
  assert.equal(durationArg('08:00', '08:45'), '0:45');
  assert.equal(durationArg('19:30', '07:30'), '12:00', '倒序/跨天退回 12 小时');
  assert.equal(durationArg('乱写', '乱写'), '12:00');
  // 负控：绝不能是裸数字（实测 /DU 12 被 schtasks 拒绝）
  assert.ok(!/^\d+$/.test(durationArg('08:00', '18:00')));
});

test('isPathSafe：空格和中文都不安全（这两类会让 schtasks/cmd 出问题）', () => {
  assert.equal(isPathSafe('E:\\DeepSeek\\cxstudy'), true);
  assert.equal(isPathSafe('C:\\a b\\x.bat'), false, '含空格');
  assert.equal(isPathSafe('D:\\deep seek工作区3\\x.bat'), false, '含空格+中文');
  assert.equal(isPathSafe('D:\\工作区\\x.bat'), false, '含中文');
  assert.equal(isPathSafe(''), false);
  assert.equal(isPathSafe(null), false);
});

test('pickRunnerDir：优先用指定的安全目录，全不安全时如实报失败', () => {
  const ok = pickRunnerDir({ preferred: 'E:\\DeepSeek\\cxstudy', root: 'D:\\含 空格\\proj' });
  assert.equal(ok.ok, true);
  assert.equal(ok.dir, 'E:\\DeepSeek\\cxstudy');
  assert.match(ok.why, /rundir|RUNDIR/i);

  const fallback = pickRunnerDir({ preferred: 'D:\\含 空格', root: 'D:\\含 空格\\proj' });
  // 用户目录/临时目录一般 ASCII；若本机 homedir 也含中文就 skip
  if (!fallback.ok) assert.match(fallback.why, /空格或中文/);
});

test('preflight：任何一条路径不安全都要点名，不能静默装', () => {
  const bad = preflight({
    nodePath: 'C:\\Program Files\\nodejs\\node.exe',
    cliPath: 'D:\\deep seek工作区3\\cxstudy-toolkit\\src\\cli.mjs',
    logPath: 'E:\\DeepSeek\\cxstudy\\remind.log',
    runDir: 'E:\\DeepSeek\\cxstudy',
  });
  assert.equal(bad.length, 2, 'node 路径有空格 + cli 路径有空格/中文');
  assert.ok(bad.some((b) => b.includes('node')));
  assert.ok(bad.some((b) => b.includes('cli')));
});

test('batContent：必须全 ASCII（中文注释会让 cmd 崩）', () => {
  const s = batContent({
    nodePath: 'E:\\node\\node.exe',
    cliPath: 'E:\\code\\src\\cli.mjs',
    logPath: 'E:\\code\\remind.log',
  });
  assert.match(s, /@echo off/);
  assert.match(s, /remind --tick --window 70/);
  assert.ok(!/[\u4e00-\u9fa5]/.test(s), '.bat 里不许有中文');
  assert.ok(s.includes('\r\n'), 'Windows 换行');
});

test('hhmmToMin：正常/越界/格式错', () => {
  assert.equal(hhmmToMin('00:00'), 0);
  assert.equal(hhmmToMin('23:59'), 1439);
  assert.equal(hhmmToMin('24:00'), null);
  assert.equal(hhmmToMin('7:5'), null);
  assert.equal(hhmmToMin(''), null);
});
