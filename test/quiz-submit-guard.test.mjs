/**
 * 交卷前的两道判据（2026-11-30 加）。
 *
 * canonic 答案：选择题 "A"、判断题 "对/true/正确" 都要归一到页面上的标识；
 * 归一错了会点不中选项（点了没反应），归一漏了 "true" 会把它当成字母 T。
 *
 * 不交半份：同类项目栽过「假提交」——页面没落够答案也照样点提交。
 * 这条判据必须能红（下面是负控断言）。
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { canonicalAnswer, submitPrecheck } from '../src/api/quiz.mjs';

test('canonicalAnswer：选择题原样大写；判断题多种说法都归一', () => {
  assert.equal(canonicalAnswer('a'), 'A');
  assert.equal(canonicalAnswer(' B '), 'B');
  assert.equal(canonicalAnswer('对'), '对');
  assert.equal(canonicalAnswer('正确'), '对');
  assert.equal(canonicalAnswer('true'), '对');
  assert.equal(canonicalAnswer('TRUE'), '对');
  assert.equal(canonicalAnswer('错'), '错');
  assert.equal(canonicalAnswer('错误'), '错');
  assert.equal(canonicalAnswer('false'), '错');
});

test('canonicalAnswer：认不出来的不猜成 A，原样大写返回', () => {
  assert.equal(canonicalAnswer('xyz'), 'XYZ');
  assert.equal(canonicalAnswer(''), '');
  assert.equal(canonicalAnswer(null), '');
});

test('submitPrecheck：答满才通过', () => {
  assert.deepEqual(submitPrecheck({ totalQuestions: 6, answeredCount: 6, wantedCount: 6 }), { ok: true });
});

test('submitPrecheck：只落了部分答案 → 拒（这就是「假提交」的形状）', () => {
  const r = submitPrecheck({ totalQuestions: 6, answeredCount: 4, wantedCount: 6 });
  assert.equal(r.ok, false);
  assert.match(r.reason, /4\/6/);
});

test('submitPrecheck：读不到题数 / 一题没答 → 拒，且理由不同', () => {
  assert.equal(submitPrecheck({ totalQuestions: 0, answeredCount: 0 }).ok, false);
  assert.equal(submitPrecheck({ totalQuestions: NaN, answeredCount: 1 }).ok, false);
  assert.match(submitPrecheck({ totalQuestions: 6, answeredCount: 0 }).reason, /没有任何已选答案/);
});

test('负控：把「答满」判据去掉（answeredCount 恒等 total）会让上面那条变绿 —— 这里断言它必须红', () => {
  // 模拟「有人把 answeredCount 传成 total」：判据若只看 answeredCount>0 就会放行
  const partial = submitPrecheck({ totalQuestions: 10, answeredCount: 1 });
  assert.equal(partial.ok, false, '1/10 绝不能算什么都没问题');
});
