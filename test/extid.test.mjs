import test from 'node:test';
import assert from 'node:assert/strict';

import { findIdByPath, oracleIdForPath } from '../src/browser/extid.mjs';

const scan = (paths) => ({ found: paths.map((p, i) => ({ id: String.fromCharCode(97 + i).repeat(32), extPath: p, browser: 'Chrome', profile: 'Default', ok: true })) });

test('findIdByPath：路径精确命中（Windows 大小写不敏感）', () => {
  const r = scan(['D:\\cxstudy\\extension', 'D:\\elsewhere']);
  assert.equal(findIdByPath(r, 'D:\\cxstudy\\extension').length, 1);
  assert.equal(findIdByPath(r, 'd:\\CXSTUDY\\Extension').length, 1, '大小写不同也要认');
  assert.equal(findIdByPath(r, 'D:\\elsewhere').length, 1);
});

test('findIdByPath：只认全路径，不认前缀/后缀混淆', () => {
  const r = scan(['D:\\cxstudy\\extension']);
  assert.equal(findIdByPath(r, 'D:\\cxstudy').length, 0);
  assert.equal(findIdByPath(r, 'D:\\cxstudy\\extension2').length, 0);
  assert.equal(findIdByPath(r, '').length, 0);
  assert.equal(findIdByPath({ found: [] }, 'D:\\x').length, 0);
});

test('oracleIdForPath：目录不存在时明确拒绝，不起 Chrome', async () => {
  const r = await oracleIdForPath('D:\\这道目录不存在-cx-' + Date.now());
  assert.equal(r.ok, false);
  assert.match(r.reason, /目录不存在/);
});
