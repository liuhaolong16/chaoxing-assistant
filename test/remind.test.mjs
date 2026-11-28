/**
 * 提醒引擎的单测。
 *
 * 夹具用的是 **2026-11-28 从真账号抓到的通知正文原文**（下面 WORK_CONTENT_FULL 那段），
 * 不是编的格式——因为「开始时间/结束时间」这种字样是平台生成的，
 * 手写一个"理想正文"只能证明正则认得我自己写的字。
 *
 * 这里最要紧的两条：
 *   1. 三态（都有 / 只有开始 / 都没有）分别落在三种不同结果上，且都能被断言；
 *   2. 同一份输入算两次，事件 id 必须完全一致（否则 .ics 的 UID 会漂，
 *      日历客户端会把同一条提醒反复新建）。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  parseNoticeTimes,
  buildEvents,
  eventsToICS,
  diffInbox,
  renderEvents,
  localDate,
  foldLine,
} from '../src/remind/events.mjs';

// 真实正文（现代仪器分析·第五章 原子吸收法（2））
const WORK_CONTENT_FULL = `课程名称：现代仪器分析
作业名称：第五章   原子吸收法（2）
开始时间：2026-11-28 21:23
结束时间：2026-12-02 22:23`;

// 真实正文（新建作业20261126131843，平台只给了开始时间）。真实日期是 11-26，已过窗口，
// 所以下面另造一条同格式、日期在未来的，用来验「只有开始时间也算提醒」；
// 真实那条专门用来验「过了窗口的新作业不该再提醒」。
const WORK_CONTENT_START_ONLY = `课程名称：现代仪器分析
作业名称：新建作业20261126131843
开始时间：2026-11-26 13:20`;

const WORK_CONTENT_START_ONLY_FUTURE = `课程名称：现代仪器分析
作业名称：新建作业20261130131843
开始时间：2026-11-30 09:00`;

// 真实正文（第五章 原子吸收法（1）的另一份，两个时间都没有）
const WORK_CONTENT_NO_TIME = `课程名称：现代仪器分析
作业名称：第五章 原子吸收法（1）`;

const T = (y, m, d, hh, mm) => localDate(y, m, d, hh, mm).getTime();

test('parseNoticeTimes：真实正文里的开始/结束都能取到，且按本地时区', () => {
  const r = parseNoticeTimes(WORK_CONTENT_FULL);
  assert.equal(r.start, T(2026, 11, 28, 21, 23));
  assert.equal(r.end, T(2026, 12, 2, 22, 23));
  assert.equal(r.startRaw, '2026-11-28 21:23');
  assert.equal(new Date(r.end).getHours(), 22, '按本地解释，不是 UTC');
});

test('parseNoticeTimes：三态——只有开始 / 只有结束 / 都没有', () => {
  const onlyStart = parseNoticeTimes(WORK_CONTENT_START_ONLY);
  assert.equal(onlyStart.start, T(2026, 11, 26, 13, 20));
  assert.equal(onlyStart.end, null);

  const onlyEnd = parseNoticeTimes('作业名称：x\n结束时间：2026-12-01 08:00');
  assert.equal(onlyEnd.start, null);
  assert.equal(onlyEnd.end, T(2026, 12, 1, 8, 0));

  const none = parseNoticeTimes(WORK_CONTENT_NO_TIME);
  assert.equal(none.start, null);
  assert.equal(none.end, null);
  assert.equal(none.startRaw, null);
});

test('parseNoticeTimes：兼容全角/半角冒号与斜杠日期', () => {
  assert.equal(parseNoticeTimes('结束时间: 2026/12/3 9:05').end, T(2026, 12, 3, 9, 5));
});

function occ(dayOffset, startMin, lesson) {
  const d = new Date(2026, 10, 29); // 2026-11-29 周日
  d.setDate(d.getDate() + dayOffset);
  return { date: d, startMin, endMin: startMin + 45, week: 13, lesson };
}

const LESSON = {
  courseId: 250757185,
  name: '画法几何及工程制图',
  teacher: '杨建',
  location: '博学楼B区b401',
  beginNumber: 1,
  length: 1,
  dayOfWeek: 1,
};

test('buildEvents：四类来源各就各位，作业三态分别落到截止/新作业/未定', () => {
  const now = T(2026, 11, 29, 1, 0);
  const notices = [
    { id: 'N1', courseName: '现代仪器分析', title: '第五章', content: WORK_CONTENT_FULL, attachments: [{ kind: 'work', url: 'https://x/y' }], sender: '学习通知', insertTime: '2026-11-28T13:24:03.000Z' },
    { id: 'N2', courseName: '现代仪器分析', title: '新建作业', content: WORK_CONTENT_START_ONLY_FUTURE, attachments: [{ kind: 'work' }], insertTime: '2026-11-29T05:20:00.000Z' },
    { id: 'N2b', courseName: '现代仪器分析', title: '三天前布置的作业', content: WORK_CONTENT_START_ONLY, attachments: [{ kind: 'work' }], insertTime: '2026-11-26T05:20:00.000Z' },
    { id: 'N3', courseName: '现代仪器分析', title: '无时间作业', content: WORK_CONTENT_NO_TIME, attachments: [{ kind: 'work' }], insertTime: '2026-11-20T05:20:00.000Z' },
    { id: 'N4', courseName: '形势与政策', title: '老师的一句话', content: '下周停课', sender: '钟老师', insertTime: '2026-11-29T00:30:00.000Z', isRead: false },
  ];
  const exams = [{ no: '3', name: '线性代数期末', courseName: '线性代数', start: '2026-12-01T01:00:00.000Z', end: '2026-12-01T03:00:00.000Z', durationMin: 120, phase: 'pending' }];

  const r = buildEvents({
    occurrences: [occ(1, 8 * 60, LESSON)],
    exams,
    notices,
    now,
    days: 7,
  });

  const byKind = (k) => r.events.filter((e) => e.kind === k);
  assert.equal(byKind('class').length, 1);
  assert.equal(byKind('exam').length, 1);
  // N1 有截止 → 截止事件；N2 只有开始（未来）→ 也要有事件；N2b 只有开始但已过窗口 → 不提醒；
  // N3 什么都没有 → undated
  assert.equal(r.events.filter((e) => e.id.startsWith('work-') && !e.id.startsWith('work-open-')).length, 1);
  assert.equal(r.events.filter((e) => e.id.startsWith('work-open-')).length, 1);
  assert.ok(!r.events.some((e) => e.id.includes('N2b')), '三天前布置的作业不该再提醒');
  assert.equal(byKind('message').length, 1, 'N4 是纯消息');
  assert.equal(r.undated.length, 1);
  assert.equal(r.undated[0].id, 'N3');

  // 排序：按开始时间升序
  const starts = r.events.map((e) => e.start);
  assert.deepEqual(starts, [...starts].sort((a, b) => a - b));

  // 上课事件带地点与老师
  const c = byKind('class')[0];
  assert.equal(c.location, '博学楼B区b401');
  assert.equal(c.who, '杨建');
  assert.equal(new Date(c.start).getHours(), 8);

  // 截止事件带原作业链接（按 id 精确取，不要用 startsWith('work-') —— 它会先命中 work-open-）
  assert.match(r.events.find((e) => e.id === 'work-N1').url, /^https:/);
});

test('buildEvents：同一输入两次，事件 id 完全一致（UID 不漂）', () => {
  const now = T(2026, 11, 29, 1, 0);
  const args = {
    occurrences: [occ(1, 8 * 60, LESSON)],
    exams: [{ no: '3', name: '线性代数期末', start: '2026-12-01T01:00:00.000Z', phase: 'pending' }],
    notices: [{ id: 'N1', courseName: '现代仪器分析', title: '第五章', content: WORK_CONTENT_FULL, attachments: [{ kind: 'work' }] }],
    now,
    days: 7,
  };
  const a = buildEvents(args).events.map((e) => e.id);
  const b = buildEvents(args).events.map((e) => e.id);
  assert.deepEqual(a, b);
});

test('buildEvents：窗口外的事件不进来（但 undated 仍要报）', () => {
  const now = T(2026, 11, 29, 1, 0);
  const r = buildEvents({
    occurrences: [occ(30, 8 * 60, LESSON)],
    exams: [],
    notices: [],
    now,
    days: 7,
  });
  assert.equal(r.events.length, 0);
  assert.equal(r.stats.undated, 0);
});

test('eventsToICS：事件数对得上，UID 稳定，只有该有提醒的才有 VALARM', () => {
  const now = T(2026, 11, 29, 1, 0);
  const r = buildEvents({
    occurrences: [occ(1, 8 * 60, LESSON)],
    exams: [],
    notices: [{ id: 'N4', courseName: '形势与政策', title: '停课通知', content: '下周停课', insertTime: '2026-11-29T00:30:00.000Z' }],
    now,
    days: 7,
  });
  const ics = eventsToICS(r.events, { name: '测试' });

  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, r.events.length);
  assert.equal((ics.match(/END:VEVENT/g) || []).length, r.events.length);
  assert.equal((ics.match(/BEGIN:VALARM/g) || []).length, 1, '只有上课那条 alarmMin>0');

  // 时间必须用 UTC（带 Z），不能用 TZID —— 缺 VTIMEZONE 会整表偏 8 小时
  assert.match(ics, /DTSTART:\d{8}T\d{6}Z/);
  assert.doesNotMatch(ics, /TZID/);

  // 行宽：每行（按字节）不超过 75
  for (const line of ics.split('\r\n')) {
    assert.ok(Buffer.byteLength(line, 'utf8') <= 75, `超宽行：${line.slice(0, 40)}`);
  }

  // 同输入两次，UID 相同
  const again = eventsToICS(r.events, { name: '测试' });
  const uids = (s) => (s.match(/UID:[^\r]+/g) || []).join('|');
  assert.equal(uids(ics), uids(again));
});

test('diffInbox：按 id 去重，新的一条不漏、旧的一条不重', () => {
  const fresh = diffInbox(['a', 'b'], [{ id: 'a' }, { id: 'c' }, { id: 'c' }, { id: 'b' }]);
  assert.deepEqual(fresh.map((x) => x.id), ['c']);
});

test('foldLine：长中文行按字节折行，折完不超 75', () => {
  const line = `SUMMARY:${'很长的课程名称'.repeat(20)}`;
  const folded = foldLine(line);
  for (const l of folded.split('\r\n')) assert.ok(Buffer.byteLength(l, 'utf8') <= 75);
  assert.equal(folded.replace(/\r\n /g, ''), line, '折行不丢字符');
});

test('renderEvents：空清单不崩，且明确说"没有"而不是留白', () => {
  const txt = renderEvents([], { now: T(2026, 11, 29, 1, 0), days: 7 });
  assert.match(txt, /没有需要提醒的事/);
});
