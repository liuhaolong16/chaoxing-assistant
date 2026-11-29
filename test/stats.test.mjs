import test from 'node:test';
import assert from 'node:assert/strict';

import { parseStatsText } from '../src/api/stats.mjs';

/**
 * 夹具取自 2026-11-29 真实探针（氢能与燃料电池，statistics-std 页正文片段）。
 * 只保留解析需要的片段，不复制整页。
 */
const REAL =
  '进度盲排 学生总人数(84) 我的排名：13名 任务完成数：2/117 讨论数：0 章节学习次数：32 学习天数：3 ' +
  '排名 学生姓名 任务完成数 讨论数 章节学习次数 学习天数 1 *** 111/117 0 108 8';

test('parseStatsText 解析真实统计页正文', () => {
  const s = parseStatsText(REAL);
  assert.equal(s.totalStudents, 84);
  assert.equal(s.myRank, 13);
  assert.equal(s.done, 2);
  assert.equal(s.total, 117);
  assert.equal(s.discussions, 0);
  assert.equal(s.studyTimes, 32);
  assert.equal(s.studyDays, 3);
});

test('parseStatsText 缺字段返回 null，不猜 0', () => {
  const s = parseStatsText('这一段没有任何统计字段');
  assert.equal(s.myRank, null);
  assert.equal(s.done, null);
  assert.equal(s.total, null);
  assert.equal(s.totalStudents, null);
});

test('parseStatsText 空输入/null 安全（不抛）', () => {
  assert.doesNotThrow(() => parseStatsText(null));
  assert.doesNotThrow(() => parseStatsText(''));
  assert.equal(parseStatsText(null).myRank, null);
});

test('parseStatsText 分数形态的「任务完成数」不被误解析', () => {
  // 只有排名表行、没有「任务完成数：x/y」时，done/total 应为 null
  const s = parseStatsText('排名 学生姓名 任务完成数 讨论数 1 某人 111/117 0');
  assert.equal(s.done, null);
  assert.equal(s.total, null);
});
