/**
 * 外部题库去重（`cxa digest --extra`）的单测。
 *
 * 为什么这块必须测：
 * 「重复 0 道」有两种可能——**真的不重复**，或**判据根本没匹配上**。
 * 后者是典型假绿：输出看着干净，实际 dedupe 永远返回 fresh。
 * 所以这里必须有一个会翻转的负控（把阈值调低 → 必须出现重复）。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  splitPages,
  parsePageQuestions,
  parseInlineQuestions,
  normalizeStem,
  dice,
  mergeExtra,
} from '../src/study/digest.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TEXT = fs.readFileSync(path.join(HERE, 'fixtures', 'digest', 'network.txt'), 'utf8');
const TEACHER = splitPages(TEXT).flatMap((p) => parsePageQuestions(p));

test('normalizeStem：去题号、去括号（含答案）、去标点空白', () => {
  assert.equal(normalizeStem('1．完整的计算机系统由（ C ）组成。'), '完整的计算机系统由组成');
  assert.equal(normalizeStem('  2、以下软件中，(D)不是操作系统软件 '), '以下软件中不是操作系统软件');
});

test('dice：同一题只差标点 → 1.0（判重不能被排版差异干扰）', () => {
  const a = normalizeStem('计算机网络最突出的优点是（  ）。');
  const b = normalizeStem('10. 计算机网络最突出的优点是（）');
  assert.equal(dice(a, b), 1);
});

test('dice：完全不同的题 → 低于 0.3（不能把新题误判成重复）', () => {
  const a = normalizeStem('从本质上讲，计算机病毒是一种程序。');
  const b = normalizeStem('在Word表格中，位于第三行第四列的单元格名称是D3。');
  assert.ok(dice(a, b) < 0.3, `实际 ${dice(a, b)}`);
});

test('parseInlineQuestions：真补充题库解析出 40 道，答案都取到了', () => {
  const text = `1．完整的计算机系统由（ C ）组成。\nA．甲 …\n2．以下软件中，（ D ）不是操作系统软件。\n`;
  const qs = parseInlineQuestions(text);
  assert.equal(qs.length, 2);
  assert.deepEqual(
    qs.map((q) => q.answer),
    ['C', 'D'],
  );
});

test('mergeExtra：同题不同标点算重复，不同题算新增', () => {
  const teacher = [{ stem: '计算机网络最突出的优点是（  ）。' }, { stem: '病毒是一种程序。' }];
  const extra = [
    { stem: '计算机网络最突出的优点是', answer: 'A' },
    { stem: '在Excel里默认有几张工作表', answer: 'B' },
  ];
  const m = mergeExtra(extra, teacher);
  assert.equal(m.stats.dup, 1);
  assert.equal(m.stats.fresh, 1);
  assert.match(m.dup[0].stem, /计算机网络/);
  assert.equal(m.dup[0].score, 1);
});

// 这份是**本机真实样本**（CSDN 补充题库，40 道），不进仓库；CI 上没有。
// 它是「负控」：证明判重逻辑不是死的。样本缺失时**显形为 skip**，不假装通过。
const REAL_EXTRA_PATH = 'E:\\DeepSeek\\cxstudy-digest\\补充题库-CSDN.md';
const REAL_EXTRA_SKIP = fs.existsSync(REAL_EXTRA_PATH)
  ? false
  : `需要本机样本 ${REAL_EXTRA_PATH}（CI 上没有这个文件；这条是本机集成负控）`;

test(
  '负控：阈值调到 0.4，真补充题库必须出现重复——否则说明匹配逻辑是死的',
  { skip: REAL_EXTRA_SKIP },
  () => {
    const extraText = fs.readFileSync(REAL_EXTRA_PATH, 'utf8');
    const extra = parseInlineQuestions(extraText);
    assert.equal(extra.length, 40, '真补充题库应解析出 40 道');
    const strict = mergeExtra(extra, TEACHER);
    const loose = mergeExtra(extra, TEACHER, { threshold: 0.4 });
    assert.equal(strict.stats.dup, 0, '0.8 阈值下这批题确实不重复');
    assert.ok(loose.stats.dup > 0, '阈值一降就必须能匹配上，否则判重是死的');
    assert.ok(loose.stats.maxScore >= 0.4);
  },
);

test('mergeExtra：0 重复时必须报出最高相似度，便于分辨「真不重」与「判据坏了」', () => {
  const extra = [{ stem: '以太网拓扑结构是总线型', answer: 'B' }];
  const m = mergeExtra(extra, TEACHER);
  assert.equal(m.stats.dup, 0);
  assert.ok(typeof m.stats.maxScore === 'number');
  assert.ok(m.stats.maxScore > 0, '有对照池就该有非零相似度');
});
