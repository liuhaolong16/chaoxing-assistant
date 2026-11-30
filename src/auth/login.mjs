/**
 * 交互式登录：起一个有头浏览器，让用户手动登录，脚本只负责把 cookie 抄下来。
 *
 * 这是「别人拿到就能用」的关键——不依赖装有学习通客户端，也不需要用户懂 cookie 导出。
 */
import { ChromeSession } from '../browser/cdp.mjs';
import { saveCookies, maskCookieNames } from './cookies.mjs';

const LOGIN_URL = 'https://passport2.chaoxing.com/login';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * 等待登录完成：轮询 cookie，直到出现 _uid 与 uf。
 * @param {ChromeSession} session
 */
export async function waitForLogin(session, opts = {}) {
  const timeoutMs = opts.timeoutMs ?? 5 * 60 * 1000;
  const pollMs = opts.pollMs ?? 3000;
  const started = Date.now();
  let lastTick = 0;

  while (Date.now() - started < timeoutMs) {
    const res = await session.send('Network.getAllCookies');
    const all = res.result?.cookies || [];
    const chaoxing = all.filter((c) => /chaoxing/.test(c.domain || ''));
    const hasUid = chaoxing.some((c) => c.name === '_uid' && c.value);
    const hasUf = chaoxing.some((c) => c.name === 'uf' && c.value);

    if (hasUid && hasUf) {
      const cookies = {};
      for (const c of chaoxing) cookies[c.name] = c.value;
      return { ok: true, cookies, count: Object.keys(cookies).length };
    }

    const elapsedSec = Math.round((Date.now() - started) / 1000);
    if (opts.onTick && elapsedSec - lastTick >= 15) {
      lastTick = elapsedSec;
      opts.onTick(elapsedSec);
    }
    await sleep(pollMs);
  }

  return { ok: false, cookies: {}, count: 0, reason: 'timeout' };
}

/**
 * 启动交互式登录流程。
 *
 * ## 调用方能依赖的唯一登录判据
 * **只有本函数的返回值**（`{ok, cookieCount}`）——它内部轮询 `Network.getAllCookies`，
 * cookie 真的出现才返回 ok。调用方（含 AI）**不得**转而问用户"你登录了吗 / 贴个链接给我"：
 * 实测有模型让用户贴了 `... settings/info javascript:void(0);` 当证据，
 * 那是页面元素文本，不是任何有效凭据 —— 属于「判不了就找人要证据」的假绿。
 *
 * @param {{timeoutMs?:number, chromePath?:string, logger?:(msg:string)=>void}} [opts]
 */
export async function loginInteractive(opts = {}) {
  const log = opts.logger || ((msg) => console.log(msg));

  // foreground: 新窗口 + 最大化 + 抢一次前台。
  // 不加这个的话，宿主 AI 自己的窗口会盖住浏览器，用户和模型都找不到它 ——
  // 实测一次登录因此耗掉 8 分钟（一路在切窗口/恢复窗口/移开别的窗口）。
  const session = await ChromeSession.launch({
    headless: false,
    foreground: true,
    chromePath: opts.chromePath,
    cookies: {},
  });

  try {
    log('已打开登录窗口（已设成最大化并尽量拉到最前）。');
    log('  请在浏览器里完成学习通登录（扫码或账号密码均可）。');
    log('  如果没看到窗口：看任务栏的浏览器图标，或按 Alt+Tab —— 别去别的地方找。');
    await session.goto(LOGIN_URL, 4000);

    const result = await waitForLogin(session, {
      timeoutMs: opts.timeoutMs,
      onTick: (sec) => log(`  等待登录中… 已 ${sec}s`),
    });

    if (!result.ok) {
      throw new Error(
        '等待登录超时。窗口可能被别的窗口挡住了：看任务栏或按 Alt+Tab 找到那个浏览器。\n' +
          '  确认已登录后再跑一次即可（不用重复登录）。',
      );
    }

    const file = saveCookies(result.cookies);
    log(`登录成功，已保存 ${result.count} 个 cookie 到 ${file}`);
    log('  凭据名: ' + maskCookieNames(result.cookies).join(', '));
    // 这条不是废话：实测有用户以为「在 Edge 里扫码登录」就能让 cxa play 用上，
    // 结果 play 用的是下面这个文件、起的是临时 profile，两边完全不通。
    log('  这份登录态只有本工具用；你在 Edge/Chrome 里的登录是另一份，互不影响。');
    log('  所以在浏览器里扫码，对 cxa play 没帮助，只对「浏览器扩展」那条路有用。');
    return { ok: true, file, cookieCount: result.count };
  } finally {
    await session.close();
  }
}
