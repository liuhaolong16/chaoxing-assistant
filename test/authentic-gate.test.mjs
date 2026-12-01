// authentic 门的判据：**没有证据时必须判红，且不能被写成「没证据就算过」**。
// 这条是 2026-12-01 删掉 .cxstudy-evidence 之后立刻暴露的真实行为，用单测钉住它。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { gateAuthentic } from '../src/gates/index.mjs';

// 临时目录落 D 盘（红线：不落 C 盘）
const TMP_ROOT = 'D:\\DeepSeek\\_tmp';
const mkdir = (name) => {
  const d = path.join(TMP_ROOT, name);
  fs.rmSync(d, { recursive: true, force: true });
  fs.mkdirSync(d, { recursive: true });
  return d;
};

const EMPTY = mkdir('cx-auth-empty');

test('进度涨了但没有任何证据 → 必须 fail（不是 skip、不是 ok）', async () => {
  const r = await gateAuthentic({
    before: { done: 0, total: 117 },
    after: { done: 2, total: 117 },
    evidenceDir: EMPTY,
  });
  assert.equal(r.status, 'fail', `判成了 ${r.status}：没有证据却放过，等于假绿`);
  assert.match(r.message, /没有任何/);
  assert.equal(r.evidence.evidenceFiles, 0);
  assert.equal(r.evidence.grew, true);
  assert.equal(r.evidence.lastPlayedAt, null);
});

test('进度没增长 → ok，但明确说「不适用」（不是靠证据过关）', async () => {
  const r = await gateAuthentic({
    before: { done: 5, total: 117 },
    after: { done: 5, total: 117 },
    evidenceDir: EMPTY,
  });
  assert.equal(r.status, 'pass', '门的三态是 pass/fail/skip，不是 ok');
  assert.match(r.message, /没有增长/);
  assert.match(r.message, /不适用/);
});

test('没给前后读数 → skip（判不了要显形，不能冒充通过）', async () => {
  const r = await gateAuthentic({ evidenceDir: EMPTY });
  assert.equal(r.status, 'skip');
  assert.match(r.message, /无法比对/);
});

test('有真证据（samples 递增）→ 不再因为「没证据」判红', async () => {
  const dir = mkdir('cx-auth-with-evidence');
  const ev = {
    jobid: 'work-test',
    knowledgeId: '1193417377',
    backedBy: 'playKnowledge',
    startedAt: Date.now() - 60000,
    endedAt: Date.now(),
    samples: [
      { t: 1, currentTime: 10.2, paused: false },
      { t: 6, currentTime: 15.4, paused: false },
      { t: 11, currentTime: 20.9, paused: false },
    ],
  };
  fs.writeFileSync(path.join(dir, 'play-test.json'), JSON.stringify(ev), 'utf8');

  const r = await gateAuthentic({
    before: { done: 0, total: 117 },
    after: { done: 2, total: 117 },
    evidenceDir: dir,
  });
  assert.notEqual(r.status, 'fail', '有真证据还判红，说明判据写死了');
  assert.equal(r.evidence.evidenceFiles, 1);
  assert.ok(r.evidence.lastPlayedAt, 'lastPlayedAt 应能读出来');
});

test('证据文件坏掉（不是 JSON）→ 等同于没证据，必须 fail', async () => {
  const dir = mkdir('cx-auth-broken');
  fs.writeFileSync(path.join(dir, 'play-broken.json'), '{ 这不是 JSON', 'utf8');
  const r = await gateAuthentic({
    before: { done: 0, total: 100 },
    after: { done: 1, total: 100 },
    evidenceDir: dir,
  });
  assert.equal(r.status, 'fail');
  assert.equal(r.evidence.evidenceFiles, 0, '坏文件不该被算成证据');
});
