/**
 * 「必须在本机跑」的守卫单测。
 *
 * 为什么要测：这条守则是防"白干"的——
 * 在云沙箱里起浏览器，播到一半沙箱被回收，平台记账断一段、本地证据也丢了，
 * 用户只会看到"进度没涨"。所以宁可开跑前就报错，也不能默默在错的地方跑。
 *
 * 判定本身平台相关（Windows/macOS 桌面不该被拦），用注入环境测，不依赖真机。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeBrowserEnv, assertLocalBrowser } from '../src/browser/chrome.mjs';

test('describeBrowserEnv：返回结构化判定，Windows/macOS 不会被判成云', () => {
  const env = describeBrowserEnv();
  assert.equal(typeof env.platform, 'string');
  assert.equal(typeof env.likelyCloud, 'boolean');
  if (process.platform === 'win32' || process.platform === 'darwin') {
    assert.equal(env.likelyCloud, false);
  }
});

test('assertLocalBrowser：Linux 无图形显示 → 拒跑，报错说清"切回本机"', () => {
  const fake = { platform: 'linux', linuxNoDisplay: true, container: false, sandboxEnv: false, likelyCloud: true };
  assert.throws(
    () => assertLocalBrowser({ env: fake }),
    (e) => {
      assert.match(e.message, /你自己的电脑/);
      assert.match(e.message, /本机/);
      assert.match(e.message, /虚拟桌面/);
      assert.match(e.message, /CXA_ALLOW_CLOUD=1/);
      return true;
    },
  );
});

test('assertLocalBrowser：容器里同理（有 Chrome 也拦）', () => {
  const fake = { platform: 'linux', linuxNoDisplay: false, container: true, sandboxEnv: false, likelyCloud: true };
  assert.throws(() => assertLocalBrowser({ env: fake }), /容器内/);
});

test('assertLocalBrowser：显式放行（调试/CI）不拦，但把环境返回给调用方', () => {
  const fake = { platform: 'linux', linuxNoDisplay: true, container: false, sandboxEnv: false, likelyCloud: true };
  const env = assertLocalBrowser({ env: fake, allowCloud: true });
  assert.equal(env.likelyCloud, true);
});

test('assertLocalBrowser：本机桌面直接通过', () => {
  const fake = { platform: 'win32', linuxNoDisplay: false, container: false, sandboxEnv: false, likelyCloud: false };
  const env = assertLocalBrowser({ env: fake });
  assert.equal(env.likelyCloud, false);
});
