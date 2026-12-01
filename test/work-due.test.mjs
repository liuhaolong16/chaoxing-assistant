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
