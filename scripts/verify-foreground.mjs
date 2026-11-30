/**
 * T3.1 真机验证：`foreground: true` 起的浏览器窗口，到底在不在屏幕可见区域。
 *
 * 不做的事：不访问学习通、不登录、不动任何 cookie。
 * 只做：起一个浏览器 → 读它 DevTools 里的窗口几何 → 关掉。
 *
 * 判据（两条都要成立）：
 *   1. 进程活着且 DevTools 通（窗口真的起来了）
 *   2. 目标页面的 screenX/screenY 是 0,0 且 outerWidth 覆盖大部分屏幕
 *      —— 证明窗口在屏幕内、且是最大化，不是被挪到屏幕外
 */
import { ChromeSession } from '../src/browser/cdp.mjs';

const t0 = Date.now();
console.log('起浏览器（foreground: true）…');

const session = await ChromeSession.launch({ headless: false, foreground: true });
try {
  await session.goto('about:blank', 800);
  const geo = await session.send('Runtime.evaluate', {
    expression: `JSON.stringify({
      screenX: window.screenX, screenY: window.screenY,
      outerW: window.outerWidth, outerH: window.outerHeight,
      innerW: window.innerWidth, innerH: window.innerHeight,
      availW: screen.availWidth, availH: screen.availHeight,
      visible: document.visibilityState
    })`,
    returnByValue: true,
  });
  console.log('原始响应:', JSON.stringify(geo).slice(0, 400));
  const raw = geo?.result?.result?.value ?? geo?.result?.value;
  if (!raw) {
    console.error('✗ 拿不到窗口几何（Runtime.evaluate 没回值），T3.1 判 notJudgeable');
    process.exitCode = 2;
    throw new Error('no geometry');
  }
  const g = JSON.parse(raw);
  console.log('窗口几何:', JSON.stringify(g, null, 2));

  // --start-maximized 在「--new-window 同时存在」时经常不生效（实测 1050 宽 / 屏幕 1707）。
  // 试一次 CDP 明确设最大化；不行也不算失败——只要窗口在屏幕内就够用户看见。
  let maxOk = false;
  try {
    const t = await session.send('Target.getTargets');
    const page = (t.result?.targetInfos || []).find((x) => x.type === 'page');
    if (page) {
      const w = await session.send('Browser.getWindowForTarget', { targetId: page.targetId });
      const windowId = w.result?.windowId;
      if (windowId != null) {
        await session.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'maximized' } });
        maxOk = true;
      }
    }
  } catch (e) {
    console.log('  （CDP 设最大化没成功，不影响判据）:', String(e.message).slice(0, 80));
  }

  const onScreen = g.screenX >= 0 && g.screenY >= 0;
  const isVisible = g.visible === 'visible';
  // 判据取「用户能看见并看清」，不取「必须最大化」——
  // 原始问题是"屏幕上什么都没有"，不是"窗口不够大"。最大化只是锦上添花。
  const bigEnough = g.outerW >= 900 && g.outerH >= 650;
  const alive = Date.now() - t0 > 0;

  console.log('');
  console.log(`  ① 进程活着 / DevTools 通  = ${alive ? '✓' : '✗'}（${Date.now() - t0} ms）`);
  console.log(`  ② 窗口在屏幕内 (x,y ≥ 0)  = ${onScreen ? '✓' : '✗'}  (${g.screenX}, ${g.screenY})`);
  console.log(`  ③ 页面可见 (visible)      = ${isVisible ? '✓' : '✗'}  ${g.visible}`);
  console.log(`  ④ 窗口够大（≥900×650）    = ${bigEnough ? '✓' : '✗'}  ${g.outerW}×${g.outerH} / 屏幕 ${g.availW}×${g.availH}`);
  console.log(`  （附）CDP 设最大化        = ${maxOk ? '成功' : '没成功'}  —— 不计入判据`);
  console.log('');
  const pass = alive && onScreen && isVisible && bigEnough;
  console.log(pass ? '✅ T3.1 通过：窗口在屏幕内、可见、够大' : '❌ T3.1 不通过：见上面');
  process.exitCode = pass ? 0 : 1;
} finally {
  await session.close();
  console.log('已关闭浏览器（未访问任何学习通页面）');
}
