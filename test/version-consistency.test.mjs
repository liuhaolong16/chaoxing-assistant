import test from 'node:test';
import assert from 'node:assert/strict';
import { readVersions, checkVersions, bumpSemver } from '../scripts/bump-version.mjs';

test('版本号：三处源头必须一致（package / manifest / contract）', () => {
  const r = checkVersions();
  assert.equal(
    r.ok,
    true,
    `版本漂移：${JSON.stringify(r.versions)} —— 跑 node scripts/bump-version.mjs <patch|minor|major> 修`,
  );
});

test('版本号：三处都必须读得到（缺失 ≠ 空串）', () => {
  const v = readVersions();
  for (const [k, val] of Object.entries(v)) {
    assert.match(String(val ?? ''), /^\d+\.\d+\.\d+$/, `${k} 读不到合法版本号：${val}`);
  }
});

test('bumpSemver：patch / minor / major 的进位规则', () => {
  assert.equal(bumpSemver('0.15.2', 'patch'), '0.15.3');
  assert.equal(bumpSemver('0.15.2', 'minor'), '0.16.0');
  assert.equal(bumpSemver('0.15.2', 'major'), '1.0.0');
  assert.equal(bumpSemver('9.9.9', 'patch'), '9.9.10');
  assert.equal(bumpSemver('0.15.2', '2.0.0'), '2.0.0');
});

test('bumpSemver：非法输入抛错，不静默返回原值', () => {
  assert.throws(() => bumpSemver('1.2', 'patch'), /不是 x\.y\.z/);
  assert.throws(() => bumpSemver('', 'patch'), /不是 x\.y\.z/);
  assert.throws(() => bumpSemver('1.2.3', 'minorx'), /不认识的版本类型/);
});

test('负控：把 checkVersions 换成「永远通过」，漂移夹具必须能变红', () => {
  // 证明上面那条一致性断言真的打在判据上，而不是只断言「函数存在」。
  const drifting = { package: '0.15.2', manifest: '0.15.1', contract: '0.15.0' };
  assert.equal(checkVersions(drifting).ok, false, '真判据该红');
  const alwaysPass = () => ({ ok: true, versions: drifting, drift: [] });
  assert.equal(alwaysPass(drifting).ok, true, '负控能区分：恒真实现与真判据结论相反');
});
