import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  parseAlive,
  readAliveFromFiles,
  judgeAlive,
  newestStorageFiles,
  storageDirFor,
  checkExtensionAlive,
} from '../src/browser/extalive.mjs';

const HEARTBEAT = {
  t: 1790000000000,
  href: 'https://mooc1.chaoxing.com/mycourse/studentstudy?chapterId=1&enc=0123456789abcdef0123456789abcdef',
  path: 'ok',
  pathOk: true,
  reason: '',
  ready: 4,
  vw: 1280,
  playing: true,
  rate: 2,
};

/** Chrome 扩展存储实测是 UTF-16LE 落盘（key 是 ASCII），这里就按两种编码各造一份 */
const utf8Blob = (obj) => Buffer.from('_cxAlive' + JSON.stringify(obj), 'utf8');
const utf16Blob = (obj) => Buffer.from('_cxAlive' + JSON.stringify(obj), 'utf16le');

test('parseAlive：UTF-8 与 UTF-16LE 两种落盘都能读出来', () => {
  for (const buf of [utf8Blob(HEARTBEAT), utf16Blob(HEARTBEAT)]) {
    const rec = parseAlive(buf.toString('utf8')) || parseAlive(buf.toString('utf16le'));
    assert.ok(rec, '两种编码至少一种要能读');
    assert.equal(rec.t, HEARTBEAT.t);
    assert.equal(rec.pathOk, true);
    assert.equal(rec.vw, 1280);
    assert.equal(rec.playing, true);
  }
});

test('parseAlive：没有 cxAlive / 没有时间戳 = 读不到，不猜', () => {
  assert.equal(parseAlive('', ), null);
  assert.equal(parseAlive('nothing here'), null);
  assert.equal(parseAlive('cxAlive {"path":"ok"}'), null, '没有 t 就不算心跳');
});

test('judgeAlive：新鲜 + 路径对 = alive；过期 = stale；没有 = never', () => {
  const rec = { ...HEARTBEAT, t: 1000000 };
  const a = judgeAlive(rec, 1000000 + 20000, 600000);
  assert.equal(a.state, 'alive');
  assert.equal(a.ageMs, 20000);

  const s = judgeAlive(rec, 1000000 + 3600000, 600000);
  assert.equal(s.state, 'stale');
  assert.match(s.why, /分钟前/);

  assert.equal(judgeAlive(null, 1, 1).state, 'never');
});

test('judgeAlive：在跑但路径不对，要把原因带出来（不是报健康）', () => {
  const rec = { ...HEARTBEAT, pathOk: false, path: 'direct', reason: '直链页（cards）：回去从章节列表点进' };
  const v = judgeAlive(rec, HEARTBEAT.t + 5000, 600000);
  assert.equal(v.state, 'alive');
  assert.match(v.why, /直链页/);
});

test('readAliveFromFiles：多份文件取时间最新的那份', () => {
  const files = [
    { p: 'old.log', mtime: 1 },
    { p: 'new.log', mtime: 2 },
  ];
  const map = {
    'old.log': utf8Blob({ ...HEARTBEAT, t: HEARTBEAT.t - 60000 }),
    'new.log': utf16Blob(HEARTBEAT),
  };
  const rec = readAliveFromFiles(files, (p) => map[p]);
  assert.equal(rec.t, HEARTBEAT.t);
});

test('newestStorageFiles：只取 .log/.ldb，坏目录返回空', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cxalive-'));
  fs.writeFileSync(path.join(dir, '000003.log'), 'x');
  fs.writeFileSync(path.join(dir, '000005.ldb'), 'y');
  fs.writeFileSync(path.join(dir, 'LOCK'), 'z');

  const got = newestStorageFiles(dir);
  assert.equal(got.length, 2, 'LOCK 要被排除');
  assert.ok(got.every((f) => /\.(log|ldb)$/.test(f.p)));
  assert.deepEqual(newestStorageFiles(path.join(dir, 'nope')), []);
});

test('storageDirFor：Local 优先，不存在给 Sync 路径（不抛错）', () => {
  const p = path.join(os.tmpdir(), 'p-' + Date.now());
  const d = storageDirFor(p, 'abcdefghijklmnopabcdefghijklmnop');
  assert.ok(/Extension Settings/.test(d));
  assert.ok(d.includes('Sync'), 'Local 不存在时给 Sync 兜底');
});

test('checkExtensionAlive：记录 ready 但没心跳 → silent（不许拿记录冒充在跑）', () => {
  const r = checkExtensionAlive({
    now: HEARTBEAT.t,
    scan: {
      profiles: [
        {
          browser: 'Chrome',
          profile: 'Default',
          dir: path.join(os.tmpdir(), 'no-such-profile-' + Date.now()),
          own: [{ id: 'abcdefghijklmnopabcdefghijklmnop', why: 'ready', ok: true }],
        },
      ],
    },
  });
  assert.equal(r.summary.verdict, 'silent');
  assert.equal(r.rows[0].state, 'never');
});

test('checkExtensionAlive：有新鲜心跳 → alive', () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cxprof-'));
  const id = 'abcdefghijklmnopabcdefghijklmnop';
  const store = path.join(profile, 'Local Extension Settings', id);
  fs.mkdirSync(store, { recursive: true });
  fs.writeFileSync(path.join(store, '000003.log'), utf16Blob(HEARTBEAT));

  const r = checkExtensionAlive({
    now: HEARTBEAT.t + 30000,
    withinMs: 600000,
    scan: { profiles: [{ browser: 'Chrome', profile: 'Default', dir: profile, own: [{ id, why: 'ready', ok: true }] }] },
  });
  assert.equal(r.summary.verdict, 'alive');
  assert.equal(r.rows[0].state, 'alive');
  assert.equal(r.rows[0].last.vw, 1280);
});
