import test from 'node:test';
import assert from 'node:assert/strict';

import { summarizeScores } from '../src/api/score.mjs';

/** 夹具取自 2026-11-29 真实数据（现代仪器分析作业 10 条 + 戏曲身段考试 1 条）。 */
const works = [
  { title: '第五章 原子吸收法（2)', status: '待做', score: null },
  { title: '第五章 原子吸收法（1）', status: '待批阅', score: null },
  { title: '第四章 紫外可见吸收光谱法（ ...', status: '已完成', score: 80 },
  { title: '第四章 紫外-可见吸收光谱法', status: '已完成', score: 92 },
  { title: '第三章 液相色谱-固定相和流 ...', status: '已完成', score: 100 },
  { title: '第三章 高效液相色谱法-特性 ...', status: '已完成', score: 90 },
  { title: '第二章 气相色谱- (4) ...', status: '已过期', score: null },
  { title: '第二章 气相色谱方法（3）操 ...', status: '已完成', score: 94.4 },
  { title: '第二章 气相色谱法-色谱基本 ...', status: '已完成', score: 85.8 },
  { title: '第一章 绪论', status: '已完成', score: 89.9 },
];
const exams = [{ title: '新建试卷20261102215416', status: '待批阅', score: null }];

test('summarizeScores 作业：计数/均值/最值', () => {
  const s = summarizeScores({ works, exams });
  assert.equal(s.work.total, 10);
  // 夹具里 80/92/100/90/94.4/85.8/89.9 共 7 条有分（待做/待批阅/已过期三条为 null）
  assert.equal(s.work.scored, 7);
  assert.equal(s.work.todo, 1);
  assert.equal(s.work.pending, 1);
  assert.equal(s.work.expired, 1);
  assert.equal(s.work.max, 100);
  assert.equal(s.work.min, 80);
  assert.ok(Math.abs(s.work.avg - 90.3) < 1e-9);
});

test('summarizeScores 考试：无分时 avg/max/min 为 null（不编 0）', () => {
  const s = summarizeScores({ works, exams });
  assert.equal(s.exam.total, 1);
  assert.equal(s.exam.scored, 0);
  assert.equal(s.exam.avg, null);
  assert.equal(s.exam.max, null);
});

test('summarizeScores 空输入安全', () => {
  const s = summarizeScores();
  assert.equal(s.work.total, 0);
  assert.equal(s.work.avg, null);
  assert.equal(s.exam.total, 0);
  assert.deepEqual(summarizeScores({ works: [], exams: [] }).work.scores, []);
});

test('summarizeScores 只统已发布分数，null 不参与均值', () => {
  const s = summarizeScores({
    works: [
      { status: '已完成', score: 90 },
      { status: '已完成', score: 100 },
      { status: '待做', score: null },
    ],
    exams: [],
  });
  assert.equal(s.work.scored, 2);
  assert.equal(s.work.avg, 95);
});
