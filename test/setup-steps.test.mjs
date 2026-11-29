import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  STEPS,
  STEP_IDS,
  initialState,
  mark,
  nextStepId,
  precheck,
  progressLine,
  renderStep,
  stepById,
  toJson,
} from '../src/setup/steps.mjs';

test('步骤定义：序号稳定、每步三句话都必须写全（缺一句就没法告诉用户该干什么）', () => {
  assert.deepEqual(STEP_IDS, ['env', 'login', 'verify', 'delivery', 'install', 'push', 'summary']);
  for (const s of STEPS) {
    assert.ok(s.title, `${s.id} 缺 title`);
    assert.ok(s.youDo && s.youDo.length > 4, `${s.id} 的「你要做什么」太短或缺失`);
    assert.ok(s.iCheck && s.iCheck.length > 4, `${s.id} 的「我在等什么」太短或缺失`);
    assert.ok(s.onFail && s.onFail.length > 4, `${s.id} 的「失败怎么办」太短或缺失`);
  }
});

test('只有装计划任务那步标了 requiresConsent（持久副作用必须人拍板）', () => {
  const consentSteps = STEPS.filter((s) => s.requiresConsent).map((s) => s.id);
  assert.deepEqual(consentSteps, ['install']);
});

test('nextStepId：从头开始是 env，前一步 ok 之后才前进', () => {
  let st = initialState();
  assert.equal(nextStepId(st), 'env');
  st = mark(st, 'env', 'ok');
  assert.equal(nextStepId(st), 'login');
  st = mark(st, 'login', 'ok');
  assert.equal(nextStepId(st), 'verify');
});

test('nextStepId：失败会停在原地（不会偷偷跳过），skip 才前进', () => {
  let st = mark(mark(initialState(), 'env', 'ok'), 'login', 'fail', { reason: 'timeout' });
  assert.equal(nextStepId(st), 'login', '失败了必须停在这一步');
  st = mark(st, 'login', 'skip', { why: '用户用 import 自己搞定' });
  assert.equal(nextStepId(st), 'verify', 'skip 应该前进');
});

test('nextStepId：全 settled 返回 null（这才是「完成」，不是「没 FAIL」）', () => {
  let st = initialState();
  for (const id of STEP_IDS) st = mark(st, id, 'ok');
  assert.equal(nextStepId(st), null);
  assert.match(progressLine(st), /7\/7 步完成/);
});

test('mark：未知步骤/未知状态直接报错，不静默接受', () => {
  assert.throws(() => mark(initialState(), 'nope', 'ok'), /未知步骤/);
  assert.throws(() => mark(initialState(), 'env', 'done'), /未知状态/);
});

test('mark 是纯函数：不改入参', () => {
  const a = initialState();
  mark(a, 'env', 'ok');
  assert.equal(a.steps.env.status, 'pending', '入参不能被改进');
});

test('toJson：给 AI 的契约字段齐全，且能算出 requiresConsent', () => {
  let st = initialState();
  for (const id of ['env', 'login', 'verify', 'delivery']) st = mark(st, id, 'ok');
  const j = toJson(st, { nextCommand: 'node scripts/install-remind.mjs' });
  assert.equal(j.next, 'install');
  assert.equal(j.nextTitle, '装提醒（可选）');
  assert.equal(j.requiresConsent, true, '装计划任务那步必须告诉 AI 要征得同意');
  assert.equal(j.done, false);
  assert.equal(j.counts.ok, 4);
  assert.equal(j.steps.length, 7);
  assert.ok(j.nextCommand);
});

test('precheck：没登录就别急着验证（给理由，不给布尔）', () => {
  const st = initialState();
  assert.match(precheck(st, 'verify', { hasCookies: false }), /先做第 1 步/);
  assert.equal(precheck(st, 'verify', { hasCookies: true }), null);
  assert.equal(precheck(st, 'login', { hasCookies: true }), 'already-logged-in');
  assert.match(precheck(st, 'install', {}), /还没选提醒方式/);
});

test('renderStep：渲染出三行式，缺字段会显形为占位符（不静默省略）', () => {
  const txt = renderStep(stepById('login'));
  assert.match(txt, /【登录学习通】/);
  assert.match(txt, /你要做什么：/);
  assert.match(txt, /我在等什么：/);
  assert.match(txt, /失败怎么办：/);
  assert.match(renderStep({ id: 'x', title: 'X' }), /（缺 youDo）/);
});
