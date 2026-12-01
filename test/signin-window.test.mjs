// 签到时间窗判定：按课表推「值得查一次的时段」。
// 标准：老师基本都在上课前后发签到；窗口只用于省轮询，不用于断言「一定有签到」。
import test from 'node:test';
import assert from 'node:assert/strict';
import { signinWindows, windowState, hhmmToMinutes, minutesToHHMM } from '../src/api/schedule.mjs';

test('时间换算：HH:MM ↔ 分钟，解析不出返回 null（不猜）', () => {
  assert.equal(hhmmToMinutes('08:00'), 480);
  assert.equal(hhmmToMinutes('8:05'), 485);
  assert.equal(hhmmToMinutes('23:59'), 1439);
  assert.equal(hhmmToMinutes(''), null);
  assert.equal(hhmmToMinutes('第二节课'), null);
  assert.equal(hhmmToMinutes('25:00'), null, '小时越界要拒绝');
  assert.equal(minutesToHHMM(480), '08:00');
  assert.equal(minutesToHHMM(485), '08:05');
});

test('单节课：窗口 = [开始−15, 结束+15]', () => {
  const w = signinWindows([{ name: '储能原理', start: '10:10', end: '11:00' }]);
  assert.equal(w.length, 1);
  assert.equal(w[0].start, '09:55');
  assert.equal(w[0].end, '11:15');
  assert.deepEqual(w[0].names, ['储能原理']);
});

test('连堂课（间隔 10 分钟）必须合并成一个窗，不是两个', () => {
  const w = signinWindows([
    { name: '习概', start: '08:00', end: '08:50' },
    { name: '习概', start: '09:00', end: '09:50' },
  ]);
  assert.equal(w.length, 1, '间隔小于 before+after 时应合并');
  assert.equal(w[0].start, '07:45');
  assert.equal(w[0].end, '10:05');
  assert.deepEqual(w[0].names, ['习概', '习概']);
});

test('间隔很大时保持两个窗，并按开始时间排序', () => {
  const w = signinWindows([
    { name: '下午', start: '14:00', end: '15:40' },
    { name: '早课', start: '08:00', end: '09:40' },
  ]);
  assert.equal(w.length, 2);
  assert.equal(w[0].start, '07:45');
  assert.equal(w[1].start, '13:45');
});

test('坏数据跳过：没有时间 / 结束早于开始 / 空列表', () => {
  assert.deepEqual(signinWindows([]), []);
  assert.deepEqual(signinWindows([{ name: 'x' }]), []);
  assert.deepEqual(signinWindows([{ name: 'x', start: '09:00', end: '09:00' }]), []);
  assert.deepEqual(signinWindows([{ name: 'x', start: '11:00', end: '10:00' }]), []);
  assert.deepEqual(signinWindows(null), []);
});

test('边界截断：凌晨课不会算出负时间，晚课不会超过 24:00', () => {
  const early = signinWindows([{ name: 'x', start: '00:05', end: '00:50' }], { before: 15, after: 15 });
  assert.equal(early[0].start, '00:00', '开始早于 before 时应截到 00:00，不能为负');
  const late = signinWindows([{ name: 'x', start: '23:00', end: '23:50' }], { before: 15, after: 15 });
  assert.equal(late[0].endMin, 1440, '结束超过 24:00 时截到 1440');
});

test('windowState：在窗内 / 窗之前 / 全部过完 三种状态', () => {
  const w = signinWindows([{ name: 'a', start: '10:00', end: '10:50' }]); // 09:45-11:05
  const inside = windowState(w, hhmmToMinutes('10:30'));
  assert.equal(inside.inWindow, true);
  assert.equal(inside.current.start, '09:45');

  const before = windowState(w, hhmmToMinutes('09:00'));
  assert.equal(before.inWindow, false);
  assert.equal(before.next.start, '09:45');
  assert.equal(before.minutesUntilNext, 45);

  const after = windowState(w, hhmmToMinutes('12:00'));
  assert.equal(after.inWindow, false);
  assert.equal(after.next, null);
  assert.equal(after.minutesUntilNext, null, '今天没窗了要显形为 null，不是 0');
});

// 负控：把合并逻辑去掉（每个 span 各成一个窗）时，上面「连堂课只有一个窗」的断言必须变红。
test('负控：连堂课的数据本身是两段，合并才得到一段', () => {
  const lessons = [
    { name: 'x', start: '08:00', end: '08:50' },
    { name: 'x', start: '09:00', end: '09:50' },
  ];
  const merged = signinWindows(lessons);
  const unmerged = signinWindows(lessons, { before: 0, after: 0 }); // 0 容差时两段不相接
  assert.equal(merged.length, 1);
  assert.equal(unmerged.length, 2, '容差为 0 时两段相接不上 —— 说明合并确实按容差在起作用');
});
