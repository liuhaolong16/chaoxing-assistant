// rankUrgent / parseDeadline 的判据测试。
// 期望值来自「平台语义」而不是实现：待批阅 = 已交等批，不该算逾期；待做才算要人动手。
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDeadline, rankUrgent } from '../src/api/work.mjs';

const NOW = new Date(2026, 11, 1, 15, 0, 0).getTime(); // 2026-12-01 15:00

test('parseDeadline：解析标准格式，解析不出返回 null（不猜）', () => {
  const t = parseDeadline('2026-12-02 22:23');
  assert.equal(new Date(t).getFullYear(), 2026);
  assert.equal(new Date(t).getMonth(), 11);
  assert.equal(new Date(t).getDate(), 2);
  assert.equal(new Date(t).getHours(), 22);
  assert.equal(parseDeadline(''), null);
  assert.equal(parseDeadline('待定'), null);
  assert.equal(parseDeadline(null), null);
});

test('rankUrgent：只收「待做」，待批阅/已完成/无截止都排除', () => {
  const works = [
    { title: 'A 待做 今天', status: '待做', endAt: '2026-12-01 22:00' },
    { title: 'B 待批阅（已交）', status: '待批阅', endAt: '2026-12-01 22:00' },
    { title: 'C 已完成', status: '已完成 80分', endAt: '2026-11-17 22:53' },
    { title: 'D 待做 明天', status: '待做', endAt: '2026-12-02 22:23' },
    { title: 'E 待做 但没时间', status: '待做', endAt: '' },
  ];
  const out = rankUrgent(works, NOW, '现代仪器分析');
  assert.deepEqual(out.map((x) => x.title), ['A 待做 今天', 'D 待做 明天']);
  // 7 小时（22:00 - 15:00）
  assert.ok(Math.abs(out[0].hoursLeft - 7) < 1e-6, `hoursLeft 应为 7，实际 ${out[0].hoursLeft}`);
  assert.equal(out[0].course, '现代仪器分析');
});

test('rankUrgent：逾期为负数，且排在未逾期之前', () => {
  const works = [
    { title: '晚', status: '待做', endAt: '2026-12-03 15:00' },
    { title: '过期', status: '待做', endAt: '2026-11-30 15:00' },
    { title: '最近', status: '待做', endAt: '2026-12-01 18:00' },
  ];
  const out = rankUrgent(works, NOW, '课');
  assert.deepEqual(out.map((x) => x.title), ['过期', '最近', '晚']);
  assert.ok(out[0].hoursLeft < 0);
  assert.ok(out[1].hoursLeft > 0);
});

test('rankUrgent：空输入/无列表返回空数组（不抛）', () => {
  assert.deepEqual(rankUrgent([], NOW), []);
  assert.deepEqual(rankUrgent(undefined, NOW), []);
  assert.deepEqual(rankUrgent(null, NOW), []);
});

// 负控：把「只收待做」改成「全都收」时，上面的断言必须变红。
// 这里用一条独立断言证明「待批阅确实会被过滤」——它不是靠列表长度偶然成立。
test('负控：若把「待批阅」也算进来，结果必须不同（证明过滤真的在起作用）', () => {
  const works = [{ title: 'B 待批阅', status: '待批阅', endAt: '2026-12-01 22:00' }];
  assert.equal(rankUrgent(works, NOW).length, 0, '待批阅应被过滤');
  // 换成待做，同一条数据必须出现 —— 说明差别只来自状态判断
  assert.equal(rankUrgent([{ ...works[0], status: '待做' }], NOW).length, 1);
});
