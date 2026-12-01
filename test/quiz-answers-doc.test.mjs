// answersFromDoc 判据：三种答案文件都要认，认不出就返回空对象（不猜）。
// 这条很重要：报错提示里就写着「用 --answers <留底> 重放」，认不了等于骗人。
import test from 'node:test';
import assert from 'node:assert/strict';
import { answersFromDoc } from '../src/api/quiz-backup.mjs';

test('① 本工具留底：schema + answers 对象', () => {
  const r = answersFromDoc({ schema: 'cxstudy.quiz-backup.v1', answers: { 1: 'A', 2: 'BD' }, savedAt: 'x' });
  assert.deepEqual(r.answers, { 1: 'A', 2: 'BD' });
  assert.equal(r.source, 'backup');
  assert.equal(r.savedAt, 'x');
});

test('② 协议格式：{by, answers:[{no,letters}]}', () => {
  const r = answersFromDoc({ by: 'AI', answers: [{ no: 1, letters: ['A'] }, { no: 3, letters: 'C' }] });
  assert.deepEqual(r.answers, { 1: 'A', 3: 'C' }, 'letters 是数组要拼起来');
  assert.equal(r.by, 'AI');
});

test('③ 手写扁平：{ "1":"B" }', () => {
  assert.deepEqual(answersFromDoc({ 1: 'B', 2: 'AD' }).answers, { 1: 'B', 2: 'AD' });
});

test('留底里的元字段不能被当成答案（schema/savedAt/url/kid/questions…）', () => {
  const r = answersFromDoc({
    schema: 'cxstudy.quiz-backup.v1',
    savedAt: '2026-12-01T07:30:00.000Z',
    url: 'https://x',
    kid: 1244315078,
    answers: { 1: 'A' },
    questions: [],
    reSubmitHint: 'x',
  });
  assert.deepEqual(r.answers, { 1: 'A' });
});

test('题号非法的条目丢掉（0、负、非数字、空值）', () => {
  const r = answersFromDoc({ 0: 'A', '-1': 'B', abc: 'C', 5: '', 6: 'D' });
  assert.deepEqual(r.answers, { 6: 'D' });
});

// 负控：不相干的 JSON 不能变出答案
test('负控：无关 JSON / null / 字符串 都返回空答案', () => {
  assert.deepEqual(answersFromDoc({ hello: 1, nested: { a: 2 } }).answers, {});
  assert.deepEqual(answersFromDoc(null).answers, {});
  assert.deepEqual(answersFromDoc('字符串').answers, {});
  assert.deepEqual(answersFromDoc([]).answers, {});
});
