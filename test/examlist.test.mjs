import test from 'node:test';
import assert from 'node:assert/strict';

import { parseExamList } from '../src/api/examlist.mjs';

/** 夹具取自 2026-11-29 真实考试页（戏曲身段，已脱敏校名/姓名）。 */
const REAL =
  '某大学 某学生 首页 任务 统计 资料 通知 作业 考试 分组任务(PBL) 讨论 体验新版 ' +
  '戏曲身段 课程评价 我的考试 | 待批考试 ' +
  '新建试卷20261102215416 考试时间： 2026-11-03 18:00 至 2026-11-10 18:00 考试状态： 待批阅 查看';

test('parseExamList 解析真实考试页（状态 + 时间）', () => {
  const list = parseExamList(REAL);
  assert.equal(list.length, 1);
  assert.equal(list[0].title, '新建试卷20261102215416');
  assert.equal(list[0].startAt, '2026-11-03 18:00');
  assert.equal(list[0].endAt, '2026-11-10 18:00');
  assert.equal(list[0].status, '待批阅');
  assert.equal(list[0].score, null);
});

test('parseExamList 带分数的已完成考试', () => {
  const list = parseExamList(
    '某课程 我的考试 | 待批考试 期末考试 考试时间： 2026-11-01 09:00 至 2026-11-01 11:00 考试状态： 已完成 87分 查看',
  );
  assert.equal(list[0].status, '已完成');
  assert.equal(list[0].score, 87);
});

test('parseExamList 空页返回空数组、null 安全', () => {
  assert.deepEqual(parseExamList('某课程 我的考试 | 待批考试 暂无内容'), []);
  assert.deepEqual(parseExamList(null), []);
});

test('parseExamList 不把页头当标题', () => {
  const list = parseExamList(REAL);
  assert.ok(list.every((e) => !e.title.includes('某大学') && !e.title.includes('我的考试')));
});
