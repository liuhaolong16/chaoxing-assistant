/**
 * 复习手册骨架（digest）的单测。
 *
 * 夹具是**真账号课件抽出来的正文**（test/fixtures/digest/network.txt，
 * 来自《网络技术和信息安全.pptx》1.69 MB → 12,748 字），不是手写样例。
 *
 * 这里最要紧的三条：
 *   1. 三种题型都能认（选择/判断/计算），且答案对得上；
 *   2. 答案写在题干**前面**的计算题也要能配对（课件就是这么排的）；
 *   3. 认不出的页**不许瞎猜**——必须返回空，让 buildDigest 记成缺口。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { splitPages, parsePageQuestions, buildDigest, renderDigest } from '../src/study/digest.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TEXT = fs.readFileSync(path.join(HERE, 'fixtures', 'digest', 'network.txt'), 'utf8');
const PAGES = splitPages(TEXT);
const page = (no) => PAGES.find((p) => p.no === no);

test('splitPages：真课件切出 108 页，页码连续', () => {
  assert.equal(PAGES.length, 108);
  assert.equal(PAGES[0].no, 1);
  assert.equal(PAGES[107].no, 108);
});

test('选择题（真题练习页）：3 题 3 答案，答案不是从别处串来的', () => {
  const qs = parsePageQuestions(page(13));
  assert.equal(qs.length, 3);
  assert.ok(qs.every((q) => q.type === 'choice'));
  assert.match(qs[0].stem, /计算机网络最突出的优点/);
  assert.deepEqual(
    qs.map((q) => q.answer),
    ['A', 'C', 'A'],
  );
  assert.ok(qs[0].options.length >= 4);
});

test('判断题：答案是「错误」时型别是 tf，不是 qa', () => {
  const qs = parsePageQuestions(page(71));
  assert.equal(qs.length, 1);
  assert.equal(qs[0].type, 'tf');
  assert.match(qs[0].stem, /最基本的语言/);
  assert.equal(qs[0].answer, '错误');
});

test('计算题：答案写在题干前面，也要配得上，且跨行答案不丢', () => {
  const qs = parsePageQuestions(page(10));
  assert.equal(qs.length, 1);
  assert.equal(qs[0].type, 'calc');
  assert.match(qs[0].stem, /转换成十六进制/);
  assert.ok(qs[0].answer.length > 0, '答案不能是空');
  assert.match(qs[0].answer, /1D\.4|0001 1101/);
});

test('认不出的页返回空，不瞎猜', () => {
  assert.deepEqual(parsePageQuestions(page(1)), [], '封面页不该被当成题');
  assert.deepEqual(parsePageQuestions(page(11)), [], '章节扉页不该被当成题');
});

test('buildDigest：真课件合计 77 题，四类分得开，且没有「有题无答案」', () => {
  const d = buildDigest({ files: [{ name: 'network.txt', text: TEXT }], course: '大学计算机基础' });
  assert.equal(d.totalPages, 108);
  assert.equal(d.stats.questions, 77);
  assert.equal(d.stats.choice, 47);
  assert.equal(d.stats.tf, 19);
  assert.equal(d.stats.calc, 8);
  assert.equal(d.stats.qa, 3);
  assert.equal(d.stats.unanswered, 0);
  assert.equal(d.gaps.length, 0);
});

test('buildDigest：题密的章排在前面（依据题数，不是主观）', () => {
  const d = buildDigest({ files: [{ name: 'network.txt', text: TEXT }] });
  assert.ok(d.density.length >= 2);
  assert.equal(d.density[0].chapter, '第5章 信息安全');
  assert.ok(d.density[0].questions > d.density[d.density.length - 1].questions);
});

test('buildDigest：有「答案：」但一道都抽不出 → 记成缺口，不假装覆盖', () => {
  // 只有「答案：」两个字、没有任何题干和选项 —— 解析器必须认输并报缺口
  const odd = ['【第 1 页】', '答案：'].join('\n');
  const d = buildDigest({ files: [{ name: 'odd.txt', text: odd }] });
  assert.equal(d.stats.questions, 0);
  assert.equal(d.gaps.length, 1);
  assert.match(d.gaps[0].why, /答案/);
});

test('renderDigest：骨架必须同时写「这是骨架」和「缺口」，不许自我吹成手册', () => {
  const d = buildDigest({ files: [{ name: 'network.txt', text: TEXT }], course: '大学计算机基础' });
  const md = renderDigest(d);
  assert.match(md, /这是骨架，不是手册/);
  assert.match(md, /## 四、缺口/);
  assert.match(md, /老师自己给过的题|原题清单/);
  assert.match(md, /\| 判断题 \| 19 \|/);
});
