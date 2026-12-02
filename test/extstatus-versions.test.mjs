import test from 'node:test';
import assert from 'node:assert/strict';
import { installedExtensionVersions, extensionVersionFromPath } from '../src/browser/extstatus.mjs';

/**
 * 版本来源优先级：**Preferences 里的 manifest.version ＞ Extensions/<id>/<version>/ 的目录名**。
 *
 * 这条规则来自一次实测到的自相矛盾（2026-12-02 外部评审）：
 * 同一台机器 `cxa ext status` 能报 v0.3.1，而 `cxa doctor` 说「版本未知（开发者模式加载）」——
 * doctor 当时只从目录名推版本，而解压加载的目录名根本不是版本号。
 */
test('解压加载（目录名不是版本号）时，用 Preferences 里的 manifest.version', () => {
  const found = [{ ok: true, extPath: 'D:\\some\\where\\cxstudy-ext' }]; // 目录名不可解
  const r = installedExtensionVersions(found);
  assert.deepEqual(r.versions, [], '只有路径时推不出任何版本（这是合理的兜底行为）');
  assert.equal(r.unknown, 1);

  const withVersion = [{ ok: true, extPath: 'D:\\some\\where\\cxstudy-ext', version: '0.3.1' }];
  const r2 = installedExtensionVersions(withVersion);
  assert.deepEqual(r2.versions, ['0.3.1']);
  assert.equal(r2.unknown, 0, '有 manifest.version 就不该再报未知');
});

test('商店安装时目录名就是版本号，仍能兜底取到', () => {
  const found = [{ ok: true, extPath: 'C:\\Chrome\\Extensions\\abcdefghijklmnop\\0.3.1' }];
  const r = installedExtensionVersions(found);
  assert.deepEqual(r.versions, ['0.3.1']);
  assert.equal(r.unknown, 0);
});

test('两者都拿不到时显形为 unknown，而不是当成「没有版本」', () => {
  const r = installedExtensionVersions([{ ok: true, extPath: 'C:\\Chrome\\Extensions\\xyz\\not-a-version' }]);
  assert.deepEqual(r.versions, []);
  assert.equal(r.unknown, 1, 'unknown 必须计数，调用方据此显示「版本未知」');
});

test('无效记录（ok:false）不参与版本统计', () => {
  const r = installedExtensionVersions([
    { ok: false, extPath: 'C:\\Chrome\\Extensions\\x\\0.9.9' },
    { ok: true, extPath: 'C:\\Chrome\\Extensions\\y\\0.3.1' },
  ]);
  assert.deepEqual(r.versions, ['0.3.1']);
  assert.equal(r.usable, 1);
});

test('多个 profile 版本不同会全部列出（供「已装 vX ≠ 仓库 vY」判定）', () => {
  const r = installedExtensionVersions([
    { ok: true, extPath: 'C:\\a', version: '0.3.1' },
    { ok: true, extPath: 'C:\\b', version: '0.2.9' },
    { ok: true, extPath: 'C:\\c', version: '0.3.1' },
  ]);
  assert.deepEqual(r.versions.sort(), ['0.2.9', '0.3.1']);
});

test('extensionVersionFromPath 只认「版本样」的末段', () => {
  assert.equal(extensionVersionFromPath('C:\\x\\Extensions\\abc\\1.2.3'), '1.2.3');
  assert.equal(extensionVersionFromPath('C:\\x\\Extensions\\abc\\dev'), null);
});
