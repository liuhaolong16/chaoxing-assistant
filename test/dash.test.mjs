// rankDash 判据测试：排序口径与三态（有进度 / 0 任务点 / 读不到）必须分清。
import test from 'node:test';
import assert from 'node:assert/strict';
import { rankDash } from '../src/api/chapters.mjs';

test('排序：剩余任务点多的排前面（那才是最该补的课）', () => {
  const { rows } = rankDash([
    { name: '已完', done: 10, total: 10 },
    { name: '差很多', done: 2, total: 40 },
    { name: '差一点', done: 9, total: 10 },
  ]);
  assert.deepEqual(rows.map((r) => r.name), ['差很多', '差一点', '已完']);
  assert.equal(rows[0].remaining, 38);
});

test('读不到的课（done/total 为 null）排最后，且不当成已完成', () => {
  const { rows, summary } = rankDash([
    { name: '读不到', done: null, total: null, error: '页面没加载出来' },
    { name: '正常', done: 1, total: 4 },
  ]);
  assert.deepEqual(rows.map((r) => r.name), ['正常', '读不到']);
  assert.equal(rows[1].remaining, null);
  assert.equal(summary.unknown, 1);
  assert.equal(summary.done, 1); // 读不到的不能加进合计
  assert.equal(summary.total, 4);
});

test('0 任务点 ≠ 已完成：empty 与 finished 分开计数', () => {
  const { summary } = rankDash([
    { name: '没有任务点', done: 0, total: 0 },
    { name: '全做完', done: 5, total: 5 },
  ]);
  assert.equal(summary.empty, 1);
  assert.equal(summary.finished, 1);
});

test('pct 按合计算；total=0 时为 null（不除零、也不冒充 0%）', () => {
  assert.equal(rankDash([{ name: 'a', done: 3, total: 4 }]).summary.pct, 75);
  assert.equal(rankDash([{ name: 'a', done: 0, total: 0 }]).summary.pct, null);
});

test('空输入不抛，summary 全 0', () => {
  const { rows, summary } = rankDash([]);
  assert.deepEqual(rows, []);
  assert.equal(summary.courses, 0);
  assert.equal(summary.total, 0);
  assert.equal(summary.pct, null);
});

// 负控：把排序改成「按名字」或把 null 当 0，上面的断言必须变红。
test('负控：null 不能被当 0（否则「读不到」会被算成 0/0 且 remaining=0 排到最前）', () => {
  const { rows } = rankDash([
    { name: '读不到', done: null, total: null },
    { name: '差一点', done: 9, total: 10 },
  ]);
  assert.notEqual(rows[0].name, '读不到', 'null 若被当 0，它会以 remaining=0 混进前面');
  assert.equal(rows[0].name, '差一点');
});
