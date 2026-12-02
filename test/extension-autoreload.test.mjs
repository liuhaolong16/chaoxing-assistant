/**
 * 扩展自动重载（0.3.2）的静态判据 + 纯函数判据。
 *
 * 这组测试防的是「manifest 写了 background 但权限没给」「更新了但刷新所有网页」
 * 这类看起来装上了、实际不生效/会误刷的假绿。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { isCourseUrl, shouldReloadOnInstalled, COURSE_URLS } from '../extension/autoreload-policy.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'extension', 'manifest.json'), 'utf8'));
const background = fs.readFileSync(path.join(ROOT, 'extension', 'background.js'), 'utf8');

function assertManifest(m) {
  assert.equal(m.manifest_version, 3, '必须是 MV3');
  assert.ok(m.background && m.background.service_worker === 'background.js', '必须注册 background service worker');
  assert.equal(m.background.type, 'module', 'background 要按 ES module 加载（它 import 判据模块）');
  assert.ok(Array.isArray(m.permissions) && m.permissions.includes('tabs'), '必须给 tabs 权限，否则 query/reload 不生效');
  assert.ok(m.permissions.includes('storage'), '心跳与重载记录要写 chrome.storage，必须给 storage 权限');
}

test('manifest：注册了 module service worker，并给了 tabs/storage 权限', () => {
  assertManifest(manifest);
});

test('负控：缺 background 或 permissions 空 → 同一个断言必须红', () => {
  assert.throws(() => assertManifest({ manifest_version: 3, permissions: [] }), /background/);
  assert.throws(
    () => assertManifest({ manifest_version: 3, background: { service_worker: 'background.js', type: 'module' }, permissions: [] }),
    /tabs/,
  );
});

test('background 只在 install/update 时触发，且刷新前过课程页判据', () => {
  assert.match(background, /onInstalled\.addListener/, '必须监听 onInstalled');
  assert.match(background, /shouldReloadOnInstalled/, '必须用共享判据 gate，不能写成无条件 reload');
  assert.match(background, /isCourseUrl\(t\.url/, '每个标签刷新前必须过 URL 判据');
  assert.ok(!/chrome\.tabs\.query\(\s*\{\s*\}\s*\)/.test(background), '禁止 query 全部标签后无差别刷新');
  assert.ok(!/chrome\.tabs\.query\(\s*\{\s*url:\s*['"]<all_urls>/.test(background), '禁止用 <all_urls> 刷全部页面');
});

test('判据：只放行学习通课程页（3 类），别的页面都拒绝', () => {
  assert.ok(isCourseUrl('https://mooc1.chaoxing.com/mycourse/studentstudy?chapterId=1&enc=0123456789abcdef'));
  assert.ok(isCourseUrl('https://mooc1.chaoxing.com/mooc-ans/knowledge/cards?clazzid=1'));
  assert.ok(isCourseUrl('https://mooc2-ans.chaoxing.com/mooc2-ans/mycourse/stu?courseid=1'));

  assert.equal(isCourseUrl('chrome://extensions'), false);
  assert.equal(isCourseUrl('https://www.chaoxing.com/'), false, '学习通首页不是课程页，不该刷');
  assert.equal(isCourseUrl('https://mooc1.chaoxing.com/'), false);
  assert.equal(isCourseUrl('https://evil.example/mycourse/studentstudy'), false, '非学习通域名必须拒绝');
  assert.equal(isCourseUrl('not a url'), false);
  assert.equal(isCourseUrl(''), false);
});

test('触发原因：只有 install/update 自动刷；browser start / manual 不自动刷', () => {
  assert.equal(shouldReloadOnInstalled('update'), true);
  assert.equal(shouldReloadOnInstalled('install'), true);
  assert.equal(shouldReloadOnInstalled('browser_update'), false);
  assert.equal(shouldReloadOnInstalled(''), false);
  assert.equal(COURSE_URLS.length, 3);
});
