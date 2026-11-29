import test from 'node:test';
import assert from 'node:assert/strict';

import { icsEsc, icsLocal, simpleHash, icsStamp, icsHeader } from '../src/api/ics.mjs';

test('icsEsc 按 RFC 5545 转义反斜杠/分号/逗号/换行', () => {
  assert.equal(icsEsc('a\\b'), 'a\\\\b');
  assert.equal(icsEsc('a;b'), 'a\\;b');
  assert.equal(icsEsc('a,b'), 'a\\,b');
  assert.equal(icsEsc('a\nb'), 'a\\nb');
  assert.equal(icsEsc(null), '');
  assert.equal(icsEsc(undefined), '');
});

test('icsEsc 先转反斜杠再转分号（顺序不能反）', () => {
  // 输入 `\;` → `\\` + `\;` = `\\\;`；若顺序反了会得到 `\\;`（分号没被转义）
  assert.equal(icsEsc('\\;'), '\\\\\\;');
});

test('icsLocal 把本地时间转成 YYYYMMDDTHHmmSS，格式不符返回空串', () => {
  assert.equal(icsLocal('2026-12-01 09:30'), '20261201T093000');
  assert.equal(icsLocal('2026-12-01 09:30:45'), '20261201T093000'); // 秒被忽略，统一补 00
  assert.equal(icsLocal('2026/12/01 09:30'), '');
  assert.equal(icsLocal(''), '');
  assert.equal(icsLocal(null), '');
});

test('simpleHash 稳定、可重复、不把中文/标点带进结果', () => {
  const a = simpleHash('第五章 原子吸收法（2）');
  const b = simpleHash('第五章 原子吸收法（2）');
  assert.equal(a, b); // 同输入同输出
  assert.notEqual(a, simpleHash('第五章 原子吸收法（1）'));
  assert.match(a, /^[0-9a-z]+$/); // 只含 36 进制字符
  assert.equal(simpleHash(''), '0');
});

test('icsStamp 用 UTC 且补零', () => {
  const d = new Date(Date.UTC(2026, 0, 5, 7, 8, 9));
  assert.equal(icsStamp(d), '20260105T070809Z');
});

test('icsHeader 是合法 VCALENDAR 头，日历名做转义', () => {
  const h = icsHeader({ name: '作业,截止', prodId: 'work', stamp: 'X' });
  assert.equal(h[0], 'BEGIN:VCALENDAR');
  assert.ok(h.includes('VERSION:2.0'));
  assert.ok(h.some((l) => l.startsWith('PRODID:-//chaoxing-assistant//work//CN')));
  assert.ok(h.includes('CALSCALE:GREGORIAN'));
  assert.ok(h.includes('METHOD:PUBLISH'));
  assert.ok(h.includes('X-WR-CALNAME:作业\\,截止')); // 逗号被转义
});
