import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  parseProfileExtensions,
  isOwnExtension,
  judgeRow,
  scanExtensionStatus,
  formatStatus,
  LOCATION_UNPACKED,
} from '../src/browser/extstatus.mjs';

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'cxext-'));
}

function writeProfile(userData, profileName, prefs) {
  const dir = path.join(userData, profileName);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'Preferences'), JSON.stringify(prefs), 'utf8');
  return dir;
}

const PREFS = (extPath, name = '超星自动连播') => ({
  extensions: {
    settings: {
      abcdefghijklmnop: {
        location: LOCATION_UNPACKED,
        path: extPath,
        state: 1,
        manifest: { name, version: '1.0.3' },
      },
      storeext: {
        location: 1,
        path: '/nowhere/store-ext',
        state: 1,
        manifest: { name: 'Not ours' },
      },
    },
  },
});

test('parseProfileExtensions 抽出路径/开关/是否未打包', () => {
  const rows = parseProfileExtensions(JSON.stringify(PREFS('/tmp/ext')));
  assert.equal(rows.length, 2);
  const own = rows.find((r) => r.id === 'abcdefghijklmnop');
  assert.equal(own.name, '超星自动连播');
  assert.equal(own.extPath, '/tmp/ext');
  assert.equal(own.unpacked, true);
  assert.equal(own.enabled, true);
  assert.equal(rows.find((r) => r.id === 'storeext').unpacked, false);
});

test('parseProfileExtensions 遇到坏 JSON 返回空表，不抛错', () => {
  assert.deepEqual(parseProfileExtensions('{not json'), []);
  assert.deepEqual(parseProfileExtensions({}), []);
});

test('isOwnExtension 认中文名和路径特征', () => {
  assert.equal(isOwnExtension({ name: '超星自动连播', extPath: '/x/y' }), true);
  assert.equal(isOwnExtension({ name: 'Zzz', extPath: 'D:/cxstudy/extension' }), true);
  assert.equal(isOwnExtension({ name: 'Adblock', extPath: 'C:/a' }), false);
});

test('judgeRow：未解压的四种坏法都能点名', () => {
  const base = { name: 'x', extPath: '/p', enabled: true, unpacked: true, location: 4 };
  assert.equal(judgeRow(base, true).ok, true);
  assert.equal(judgeRow(base, false).why, 'path-missing');
  assert.equal(judgeRow({ ...base, enabled: false }, true).why, 'disabled');
  assert.equal(judgeRow({ ...base, extPath: '' }, true).why, 'no-path');
});

test('judgeRow：打包装的（商店/注册表）不拿 path 存在性当判据', () => {
  // 实测：商店装的 path 是相对的 `id\ver_0`，组件扩展还常指向已删除的旧版本目录，
  // 用「目录在不在」判断会全员假红
  const packed = { name: 'Dark Reader', extPath: 'ifoakfbpdcdoeenechcleahebpibofpc\\4.9.135_0', enabled: true, unpacked: false, location: 1 };
  assert.equal(judgeRow(packed, false).ok, true);
  assert.equal(judgeRow(packed, false).why, 'packed');
  const comp = { name: 'Chrome PDF Viewer', extPath: 'C:\\Program Files\\...\\resources\\pdf', enabled: true, unpacked: false, location: 5 };
  assert.equal(judgeRow(comp, false).ok, true);
});

test('judgeRow：只剩壳子的条目 = stale（已卸载残留）', () => {
  assert.equal(judgeRow({ name: '', extPath: '', version: '', location: 1 }, false).why, 'stale');
});

test('scanExtensionStatus：装了且路径在 = ready', () => {
  const root = tmpDir();
  const extDir = path.join(root, 'extension');
  fs.mkdirSync(extDir, { recursive: true });
  writeProfile(root, 'Default', PREFS(extDir));

  const r = scanExtensionStatus({ roots: [{ browser: 'Chrome', dir: root }] });
  assert.equal(r.summary.verdict, 'ready');
  assert.equal(r.summary.usable, 1);
  assert.equal(r.profiles[0].profile, 'Default');
  assert.match(formatStatus(r), /已装好/);
});

test('scanExtensionStatus：目录没了 = broken，并指出路径', () => {
  const root = tmpDir();
  const gone = path.join(root, 'moved-away');
  writeProfile(root, 'Default', PREFS(gone));

  const r = scanExtensionStatus({ roots: [{ browser: 'Chrome', dir: root }] });
  assert.equal(r.summary.verdict, 'broken');
  assert.equal(r.found[0].why, 'path-missing');
  const text = formatStatus(r);
  assert.match(text, /都用不了/);
  assert.match(text, /目录已不存在/);
});

test('scanExtensionStatus：多个 profile 只认装了的那一个', () => {
  const root = tmpDir();
  const extDir = path.join(root, 'extension');
  fs.mkdirSync(extDir, { recursive: true });
  writeProfile(root, 'Default', { extensions: { settings: {} } });
  writeProfile(root, 'Profile 1', PREFS(extDir));

  const r = scanExtensionStatus({ roots: [{ browser: 'Edge', dir: root }] });
  assert.equal(r.summary.profiles, 2);
  assert.equal(r.summary.usable, 1);
  assert.equal(r.found[0].profile, 'Profile 1');
});

test('scanExtensionStatus：条目只写在 Secure Preferences 里也能认出来', () => {
  const root = tmpDir();
  const extDir = path.join(root, 'cxstudy-assistant', 'extension');
  fs.mkdirSync(extDir, { recursive: true });
  fs.writeFileSync(path.join(extDir, 'manifest.json'), JSON.stringify({ name: '超星自动连播', version: '1.0.3' }), 'utf8');
  const dir = path.join(root, 'Default');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'Preferences'), JSON.stringify({ extensions: { settings: {} } }), 'utf8');
  // 实测形态：name/version 缺失、state 不写、location=4
  fs.writeFileSync(
    path.join(dir, 'Secure Preferences'),
    JSON.stringify({ extensions: { settings: { ifncmmbnoohh: { location: 4, path: extDir } } } }),
    'utf8',
  );

  const r = scanExtensionStatus({ roots: [{ browser: 'Chrome', dir: root }] });
  assert.equal(r.summary.verdict, 'ready');
  assert.equal(r.found[0].name, '超星自动连播', '名字从扩展目录的 manifest.json 补');
  assert.equal(r.found[0].version, '1.0.3');
});

test('scanExtensionStatus：state 缺省按启用算，显式 0 才算禁用', () => {
  const root = tmpDir();
  const extDir = path.join(root, 'extension');
  fs.mkdirSync(extDir, { recursive: true });
  const dir = path.join(root, 'Default');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'Secure Preferences'),
    JSON.stringify({ extensions: { settings: { abc: { location: 4, path: extDir, state: 0, manifest: { name: '超星自动连播' } } } } }),
    'utf8',
  );
  fs.writeFileSync(path.join(dir, 'Preferences'), JSON.stringify({ extensions: { settings: {} } }), 'utf8');

  const r = scanExtensionStatus({ roots: [{ browser: 'Chrome', dir: root }] });
  assert.equal(r.summary.verdict, 'broken');
  assert.equal(r.found[0].why, 'disabled');
});

test('scanExtensionStatus：absent', () => {
  const root = tmpDir();
  writeProfile(root, 'Default', { extensions: { settings: { x: { location: 1, path: 'p', manifest: { name: 'Other' } } } } });
  const r = scanExtensionStatus({ roots: [{ browser: 'Chrome', dir: root }] });
  assert.equal(r.summary.verdict, 'absent');
  assert.equal(r.summary.ok, false);
});
