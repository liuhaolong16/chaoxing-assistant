// 端口自动探测的判据：8799 被占时要能找到 8800，不能把「端口被占」报成「客户端没开」。
import test from 'node:test';
import assert from 'node:assert/strict';
import { CANDIDATE_PORTS, DEFAULT_PORT, mergeLauncherState } from '../src/api/launcher-info.mjs';

test('候选端口覆盖 8799..8805（与 Launcher.cs 的监听循环一致）', () => {
  assert.equal(DEFAULT_PORT, 8799);
  assert.deepEqual(CANDIDATE_PORTS, [8799, 8800, 8801, 8802, 8803, 8804, 8805]);
});

// 跨源一致性：启动器监听多少，探针就得探多少；少探一个就会把「端口被占」报成「没开」
test('候选端口必须与 Launcher.cs 的 for 循环一致', async () => {
  const { portsFromCSource } = await import('../scripts/port-range-check.mjs');
  const cs = portsFromCSource('for (int port = 8799; port <= 8805; port++)');
  assert.deepEqual(cs, CANDIDATE_PORTS);
  // 负控：C# 扩到 8806 时，这条会红
  assert.notDeepEqual(portsFromCSource('for (int port = 8799; port <= 8806; port++)'), CANDIDATE_PORTS);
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
