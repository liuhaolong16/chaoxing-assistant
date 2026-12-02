/**
 * 「已安装扩展版本」解析的判据。
 *
 * 真值来源是 Chrome 的安装布局：`<profile>/Extensions/<id>/<version>/`。
 * 这条链接错一个字（比如把开发者模式目录当成版本号）就会给出错的诊断，
 * 所以样本要覆盖：标准路径、反斜杠、末尾斜杠、开发者模式目录、空值。
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { extensionVersionFromPath } from '../src/browser/extstatus.mjs';

test('标准 Chrome 路径 → 取最后一段版本号', () => {
  const p = 'C:\\Users\\u\\AppData\\Local\\Google\\Chrome\\User Data\\Default\\Extensions\\ifncmmbnoohhmdocfneaplcooeodiini\\0.3.1';
  assert.equal(extensionVersionFromPath(p), '0.3.1');
});

test('正斜杠与末尾斜杠都能处理', () => {
  assert.equal(extensionVersionFromPath('/home/u/.config/google-chrome/Default/Extensions/abc/0.3.1/'), '0.3.1');
});

test('开发者模式（解压加载）→ null，不猜', () => {
  assert.equal(extensionVersionFromPath('D:\\deep seek工作区3\\cxstudy-toolkit\\extension'), null);
});

test('两位版本号也认（0.3）', () => {
  assert.equal(extensionVersionFromPath('C:\\x\\Extensions\\abc\\0.3'), '0.3');
});

test('空值 / 非字符串 → null', () => {
  assert.equal(extensionVersionFromPath(''), null);
  assert.equal(extensionVersionFromPath(null), null);
  assert.equal(extensionVersionFromPath(undefined), null);
});
