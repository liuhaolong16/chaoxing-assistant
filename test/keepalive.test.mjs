/**
 * 登录态保活判定单测。
 *
 * 为什么值得测：这层的坏法全是"静默"的——
 *   ① 明明失效了继续报"可用"，于是长任务拿着死 cookie 硬跑；
 *   ② 循环条件写错，`--minutes 480` 变成永不退出；
 *   ③ `--once` 没生效，计划任务里挂成常驻进程。
 * 真跑要联网 + 可能几百分钟，所以时钟与检查函数全部注入。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sessionStatus, formatStatus, runKeepalive } from '../src/auth/keepalive.mjs';

test('sessionStatus：本地没有 cookie 时直接判不可用，不发请求', async () => {
  const st = await sessionStatus({ cookies: {}, now: 1000 });
  assert.equal(st.ok, false);
  assert.equal(st.authenticated, false);
  assert.match(st.reason, /没有 cookie/);
  assert.equal(st.cookieCount, 0);
});

test('sessionStatus：有 cookie 但没有 _uid/uf 也算不可用（导入不完整）', async () => {
  const st = await sessionStatus({ cookies: { uf: '' , foo: 'bar' }, now: 1000 });
  assert.equal(st.ok, false);
  assert.match(st.reason, /_uid|uf/);
});

test('formatStatus：成功/失败都带时间和原因', () => {
  const ok = formatStatus({ ok: true, cookieCount: 12, at: Date.UTC(2026, 10, 30, 6, 5, 0) });
  assert.match(ok, /✓ 会话可用/);
  assert.match(ok, /cookie 12 个/);
  const bad = formatStatus({ ok: false, reason: '登录已失效', at: 0 }, 3);
  assert.match(bad, /✖/);
  assert.match(bad, /#3/);
  assert.match(bad, /登录已失效/);
});

test('runKeepalive --once：只查一次就返回', async () => {
  const calls = [];
  const r = await runKeepalive({
    once: true,
    check: async () => (calls.push(1), { ok: true, cookieCount: 5, at: 0 }),
    logger: () => {},
  });
  assert.equal(r.ok, true);
  assert.equal(r.checks, 1);
  assert.equal(calls.length, 1);
  assert.equal(r.history.length, 1);
});

test('runKeepalive --once：失效时 ok=false 并带原因（交给计划任务判退出码）', async () => {
  const r = await runKeepalive({
    once: true,
    check: async () => ({ ok: false, reason: '会话已失效', at: 0 }),
  });
  assert.equal(r.ok, false);
  assert.match(r.reason, /失效/);
});

test('runKeepalive：按 interval 走满 minutes 后停下，不会无限跑', async () => {
  let clock = 0;
  const times = [];
  const r = await runKeepalive({
    minutes: 30,
    intervalMin: 10,
    nowFn: () => clock,
    sleepFn: async (ms) => {
      clock += ms;
    },
    check: async () => (times.push(clock), { ok: true, cookieCount: 3, at: clock }),
    logger: () => {},
  });
  assert.equal(r.ok, true);
  // t=0,10,20,30 分 各一次
  assert.deepEqual(times, [0, 600000, 1200000, 1800000]);
});

test('runKeepalive：中途失效立刻停手，不再空转', async () => {
  let i = 0;
  const seq = [
    { ok: true, cookieCount: 3 },
    { ok: true, cookieCount: 3 },
    { ok: false, reason: '被踢到登录页' },
  ];
  const r = await runKeepalive({
    minutes: 120,
    intervalMin: 5,
    check: async () => seq[Math.min(i++, seq.length - 1)],
    sleepFn: async () => {},
    logger: () => {},
  });
  assert.equal(r.ok, false);
  assert.equal(r.checks, 3);
  assert.match(r.reason, /登录页/);
});

test('runKeepalive：interval 小于 1 分钟按 1 分钟算（显示与实际 sleep 必须一致）', async () => {
  let clock = 0;
  const times = [];
  await runKeepalive({
    minutes: 2,
    intervalMin: 0.5,
    nowFn: () => clock,
    sleepFn: async (ms) => {
      clock += ms;
    },
    check: async () => (times.push(clock), { ok: true, cookieCount: 1 }),
  });
  assert.deepEqual(times, [0, 60000, 120000]);
});

test('runKeepalive：minutes=0 也至少查一次（不会一次都不查就报成功）', async () => {
  let calls = 0;
  const r = await runKeepalive({
    minutes: 0,
    intervalMin: 10,
    check: async () => (calls++, { ok: true, cookieCount: 2 }),
  });
  assert.equal(r.ok, true);
  assert.equal(calls, 1);
});
