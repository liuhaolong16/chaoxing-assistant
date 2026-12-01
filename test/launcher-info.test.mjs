// 客户端状态回传的判据：三态（http / file / 都没有）不许混，时间戳算不出就 null。
import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeLauncherState, DEFAULT_PORT } from '../src/api/launcher-info.mjs';

const NOW = new Date('2026-12-01T16:00:00').getTime();

test('http 通：source=http，字段原样搬过来', () => {
  const r = mergeLauncherState({
    http: {
      app: 'cxstudy-launcher',
      version: '0.22.10',
      pid: 183496,
      updatedAt: '2026-12-01 15:59:30',
      httpPort: 8799,
      config: { cid: '267033648', mute: true },
      watch: null,
    },
    now: NOW,
  });
  assert.equal(r.ok, true);
  assert.equal(r.source, 'http');
  assert.equal(r.port, 8799);
  assert.equal(r.version, '0.22.10');
  assert.equal(r.ageMs, 30000);
  assert.equal(r.stale, false);
});

test('http 不通但有文件：source=file，并给出 ageMs 让人判断新旧', () => {
  const r = mergeLauncherState({
    file: { version: '0.22.0', updatedAt: '2026-12-01 15:50:00', httpPort: 8799 },
    now: NOW,
  });
  assert.equal(r.ok, true);
  assert.equal(r.source, 'file');
  assert.equal(r.ageMs, 600000);
  assert.equal(r.stale, true, '10 分钟没刷新 = 可能已退出，要显形');
});

test('都没有：ok=false 且带原因（不许说成「没在跑」这种结论）', () => {
  const r = mergeLauncherState({ now: NOW });
  assert.equal(r.ok, false);
  assert.equal(r.source, null);
  assert.match(r.reason, /读不到客户端状态/);
  assert.ok(!/没在运行|未启动/.test(r.reason), '读不到 ≠ 没在跑，措辞不能越界');
});

test('时间戳解析不出来：ageMs 与 stale 都是 null，不假装新鲜', () => {
  const r = mergeLauncherState({ http: { version: '1.0.0', updatedAt: '不是时间' }, now: NOW });
  assert.equal(r.ageMs, null);
  assert.equal(r.stale, null);
});

test('缺字段一律 null，不编默认值', () => {
  const r = mergeLauncherState({ http: { app: 'x' }, now: NOW });
  assert.equal(r.version, null);
  assert.equal(r.pid, null);
  assert.equal(r.config, null);
});

test('默认端口是 8799（客户端写死这个，改了两边都找不到）', () => {
  assert.equal(DEFAULT_PORT, 8799);
});
