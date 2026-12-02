/**
 * 客户端 / 引擎版本比较的判据。
 *
 * 这些用例不是凑数：第 3 条（0.9.0 vs 0.10.0）是**字符串比较会错**的经典位置——
 * 按字符串比 `'0.9.0' > '0.10.0'`，会把「客户端比引擎旧」判成「客户端更新」，
 * 于是一个真实需要升级的客户端被提示「一切正常」。
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { versionDrift } from '../src/api/launcher-info.mjs';

test('相同版本 → same，且不带提示', () => {
  const r = versionDrift('0.23.0', '0.23.0');
  assert.equal(r.state, 'same');
  assert.equal(r.hint, '');
});

test('客户端旧（0.22.55 vs 0.23.0）→ launcher-older，提示重装', () => {
  const r = versionDrift('0.22.55', '0.23.0');
  assert.equal(r.state, 'launcher-older');
  assert.match(r.hint, /重装 setup\.exe/);
});

test('0.9.0 vs 0.10.0 → 客户端旧（按数字段比，不是字符串比）', () => {
  const r = versionDrift('0.9.0', '0.10.0');
  assert.equal(r.state, 'launcher-older');
  // 负控：字符串比较在这里会得出相反的结论
  assert.ok('0.9.0' > '0.10.0', '字符串比较确实是反的，这条用例才有意义');
});

// 标准变更（2026-12-02 第三次外部评审，P2）：旧断言要求提示里出现 `git pull`。
// 但实测那条修法**做不到**——本机客户端 0.23.4 在另一条 release 线上，`git pull` 到不了。
// 现在提示必须同时满足三件事：①说清「你在跑较旧的源码分支，不是故障」；
// ②给出两条真能走的路（切分支 / 重装客户端）；③**不再承诺 `git pull` 能解决**。
test('客户端新（0.24.0 vs 0.23.0）→ launcher-newer，提示要可行且不承诺 git pull', () => {
  const r = versionDrift('0.24.0', '0.23.0');
  assert.equal(r.state, 'launcher-newer');
  assert.match(r.hint, /较旧的源码分支/);
  assert.match(r.hint, /重装/);
  assert.doesNotMatch(r.hint, /git pull/, 'git pull 在这条线上到不了更新版本，不能当修法');
});

test('带 v 前缀也能比（v0.23.0 vs 0.23.0）', () => {
  assert.equal(versionDrift('v0.23.0', '0.23.0').state, 'same');
});

test('后缀（-beta 之类）按数字段判，不误报', () => {
  // 设计选择：只看数字段。`0.23.0-beta` 与 `0.23.0` 视为同一段 ——
  // 这是**诊断提示**，宁可少报也不要误报「你的客户端旧了」逼人去重装一个没问题的客户端。
  assert.equal(versionDrift('0.23.0-beta', '0.23.0').state, 'same');
  // 真正的非数字（开头就不是数字）→ unknown，不猜
  assert.equal(versionDrift('abc', '0.23.0').state, 'unknown');
});

test('缺值 → unknown，不猜', () => {
  assert.equal(versionDrift(null, '0.23.0').state, 'unknown');
  assert.equal(versionDrift('0.23.0', '').state, 'unknown');
  assert.equal(versionDrift(undefined, undefined).state, 'unknown');
});
