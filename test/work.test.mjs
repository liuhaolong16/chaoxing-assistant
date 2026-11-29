import test from 'node:test';
import assert from 'node:assert/strict';

import { parseWorkList } from '../src/api/work.mjs';

/** 夹具取自 2026-11-29 真实作业页（现代仪器分析，body innerText 归一化后）。 */
const REAL =
  '某大学 某学生 首页 任务 统计 资料 通知 作业 考试 分组任务(PBL) 讨论 体验新版 ' +
  '现代仪器分析 我的作业 | 待批作业 ' +
  '第五章 原子吸收法（2) 开始时间： 2026-11-28 21:23 截止时间： 2026-12-02 22:23 作业状态： 待做 做作业 ' +
  '第五章 原子吸收法（1） 开始时间： 2026-11-19 17:16 截止时间： 2026-11-24 22:16 作业状态： 待批阅 查看 ' +
  '第四章 紫外可见吸收光谱法（ ... 开始时间： 2026-11-12 16:53 截止时间： 2026-11-17 22:53 作业状态： 已完成 80分 查看 ' +
  '第三章 高效液相色谱法-特性 ... 开始时间： 2026-10-08 15:47 截止时间： 2026-10-13 15:47 作业状态： 已完成 90分 查看';

test('parseWorkList 解析真实作业页（状态 + 分数 + 截止）', () => {
  const list = parseWorkList(REAL);
  assert.equal(list.length, 4);
  assert.equal(list[0].status, '待做');
  assert.equal(list[0].endAt, '2026-12-02 22:23');
  assert.equal(list[0].startAt, '2026-11-28 21:23');
  assert.equal(list[0].title, '第五章 原子吸收法（2)');
  assert.equal(list[1].status, '待批阅');
  assert.equal(list[1].score, null);
  assert.equal(list[2].status, '已完成');
  assert.equal(list[2].score, 80);
  assert.equal(list[3].score, 90);
});

test('parseWorkList 空页（暂无内容）返回空数组', () => {
  assert.deepEqual(parseWorkList('某大学 某学生 某课程 我的作业 | 待批作业 暂无内容'), []);
});

test('parseWorkList 空/null 输入不抛', () => {
  assert.deepEqual(parseWorkList(''), []);
  assert.deepEqual(parseWorkList(null), []);
});

test('parseWorkList 不把页头当标题', () => {
  const list = parseWorkList(REAL);
  assert.ok(list.every((w) => !w.title.includes('某大学')));
  assert.ok(list.every((w) => !w.title.includes('我的作业')));
});
