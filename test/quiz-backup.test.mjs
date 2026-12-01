// 交卷留底的判据：字段齐、文件名合法可排序、能读回、别把别人的 JSON 当自家格式。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeBackup, backupName, writeBackup, readBackup } from '../src/api/quiz-backup.mjs';

const NOW = new Date(2026, 11, 1, 15, 30, 5).getTime();

test('留底对象：字段固定，且带「怎么重交」的一行提示', () => {
  const b = makeBackup({
    url: 'https://mooc1.example/api/work?workId=1',
    kid: 1244315078,
    answers: { 1: 'A', 2: 'B' },
    questions: [{ no: 1, stem: '题一', options: [{ k: 'A', t: 'x' }] }],
    now: NOW,
  });
  assert.equal(b.schema, 'cxstudy.quiz-backup.v1');
  assert.equal(b.savedAt, new Date(NOW).toISOString());
  assert.deepEqual(b.answers, { 1: 'A', 2: 'B' });
  assert.equal(b.questions[0].stem, '题一');
  assert.match(b.reSubmitHint, /cxa quiz --url/);
  assert.match(b.reSubmitHint, /--submit/);
});

test('文件名：时间戳到秒、可排序、不含非法字符', () => {
  const n = backupName(NOW, '现代仪器分析 第五章');
  assert.equal(n, 'quiz-20261201-153005-现代仪器分析_第五章.json');
  assert.ok(!/[\\/:*?"<>|]/.test(n), '不能出现 Windows 非法字符');
  const n2 = backupName(NOW);
  assert.equal(n2, 'quiz-20261201-153005.json', '没有标签时不留多余横杠');
});

test('写盘 + 读回：内容一致，且能直接喂给 --submit', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cxa-qb-'));
  try {
    const payload = makeBackup({ url: 'u', answers: { 3: 'C' }, now: NOW });
    const file = writeBackup(dir, payload, NOW, 'test');
    assert.ok(fs.existsSync(file));
    const back = readBackup(file);
    assert.equal(back.ok, true);
    assert.deepEqual(back.data.answers, { 3: 'C' });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('读回：裸的 {题号:选项} 也认（兼容手写档）', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cxa-qb2-'));
  try {
    const f = path.join(dir, 'hand.json');
    fs.writeFileSync(f, JSON.stringify({ 1: 'A', 2: 'D' }), 'utf8');
    const r = readBackup(f);
    assert.equal(r.ok, true);
    assert.equal(r.data.legacy, true);
    assert.deepEqual(r.data.answers, { 1: 'A', 2: 'D' });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// 负控：别人的 JSON（没有 schema、值也不是字符串）不能被当成本工具的留底
test('负控：不合格式的文件必须被拒，而不是「读出来是空答案」', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cxa-qb3-'));
  try {
    const f = path.join(dir, 'other.json');
    fs.writeFileSync(f, JSON.stringify({ hello: 1, nested: { a: 2 } }), 'utf8');
    const r = readBackup(f);
    assert.equal(r.ok, false);
    assert.match(r.reason, /留底格式/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
