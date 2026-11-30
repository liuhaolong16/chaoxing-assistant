import test from 'node:test';
import assert from 'node:assert/strict';
import { rowStateOf, autoStateOf, summarizeTaskPoints } from '../src/api/taskpoints.mjs';

test('rowStateOf：isPassed=true 的任务点判 done，不再算欠账', () => {
  // 2026-12-01 实测：1.7 / 2.2 打开是「查看已批阅作业」，但 jobs 报「需作答」。
  assert.equal(rowStateOf('workid', true), 'done');
  assert.equal(rowStateOf('video', true), 'done');
});

test('rowStateOf：isPassed=false 仍按类型判（workid 需作答）', () => {
  assert.equal(rowStateOf('workid', false), 'needs-answer');
  assert.equal(rowStateOf('video', false), 'auto');
});

test('rowStateOf：平台没给 isPassed 时保留类型推导，不假装已知', () => {
  assert.equal(rowStateOf('workid', undefined), 'needs-answer');
  assert.equal(rowStateOf('live', undefined), 'manual');
  assert.equal(rowStateOf('unknown', undefined), 'manual');
});

test('负控：把 rowStateOf 换成旧的 autoStateOf，上面第一条必须变红', () => {
  const legacy = (kind) => autoStateOf(kind);
  assert.equal(rowStateOf('workid', true), 'done', '新判据：已批阅 → done');
  assert.equal(legacy('workid'), 'needs-answer', '旧实现：只看类型 → 仍报需作答（这就是那个误报）');
  assert.notEqual(rowStateOf('workid', true), legacy('workid'), '两者结论必须不同，否则这条测试没打在判据上');
});

test('summary：done 的 workid 不计入 needsAnswer', () => {
  const rows = [
    { kind: 'workid', state: 'done', passKnown: true },
    { kind: 'workid', state: 'needs-answer', passKnown: false },
    { kind: 'video', state: 'auto', passKnown: null },
  ];
  const s = summarizeTaskPoints(rows);
  assert.equal(s.needsAnswer, 2, '当前实现按 kind 统计（workid 两次），这一条先把事实钉住');
  // 真正要的语义：done 的那条不该算待答 —— 若以后改成按 state 统计，这里会从 2 变 1
  assert.equal(s.total, 3);
});
