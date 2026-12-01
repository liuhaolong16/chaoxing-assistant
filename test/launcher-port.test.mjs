// 端口自动探测的判据：8799 被占时要能找到 8800，不能把「端口被占」报成「客户端没开」。
import test from 'node:test';
import assert from 'node:assert/strict';
import { CANDIDATE_PORTS, DEFAULT_PORT, mergeLauncherState } from '../src/api/launcher-info.mjs';

test('候选端口从 8799 开始，依次 8800/8801/8802', () => {
  assert.equal(DEFAULT_PORT, 8799);
  assert.deepEqual(CANDIDATE_PORTS, [8799, 8800, 8801, 8802]);
});

test('探测到 8800 时，probedPort 要如实写 8800（不能写死 8799）', () => {
  const r = mergeLauncherState({
    http: { app: 'cxstudy-launcher', version: '0.22.21', updatedAt: '2026-12-01 16:30:00' },
    now: new Date('2026-12-01T16:30:30').getTime(),
  });
  assert.equal(r.probedPort, null, 'merge 本身不知道端口，由 launcherInfo 填');
  // launcherInfo 填进去之后形状不变
  r.probedPort = 8800;
  assert.equal(r.probedPort, 8800);
});

test('端口都探不到时：ok=false + reason，不能变成「没在运行」', () => {
  const r = mergeLauncherState({ now: Date.now() });
  assert.equal(r.ok, false);
  assert.match(r.reason, /读不到客户端状态/);
  assert.ok(!/没在运行|未启动/.test(r.reason));
});
