/**
 * 启动器数据目录与迁移的判据。
 *
 * 这条链的真实风险不是「复制失败」，而是三种**静默**：
 *   1. 迁移把用户原有配置覆盖掉（新目录已有更新版本时）；
 *   2. 「迁移」完把旧目录整个删了 —— 那里面有官方学习通客户端的 853MB 数据；
 *   3. 用户设了 CXA_LAUNCHER_HOME，代码却仍拼 LOCALAPPDATA。
 * 所以每个用例都围绕这三条写，且都带负控式断言（数量/内容必须精确）。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { launcherDataDir, LAUNCHER_DIR_NAME } from '../src/launcher-paths.mjs';
import { migrateLauncherData, ensureLauncherData } from '../src/api/launcher-migrate.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP = process.env.CXA_TEST_TMP || path.join(ROOT, '.cxstudy-tmp', 'launcher-test');

function caseDir(name) {
  const d = path.join(TMP, name);
  fs.rmSync(d, { recursive: true, force: true });
  fs.mkdirSync(d, { recursive: true });
  return d;
}

test('默认目录名与官方客户端区分开（不再是 cxstudy）', () => {
  assert.equal(LAUNCHER_DIR_NAME, 'cxstudy-assistant');
  assert.ok(!launcherDataDir().endsWith(`${path.sep}cxstudy`), `实际：${launcherDataDir()}`);
});

test('CXA_LAUNCHER_HOME 优先于 LOCALAPPDATA', () => {
  const old = process.env.CXA_LAUNCHER_HOME;
  const oldLocal = process.env.LOCALAPPDATA;
  try {
    process.env.LOCALAPPDATA = path.join(TMP, 'fake-local');
    process.env.CXA_LAUNCHER_HOME = path.join(TMP, 'custom-home');
    assert.equal(launcherDataDir(), path.join(TMP, 'custom-home'));

    // 负控：清掉环境变量必须回到 LOCALAPPDATA 下，而不是还返回上次的值
    delete process.env.CXA_LAUNCHER_HOME;
    assert.equal(launcherDataDir(), path.join(TMP, 'fake-local', 'cxstudy-assistant'));
  } finally {
    if (old === undefined) delete process.env.CXA_LAUNCHER_HOME;
    else process.env.CXA_LAUNCHER_HOME = old;
    if (oldLocal === undefined) delete process.env.LOCALAPPDATA;
    else process.env.LOCALAPPDATA = oldLocal;
  }
});

test('迁移：只搬清单里的东西，旧目录一个文件都不删', () => {
  const base = caseDir('migrate');
  const from = path.join(base, 'legacy');
  const to = path.join(base, 'fresh');
  fs.mkdirSync(path.join(from, 'watch'), { recursive: true });
  fs.writeFileSync(path.join(from, 'launcher.json'), '{"url":"http://x"}', 'utf8');
  fs.writeFileSync(path.join(from, 'watch', 'state.json'), '{"a":1}', 'utf8');
  // 官方学习通客户端的「大文件」：迁移绝不能碰，更不能删
  fs.writeFileSync(path.join(from, 'cxstudy.exe'), 'NOT-OURS', 'utf8');
  fs.writeFileSync(path.join(from, 'unrelated.txt'), 'NOT-OURS', 'utf8');

  const r = migrateLauncherData({ from, to });
  assert.equal(r.ok, true);
  assert.deepEqual(r.copied.sort(), ['launcher.json', 'watch']);
  assert.equal(fs.readFileSync(path.join(to, 'launcher.json'), 'utf8'), '{"url":"http://x"}');
  assert.equal(fs.readFileSync(path.join(to, 'watch', 'state.json'), 'utf8'), '{"a":1}');

  // 旧目录必须原样还在（含不属于我们的文件）
  assert.equal(fs.existsSync(path.join(from, 'launcher.json')), true);
  assert.equal(fs.existsSync(path.join(from, 'cxstudy.exe')), true);
  assert.equal(fs.existsSync(path.join(from, 'unrelated.txt')), true);
  // 但不能把「别人的文件」也复制过来
  assert.equal(fs.existsSync(path.join(to, 'cxstudy.exe')), false);
  assert.equal(fs.existsSync(path.join(to, 'unrelated.txt')), false);

  // 留痕
  assert.ok(r.marker && fs.existsSync(r.marker), '旧目录应留下 .migrated-to-* 标记');
  assert.match(fs.readFileSync(r.marker, 'utf8'), /学习通/);
});

test('迁移：新目录已有同名文件时不覆盖（新的优先）', () => {
  const base = caseDir('no-overwrite');
  const from = path.join(base, 'legacy');
  const to = path.join(base, 'fresh');
  fs.mkdirSync(from, { recursive: true });
  fs.mkdirSync(to, { recursive: true });
  fs.writeFileSync(path.join(from, 'launcher.json'), 'OLD', 'utf8');
  fs.writeFileSync(path.join(to, 'launcher.json'), 'NEW', 'utf8');

  const r = migrateLauncherData({ from, to });
  assert.deepEqual(r.skipped, ['launcher.json']);
  assert.equal(fs.readFileSync(path.join(to, 'launcher.json'), 'utf8'), 'NEW');
});

test('迁移：dryRun 一个字节都不写', () => {
  const base = caseDir('dry');
  const from = path.join(base, 'legacy');
  const to = path.join(base, 'fresh');
  fs.mkdirSync(from, { recursive: true });
  fs.writeFileSync(path.join(from, 'launcher.json'), '{}', 'utf8');

  const r = migrateLauncherData({ from, to, dryRun: true });
  assert.equal(r.reason, 'dry-run');
  assert.deepEqual(r.copied, ['launcher.json']);
  assert.equal(fs.existsSync(to), false, 'dryRun 不该创建新目录');
});

test('迁移幂等 + 没有旧目录也不算失败', () => {
  const base = caseDir('idempotent');
  const from = path.join(base, 'legacy');
  const to = path.join(base, 'fresh');
  fs.mkdirSync(from, { recursive: true });
  fs.writeFileSync(path.join(from, 'launcher.json'), '{}', 'utf8');

  const r1 = migrateLauncherData({ from, to });
  assert.deepEqual(r1.copied, ['launcher.json']);
  const r2 = migrateLauncherData({ from, to });
  assert.deepEqual(r2.copied, []);
  assert.deepEqual(r2.skipped, ['launcher.json']);

  const r3 = migrateLauncherData({ from: path.join(base, 'nope'), to: path.join(base, 'nope2') });
  assert.equal(r3.ok, true);
  assert.equal(r3.reason, 'no-legacy-dir');
});

test('ensureLauncherData：已有配置就不再迁', () => {
  const base = caseDir('ensure');
  const from = path.join(base, 'legacy');
  const to = path.join(base, 'fresh');
  fs.mkdirSync(from, { recursive: true });
  fs.mkdirSync(to, { recursive: true });
  fs.writeFileSync(path.join(from, 'launcher.json'), 'OLD', 'utf8');
  fs.writeFileSync(path.join(to, 'launcher.json'), 'NEW', 'utf8');

  const r = ensureLauncherData({ from, to });
  assert.equal(r.migrated, false);
  assert.equal(r.reason, 'already-present');
  assert.equal(fs.readFileSync(path.join(to, 'launcher.json'), 'utf8'), 'NEW');
});
