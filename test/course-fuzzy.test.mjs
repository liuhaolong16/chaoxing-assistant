// 课名宽松匹配（近义/缩写/漏字）—— 对应真实场景：
// 平台上叫「传热传质学（理论）」，用户只会说「传热学」，旧实现（子串匹配）搜不到。
import assert from 'node:assert/strict';
import test from 'node:test';
import { matchCourse, courseMatchScore, normalizeCourseName } from '../src/api/courses.mjs';

const COURSES = [
  { name: '传热传质学（理论）', courseId: 1 },
  { name: '高等数学A（上）', courseId: 2 },
  { name: '电化学原理', courseId: 3 },
  { name: '大学体育-足球课', courseId: 4 },
];

test('归一化：去括号注释 / 空白 / 全角', () => {
  assert.equal(normalizeCourseName('传热传质学（理论）'), '传热传质学');
  assert.equal(normalizeCourseName(' 高等数学Ａ（上） '), '高等数学ａ');
  assert.equal(normalizeCourseName(''), '');
});

test('用户的说法「传热学」必须能找到「传热传质学（理论）」', () => {
  const hits = matchCourse(COURSES, '传热学');
  assert.equal(hits.length >= 1, true, '「传热学」应当有候选');
  assert.equal(hits[0].course.name, '传热传质学（理论）');
  assert.equal(hits[0].score >= 80, true, `分数应够高，实际 ${hits[0].score}`);
});

test('平台全名（带括号）也能精确命中', () => {
  const hits = matchCourse(COURSES, '传热传质学（理论）');
  assert.equal(hits[0].course.name, '传热传质学（理论）');
  assert.equal(hits[0].how, '完全一致');
});

test('缩写「高数」能落到「高等数学A（上）」，但分数低于「包含」档（要人来确认）', () => {
  const hits = matchCourse(COURSES, '高数');
  assert.equal(hits[0].course.name, '高等数学A（上）');
  assert.equal(hits[0].score < 88, true, '缩写不该被当成高置信匹配');
});

test('毫不相关的词不返回候选（不硬凑）', () => {
  assert.equal(matchCourse(COURSES, '量子力学').length, 0);
  assert.equal(matchCourse(COURSES, '英语').length, 0);
});

test('空关键词不返回候选（不能把全部课程当成命中）', () => {
  assert.equal(matchCourse(COURSES, '').length, 0);
  assert.equal(matchCourse(COURSES, '   ').length, 0);
});

test('同分时按课名稳定排序（两次结果一致）', () => {
  const a = matchCourse(COURSES, '学').map((h) => h.course.name);
  const b = matchCourse(COURSES, '学').map((h) => h.course.name);
  assert.deepEqual(a, b);
});

test('courseMatchScore 对完全无关返回 0 分、空串不抛异常', () => {
  assert.equal(courseMatchScore('大学物理', '化学').score, 0);
  assert.equal(courseMatchScore('', '').score, 0);
  assert.doesNotThrow(() => courseMatchScore(undefined, 'x'));
});
