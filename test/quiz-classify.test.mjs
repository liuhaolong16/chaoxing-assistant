// classifyDumpQuestion 的判据：answerable 只能由「真的抓到选项字母」决定。
// 负控：主观题（有 li 但没有 radio/checkbox）必须 answerable:false —— 这正是实测踩到的错标。
import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyDumpQuestion } from '../src/api/quiz.mjs';

test('单选：有字母 → choice + answerable', () => {
  const r = classifyDumpQuestion({ no: 3, qtype: 0, letters: ['A', 'B', 'C'] });
  assert.equal(r.kind, 'choice');
  assert.equal(r.answerable, true);
  assert.deepEqual(r.letters, ['A', 'B', 'C']);
  assert.equal(r.no, 3);
});

test('多选：qtype=1 → multi', () => {
  const r = classifyDumpQuestion({ no: 1, qtype: '1', letters: ['A', 'B'] });
  assert.equal(r.kind, 'multi');
  assert.equal(r.answerable, true);
});

test('主观题（计算/简答）：没有字母 → subjective + 不可作答', () => {
  const r = classifyDumpQuestion({ no: 1, qtype: '', letters: [] });
  assert.equal(r.kind, 'subjective');
  assert.equal(r.answerable, false);
  assert.deepEqual(r.letters, []);
});

// 负控：这就是修之前的 bug —— 富文本里的 <li> 被当成 option，主观题标成可作答
test('负控：即使外面说有 options，只要没字母就不许判可作答', () => {
  const withOptionsButNoLetters = { no: 1, qtype: '', options: [{}, {}, {}], letters: [] };
  const r = classifyDumpQuestion(withOptionsButNoLetters);
  assert.equal(r.answerable, false, 'options 数量不能当作可作答依据');
  assert.equal(r.kind, 'subjective');
});

test('字母里的空串/undefined 要过滤掉，不能算一个选项', () => {
  const r = classifyDumpQuestion({ no: 2, letters: ['', null, undefined, ''] });
  assert.equal(r.answerable, false);
  assert.deepEqual(r.letters, []);
});

test('缺字段时不抛（AI 客户端常给半个对象）', () => {
  assert.equal(classifyDumpQuestion({}).answerable, false);
  assert.equal(classifyDumpQuestion({ no: 9 }).kind, 'subjective');
});
