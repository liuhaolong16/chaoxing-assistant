/**
 * 浏览器启动参数（`buildBrowserArgs`）单测 —— **不启动任何进程**。
 *
 * 为什么这条要测：参数决定「登录窗口在不在前台」。
 * 实测一次登录因此耗掉 8 分 16 秒（AI 一路在切窗口 / 恢复窗口 / 移开别的窗口）。
 * 如果参数逻辑埋在 launch() 里，就只能真开一次浏览器才能验——太贵，于是抽成纯函数测。
 *
 * 注意这条测的是**参数有没有带上**，不是「窗口真的到前台了」。
 * 后者只能真机看（T3.1），别把这条当成前台已验证。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildBrowserArgs } from '../src/browser/cdp.mjs';

const base = { port: 9333, profileDir: 'C:\\tmp\\cx-test' };

test('headless：带 --headless=new，不带任何窗口位置参数', () => {
  const a = buildBrowserArgs({ ...base, headless: true });
  assert.ok(a.includes('--headless=new'));
  assert.equal(a.some((x) => x.startsWith('--window-position')), false);
  assert.equal(a.includes('--new-window'), false);
});

test('**前台模式**：带上 --new-window / --start-maximized / --window-position=0,0', () => {
  const a = buildBrowserArgs({ ...base, headless: false, foreground: true });
  assert.ok(a.includes('--new-window'), '必须新开窗口');
  assert.ok(a.includes('--start-maximized'), '必须最大化——小窗口用户找不到');
  assert.ok(a.includes('--window-position=0,0'), '必须固定左上角，不能被挪到屏幕外');
  // 沿用原小窗尺寸会和最大化打架，不该同时出现
  assert.equal(a.includes('--window-size=960,700'), false);
});

test('默认有头：仍是原来的 960×700 小窗（不改变播放/刷课的行为）', () => {
  const a = buildBrowserArgs({ ...base, headless: false });
  assert.ok(a.includes('--window-size=960,700'));
  assert.equal(a.includes('--new-window'), false);
  assert.equal(a.includes('--start-maximized'), false);
});

test('offScreen：窗口挪到屏幕外', () => {
  const a = buildBrowserArgs({ ...base, headless: false, offScreen: true });
  assert.ok(a.includes('--window-position=-2500,-2500'));
});

/**
 * `cxa play --headed` 的真实行为：窗口**就在屏幕上**。
 *
 * 为什么专门钉这一条：2026-11-30 有用户抱怨「登录了还是无头浏览器、屏幕上什么都没有」，
 * 追下去发现 help 里写的是「窗口移到屏幕外」——而 `offScreen` 全仓没有任何命令真正传过，
 * `--headed` 实际是普通窗口。**文档骗了模型，模型骗了用户。**
 * 这条测的不是"代码现在对"，而是"以后别被人改回屏幕外"。
 */
test('**--headed 就是正常窗口**：不带 --headless，也不带 --window-position（窗口在屏幕上）', () => {
  const a = buildBrowserArgs({ ...base, headless: false });
  assert.equal(a.includes('--headless=new'), false, '--headed 绝不能带 headless');
  assert.equal(
    a.some((x) => x.startsWith('--window-position')),
    false,
    '--headed 且没传 offScreen 时不能有 window-position（有就说明窗口被挪走了）',
  );
  assert.ok(a.includes('--window-size=960,700'), '要有窗口尺寸，否则用户看不到内容全貌');
});

/** 负控：反向必须带 headless —— 证明上一条不是"永远为真" */
test('**负控**：默认（不加 --headed）必须带 --headless=new', () => {
  const a = buildBrowserArgs({ ...base, headless: true });
  assert.ok(a.includes('--headless=new'));
});

test('**负控**：foreground 与 offScreen 同时传，必须前台优先（不能一边要藏一边要显）', () => {
  const a = buildBrowserArgs({ ...base, headless: false, foreground: true, offScreen: true });
  assert.ok(a.includes('--window-position=0,0'), '前台优先：在屏幕内');
  assert.equal(a.includes('--window-position=-2500,-2500'), false, '不能同时挪到屏幕外');
});

test('调试端口与 profile 一定进参数（否则 CDP 连不上 / 会污染用户浏览器）', () => {
  const a = buildBrowserArgs({ ...base, headless: true });
  assert.ok(a.includes('--remote-debugging-port=9333'));
  assert.ok(a.includes('--user-data-dir=C:\\tmp\\cx-test'));
});
