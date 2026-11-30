import test from 'node:test';
import assert from 'node:assert/strict';

import { playWithRecovery } from '../src/browser/recover.mjs';
import { machineInfo } from '../src/evidence/play.mjs';

const stalled = { status: 'stalled', evidence: { playedSec: 30 } };
const done = { status: 'played', gone: true, evidence: { playedSec: 600, durationSec: 600 }, lastKnown: { ended: true } };

test('让路模式：连续被踢时先等待，再续播，记下每次等待时长', async () => {
  let calls = 0;
  const kicks = [];
  const r = await playWithRecovery({}, {
    maxReentry: 3,
    reentryDelayMs: 1,
    yieldMs: 5,
    yieldMaxMs: 20,
    play: async () => {
      calls += 1;
      return calls <= 2 ? stalled : done;
    },
    onKick: (k) => kicks.push(k),
  });

  assert.equal(r.status, 'played');
  assert.equal(r.yielded, 2);
  assert.equal(kicks.length, 2);
  assert.ok(kicks[0].waitedMs >= 5, '第一次让路应按 yieldMs 等待');
  assert.ok(kicks[1].waitedMs >= kicks[0].waitedMs, '第二次让路的等待不应变短');
  assert.equal(calls, 3);
});

test('让路模式：让路次数上限是 yieldMaxMs，不无限涨', async () => {
  const waits = [];
  await playWithRecovery({}, {
    maxReentry: 3,
    reentryDelayMs: 1,
    yieldMs: 5,
    yieldMaxMs: 8,
    play: async () => stalled,
    onKick: (k) => { if (k.waitedMs) waits.push(k.waitedMs); },
  });
  assert.ok(waits.every((w) => w <= 8), '等待不得超过 yieldMaxMs：' + waits.join(','));
});

test('让路模式：一路被踢到底 → status=yielded，提示「你在别处用学习通」', async () => {
  const r = await playWithRecovery({}, {
    maxReentry: 1,
    reentryDelayMs: 1,
    yieldMs: 5,
    yieldMaxMs: 10,
    play: async () => stalled,
  });
  assert.equal(r.status, 'yielded');
  assert.match(r.memo, /让路/);
  assert.ok(r.yielded >= 1);
});

test('不传 yieldMs 时行为不变（旧路径不受影响）', async () => {
  let calls = 0;
  const r = await playWithRecovery({}, {
    maxReentry: 3,
    reentryDelayMs: 1,
    play: async () => {
      calls += 1;
      return calls <= 1 ? stalled : done;
    },
  });
  assert.equal(r.status, 'played');
  assert.equal(r.yielded, 0, '没开让路就不该有 yielded 计数');
  assert.equal(r.kicks[0].waitedMs, undefined);
});

test('machineInfo：本机被标成非云，云主机标记能识别', () => {
  const local = machineInfo({ DOUBAO_SANDBOX_TYPE: 'Local', DISPLAY: ':0' });
  assert.equal(local.cloud, false);
  assert.equal(local.sandboxType, 'Local');
  assert.ok(local.host);

  const cloud = machineInfo({ DOUBAO_SANDBOX_TYPE: 'Cloud' });
  assert.equal(cloud.cloud, true);
});
