// formatDue / isDueSoon 单测（三态：有值 / 已过期 / 解析不出）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatDue, isDueSoon } from '../src/api/work.mjs';

const NOW = new Date('2026-12-01 12:00').getTime();

test('formatDue：3 小时内 → 还剩 N 小时', () => {
  assert.equal(formatDue('2026-12-01 15:00', NOW), '还剩 3 小时');
});

test('formatDue：不足 1 小时 → 还剩 N 分钟（不显示 0 小时）', () => {
  assert.equal(formatDue('2026-12-01 12:30', NOW), '还剩 30 分钟');
});

test('formatDue：跨天 → 还剩 N 天', () => {
  assert.equal(formatDue('2026-12-03 12:00', NOW), '还剩 2 天');
});

test('formatDue：已过期 → 「已过期」（不显示负数）', () => {
  assert.equal(formatDue('2026-11-30 12:00', NOW), '已过期');
});

test('formatDue：没有截止时间 → 空串（不猜、不当成已过期）', () => {
  assert.equal(formatDue('', NOW), '');
  assert.equal(formatDue(undefined, NOW), '');
  assert.equal(formatDue('不是时间', NOW), '');
});

test('isDueSoon：24 小时内为 true，超过为 false，无截止时间为 false', () => {
  assert.equal(isDueSoon('2026-12-01 20:00', NOW), true);
  assert.equal(isDueSoon('2026-12-02 13:00', NOW), false);
  assert.equal(isDueSoon('', NOW), false);
  assert.equal(isDueSoon('2026-11-30 12:00', NOW), false);
});

// 回归：`--hours N` 曾完全失效——调用侧靠「把 now 往前推」来假装放宽窗口，
// 结果窗口越小（推得越早）反而越难命中。现在窗口是独立参数，必须能真放宽。
test('isDueSoon：windowHours 参数能真正放宽窗口（--hours 的回归）', () => {
  const due = '2026-12-02 13:00'; // 距 NOW 25 小时
  assert.equal(isDueSoon(due, NOW), false, '默认 24 小时窗口不该命中 25 小时外的');
  assert.equal(isDueSoon(due, NOW, 26), true, '26 小时窗口应当命中');
  assert.equal(isDueSoon(due, NOW, 100), true, '100 小时窗口更该命中');
  // 窗口不能反过来把「已过期」算进来
  assert.equal(isDueSoon('2026-11-30 12:00', NOW, 10000), false, '已过期永远不算 due');
});
