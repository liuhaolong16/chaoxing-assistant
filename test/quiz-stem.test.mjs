// cleanStem 的判据：题干要能「只留题面」，脏了就空着，不拿页面外壳充数。
import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanStem } from '../src/api/quiz.mjs';

test('真实页面外壳 + 题型标记：只留题面', () => {
  const raw =
    '举报 题量: 1 满分: 100 作答时间:11-30 15:04至12-01 22:04 一. 计算题（共1题，100分） 1. (计算题) 苯乙烯在60oC下，AIBN存在下引发聚合。问（1）动力学链长';
  const out = cleanStem(raw);
  assert.ok(out.startsWith('苯乙烯在60oC下'), '应从题面开始：' + out);
  assert.ok(!out.includes('满分'), '不该带页面外壳');
  assert.ok(!out.includes('举报'), '不该带按钮文字');
});

test('制表符/多行空白压成一个空格', () => {
  const out = cleanStem('(单选题)\t\t  下列关于   \n\n 说法正确的是');
  assert.equal(out, '下列关于 说法正确的是');
});

test('去掉题号前缀', () => {
  assert.equal(cleanStem('(单选题) 3. 答案是'), '答案是');
  assert.equal(cleanStem('(单选题) 3、答案是'), '答案是');
});

test('空输入 / 只有外壳 → 空串（不充数）', () => {
  assert.equal(cleanStem(''), '');
  assert.equal(cleanStem(null), '');
  assert.equal(cleanStem('   \t \n '), '');
});

test('超长截到 500 字', () => {
  const long = '(简答题) ' + '啊'.repeat(900);
  assert.equal(cleanStem(long).length, 500);
});

test('没有题型标记时原样保留（不清空）', () => {
  assert.equal(cleanStem('没有标记的题干 也算题面'), '没有标记的题干 也算题面');
});
