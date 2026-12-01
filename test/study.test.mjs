import test from 'node:test';
import assert from 'node:assert/strict';
import { parseEncFromLocation, studentStudyUrl, formatChapterResult, START_SOURCE, GUARD_SOURCE } from '../src/browser/study.mjs';

test('parseEncFromLocation 抓 302 里的 enc', () => {
  const loc = 'https://mooc1.chaoxing.com/mooc-ans/mycourse/studentcourse?courseId=1&clazzid=2&cpi=3&enc=b97139725133aaec069883d63f7e2639&fromMiddle=1';
  assert.equal(parseEncFromLocation(loc), 'b97139725133aaec069883d63f7e2639');
});

test('parseEncFromLocation 没 enc / 空值都返回 null', () => {
  assert.equal(parseEncFromLocation('https://x/y?courseId=1'), null);
  assert.equal(parseEncFromLocation(''), null);
  assert.equal(parseEncFromLocation(null), null);
});

test('parseEncFromLocation 不吃太短的假 enc', () => {
  assert.equal(parseEncFromLocation('https://x/y?enc=abcd'), null);
});

test('studentStudyUrl 拼的是唯一被平台认账的路径', () => {
  const u = studentStudyUrl({ courseId: 11, classId: 22, personId: 33, chapterId: 44, enc: 'abcdef0123456789' });
  assert.ok(u.startsWith('https://mooc1.chaoxing.com/mycourse/studentstudy?'));
  assert.ok(u.includes('chapterId=44'));
  assert.ok(u.includes('courseId=11'));
  assert.ok(u.includes('clazzid=22'));
  assert.ok(u.includes('cpi=33'));
  assert.ok(u.includes('mooc2=1'));
  assert.ok(u.includes('enc=abcdef0123456789'));
  assert.ok(!u.includes('/knowledge/cards'), '不能退回 cards 直链');
});

test('studentStudyUrl 缺关键参数要抛错（不许静默生成半截 URL）', () => {
  assert.throws(() => studentStudyUrl({ courseId: 1, classId: 2, personId: 3, enc: 'abcdef0123456789' }), /必需/);
  assert.throws(() => studentStudyUrl({ courseId: 1, classId: 2, personId: 3, chapterId: 4 }), /必需/);
});

test('formatChapterResult 给百分比与备注', () => {
  assert.match(formatChapterResult({ status: 'played', seconds: 60, duration: 120 }), /played 60s\/120s\(50%\)/);
  assert.match(formatChapterResult({ status: 'failed', memo: '没解码' }), /没解码/);
  assert.equal(formatChapterResult(null), '无结果');
});

test('静音是默认，--sound 才出声（页面脚本要跟着变）', () => {
  const silent = START_SOURCE(2);
  const loud = START_SOURCE(2, false);
  assert.match(silent, /v\.muted = true/);
  assert.match(loud, /v\.muted = false/);
  assert.match(loud, /playbackRate = 2/);

  assert.match(GUARD_SOURCE(2), /!== true/);
  assert.match(GUARD_SOURCE(2, false), /!== false/);
});
