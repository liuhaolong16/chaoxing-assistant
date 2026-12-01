// 错题本判据：去重键、Leitner 排期、到期筛选、统计、fold、坏行可数。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  BOX_DAYS,
  wrongKey,
  nextReview,
  dueWrongs,
  wrongStats,
  addWrong,
  reviewWrong,
  readWrongs,
  foldWrongs,
} from '../src/api/wrongs.mjs';

const DAY = 86400000;
const NOW = new Date(2026, 11, 1, 15, 0, 0).getTime();

test('去重键：同课同题干（空白/大小写不同）算出同一个键；换课或换题就不同', () => {
  const a = wrongKey({ course: '现代仪器分析', q: '原子吸收法 的原理' });
  const b = wrongKey({ course: '现代仪器分析', q: '  原子吸收法 的 原理 ' });
  const c = wrongKey({ course: '现代仪器分析', q: '原子吸收法的原理', });
  assert.equal(a, b, '空白差异不该产生新键');
  assert.equal(a, c, '大小写/空格差异不该产生新键');
  assert.notEqual(a, wrongKey({ course: '高分子化学', q: '原子吸收法 的原理' }));
  assert.notEqual(a, wrongKey({ course: '现代仪器分析', q: '紫外可见吸收' }));
});

test('排期：答对进下一盒（间隔变长），答错回到第 0 盒（隔天）', () => {
  const r0 = { key: 'k', box: 0 };
  const r1 = nextReview(r0, { correct: true, now: NOW });
  assert.equal(r1.box, 1);
  assert.equal(r1.dueAt - NOW, BOX_DAYS[1] * DAY);
  const r2 = nextReview(r1, { correct: true, now: NOW });
  assert.equal(r2.box, 2);
  const back = nextReview(r2, { correct: false, now: NOW });
  assert.equal(back.box, 0, '答错必须回到 0 盒，不能继续往后滚');
  assert.equal(back.dueAt - NOW, BOX_DAYS[0] * DAY);
});

test('排期：盒子封顶，不会越界（全对到底也不崩）', () => {
  let r = { key: 'k', box: 0 };
  for (let i = 0; i < 20; i += 1) r = nextReview(r, { correct: true, now: NOW });
  assert.equal(r.box, BOX_DAYS.length - 1);
});

test('到期筛选：只有 dueAt<=now 的进 due，按到期升序；无 dueAt 的排 rest 末尾', () => {
  const { due, rest } = dueWrongs(
    [
      { key: 'a', q: 'A', dueAt: NOW - 2 * DAY },
      { key: 'b', q: 'B', dueAt: NOW + 5 * DAY },
      { key: 'c', q: 'C', dueAt: NOW - 1 * DAY },
      { key: 'd', q: 'D' },
    ],
    NOW,
  );
  assert.deepEqual(due.map((r) => r.key), ['a', 'c']);
  assert.deepEqual(rest.map((r) => r.key), ['b', 'd']);
});

test('统计：按课聚合，due/wrongStreak 分开计数', () => {
  const s = wrongStats(
    [
      { course: 'A课', box: 0, dueAt: NOW - DAY },
      { course: 'A课', box: 2, dueAt: NOW + DAY },
      { course: 'B课', box: 0 },
    ],
    NOW,
  );
  assert.equal(s.total, 3);
  assert.equal(s.due, 1);
  assert.equal(s.courses[0].course, 'A课');
  assert.equal(s.courses[0].total, 2);
  assert.equal(s.courses[0].due, 1);
  assert.equal(s.courses[0].wrongStreak, 1);
});

test('落盘：add 去重、review 回填、fold 取最新、坏行可数', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cxa-wrongs-'));
  const file = path.join(dir, 'wrongs.jsonl');
  try {
    const a = addWrong(file, { course: 'X', q: '题一' }, NOW);
    assert.equal(a.added, true);
    const dup = addWrong(file, { course: 'X', q: ' 题一 ' }, NOW);
    assert.equal(dup.added, false, '同题干必须去重');

    const rv = reviewWrong(file, a.key, true, NOW + DAY);
    assert.equal(rv.ok, true);
    assert.equal(rv.record.box, 1);

    const folded = foldWrongs(readWrongs(file).records);
    assert.equal(folded.length, 1, '同一道题只该有一条最新状态');
    assert.equal(folded[0].box, 1, 'fold 必须取到 review 后的状态');
    assert.equal(folded[0].q, '题一');

    fs.appendFileSync(file, '{坏行}\n', 'utf8');
    const back = readWrongs(file);
    assert.equal(back.badLines, 1, '坏行要计数，不能当没发生');
    assert.equal(foldWrongs(back.records).length, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('负控：空题干必须被拒（不能记一条只有空的错题）', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cxa-wrongs2-'));
  const file = path.join(dir, 'wrongs.jsonl');
  try {
    const r = addWrong(file, { course: 'X', q: '   ' }, NOW);
    assert.equal(r.ok, false);
    assert.match(r.reason, /题干/);
    assert.equal(readWrongs(file).records.length, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
