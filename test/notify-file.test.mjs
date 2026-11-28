/**
 * notify 的 file 通道单测。
 *
 * 为什么值得测：这条通道是「豆包 / 千问 / WorkBuddy / DSH 都能读」的那一条——
 * 它不依赖任何客户端互相连，只依赖一个文件。文件写没写进去、能不能读回来，
 * 是唯一需要证明的事。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { CHANNELS, notify } from '../src/notify/channels.mjs';

function tmpFile(name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cxa-notify-'));
  return path.join(dir, name);
}

test('file 通道：不需要 key 也能发，写进去的行能被读回来', async () => {
  const target = tmpFile('outbox.jsonl');
  const r = await notify({ channel: 'file', key: target, title: '课程提醒' }, '明天 08:00 博学楼B401');
  assert.equal(r.ok, true, r.reason);
  assert.equal(r.path, target);
  assert.ok(r.bytes > 0);

  const lines = fs.readFileSync(target, 'utf8').trim().split('\n');
  assert.equal(lines.length, 1);
  const rec = JSON.parse(lines[0]);
  assert.equal(rec.title, '课程提醒');
  assert.match(rec.text, /博学楼B401/);
  assert.match(rec.ts, /^\d{4}-\d{2}-\d{2}T/);
});

test('file 通道：连发两次是追加，不是覆盖', async () => {
  const target = tmpFile('outbox.jsonl');
  await notify({ channel: 'file', key: target }, '第一条');
  await notify({ channel: 'file', key: target }, '第二条');
  const lines = fs.readFileSync(target, 'utf8').trim().split('\n');
  assert.equal(lines.length, 2, '第二次发送不该把第一条冲掉');
  assert.match(lines[0], /第一条/);
  assert.match(lines[1], /第二条/);
});

test('file 通道：目录不存在时会自己建', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cxa-notify-'));
  const target = path.join(dir, 'nested', 'deeper', 'outbox.jsonl');
  const r = await notify({ channel: 'file', key: target }, 'x');
  assert.equal(r.ok, true, r.reason);
  assert.equal(fs.existsSync(target), true);
});

test('未知通道：明确报错并列出可用通道，不静默成功', async () => {
  const r = await notify({ channel: 'nope' }, 'x');
  assert.equal(r.ok, false);
  assert.match(r.reason, /unknown-channel/);
  assert.match(r.reason, /file/, '错误信息里应能看出有哪些可用通道');
});

test('需要 key 的通道：没给 key 就报 no-key，不去发空气', async () => {
  const r = await notify({ channel: 'wecom' }, 'x');
  assert.equal(r.ok, false);
  assert.match(r.reason, /no-key/);
});

test('file 通道在 CHANNELS 里登记为「不需要凭据」', () => {
  assert.equal(CHANNELS.file.needsKey, false);
  assert.ok(CHANNELS.file.label.includes('任何 AI 客户端都能读'));
});
