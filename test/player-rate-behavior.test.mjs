/**
 * 倍速守护的**行为测试**（不是字符串断言）。
 *
 * 为什么需要：`player-rate-guard.test.mjs` 只检查脚本里"有没有" ratechange / setInterval
 * 这些字眼 —— 那只能证明代码没被删掉，证明不了「平台打回 1x 后真的能纠回来」。
 * 这里用 vm 造一个假播放器（iframe + video），让守护脚本真跑，按真实故障场景断言。
 *
 * 覆盖的真实故障（都是用户反馈「二倍速自己掉回 1x」的候选机制）：
 *   1. 平台在 ratechange 后把 1.0 设回来          —— 守护要能纠回
 *   2. video 元素被替换（连播/换源），新元素是 1x 且有声 —— 守护要重抓、重设倍速、重静音
 *   3. 页面清了 setInterval，守护的 timer 死掉     —— 守护要留下心跳，readRateGuard 要能判死
 *   4. 被反复打回超过 maxFix 次（长跑）            —— 不能永久躺平
 *   5. 守护自己设倍速触发的 ratechange 不能无限自激 —— 防递归
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';

import { rateGuardScript, readRateGuard } from '../src/browser/player.mjs';

/**
 * 造一个接近真实的页面环境：
 *   document.querySelectorAll('iframe') 返回一个 modules/video 的 iframe，
 *   iframe.contentDocument.querySelector('video') 返回当前视频对象。
 * video 的 playbackRate 是 accessor —— 赋值即触发 ratechange（真实浏览器行为）。
 * setInterval / setTimeout 由测试手动驱动（同步、可控，不用真等）。
 */
function makeEnv({ target = 2, intervalMs = 50 } = {}) {
  function makeVideo(init = {}) {
    const handlers = {};
    let rate = init.playbackRate ?? 1;
    const v = {
      muted: init.muted ?? false,
      volume: init.volume ?? 1,
      paused: false,
      ended: false,
      currentTime: 0,
      addEventListener(ev, fn) {
        (handlers[ev] || (handlers[ev] = [])).push(fn);
      },
      dispatch(ev) {
        for (const fn of handlers[ev] || []) fn();
      },
      get playbackRate() {
        return rate;
      },
      set playbackRate(x) {
        rate = x;
        v.dispatch('ratechange');
      },
    };
    return v;
  }

  let current = makeVideo({ playbackRate: 1 });
  const iframe = {
    src: 'https://mooc1.chaoxing.com/ananas/modules/video/index.html',
    contentDocument: {
      querySelector(sel) {
        return sel === 'video' ? current : null;
      },
    },
  };
  const document = {
    querySelectorAll(sel) {
      return sel === 'iframe' ? [iframe] : [];
    },
  };
  const window = {};
  const timers = { tick: null, cleared: false };
  // 可控时钟：长跑场景要模拟「打回分散在几分钟里」，而不是把 600 次压进几毫秒
  const clock = { t: Date.now() };
  const sandbox = {
    window,
    document,
    setInterval(fn) {
      timers.tick = fn;
      return 101;
    },
    clearInterval(id) {
      if (id === 101) timers.cleared = true;
    },
    setTimeout(fn) {
      fn();
      return 102;
    },
    Date: { now: () => clock.t },
    JSON,
    Math,
    Number,
    String,
    Array,
    Object,
  };

  vm.runInNewContext(rateGuardScript(target, { intervalMs }), sandbox);

  return {
    window,
    getVideo: () => current,
    setVideo: (v) => {
      current = v;
    },
    tick: () => timers.tick && timers.tick(),
    timers,
    rateOf: () => current.playbackRate,
    advance: (ms) => {
      clock.t += ms;
    },
  };
}

test('故障1：平台把倍速打回 1.0 后，ratechange 事件要立刻纠回目标值', () => {
  const env = makeEnv({ target: 2 });
  const v = env.getVideo();
  assert.equal(env.rateOf(), 2, '安装后应先到 2x');

  // 模拟平台打回：赋值 1.0 触发 ratechange（真实播放器会这么做）
  v.playbackRate = 1;
  assert.equal(env.rateOf(), 2, '平台打回 1x 后应立刻纠回 2x');

  const g = env.window.__cxaRateGuard;
  assert.ok(g.fixes >= 1, `要记下被纠回的次数，实际 fixes=${g.fixes}`);
});

test('故障1b：打回后到下一次 tick 之间也不允许停在 1x（事件驱动不能只靠轮询）', () => {
  const env = makeEnv({ target: 2, intervalMs: 5000 }); // 轮询故意放慢
  const v = env.getVideo();
  v.playbackRate = 1;
  assert.equal(env.rateOf(), 2, '不能等到 5 秒后的 tick 才纠');
});

test('故障2：video 元素被替换（连播/换源）后，新元素要重设倍速并重新静音', async () => {
  const env = makeEnv({ target: 2 });
  const old = env.getVideo();
  old.muted = true;
  old.volume = 0;

  // 平台造了一个新 video：默认 1x、带声音
  const fresh = makeFreshVideo();
  env.setVideo(fresh);
  env.tick(); // 下一个轮询

  assert.equal(env.rateOf(), 2, '新元素必须被纠到 2x');
  assert.equal(fresh.muted, true, '新元素要静音，否则连播时会突然出声');
  assert.equal(fresh.volume, 0, '音量也要压到 0');

  function makeFreshVideo() {
    const handlers = {};
    let rate = 1;
    return {
      muted: false,
      volume: 1,
      paused: false,
      ended: false,
      currentTime: 0,
      addEventListener(ev, fn) {
        (handlers[ev] || (handlers[ev] = [])).push(fn);
      },
      dispatch(ev) {
        for (const fn of handlers[ev] || []) fn();
      },
      get playbackRate() {
        return rate;
      },
      set playbackRate(x) {
        rate = x;
        this.dispatch('ratechange');
      },
    };
  }
});

test('故障3：页面清掉 setInterval 后，守护要留下心跳，readRateGuard 能判出 timer 已死', async () => {
  const env = makeEnv({ target: 2, intervalMs: 50 });
  const g = env.window.__cxaRateGuard;
  assert.ok(typeof g.lastTickAt === 'number' && g.lastTickAt > 0, '安装/每次 tick 要写心跳时间戳');

  // 模拟：页面把 timer 清了（或者守护被覆盖），心跳停在过去
  env.window.__cxaRateGuard.lastTickAt = Date.now() - 60_000;
  env.window.__cxaRateGuard.intervalMs = 50;

  const fakeSession = {
    evaluate: async (script) => vm.runInNewContext(script, { window: env.window, Date, JSON }),
  };
  const read = await readRateGuard(fakeSession);
  assert.equal(read.alive, false, '心跳超时（>3 个 interval）要判成 dead，而不是假装还活着');
  assert.equal(read.target, 2);
});

test('故障3b：timer 还活着时 readRateGuard 判 alive=true', async () => {
  const env = makeEnv({ target: 2, intervalMs: 50 });
  env.tick();
  const fakeSession = {
    evaluate: async (script) => vm.runInNewContext(script, { window: env.window, Date, JSON }),
  };
  const read = await readRateGuard(fakeSession);
  assert.equal(read.alive, true);
});

test('故障4：被反复打回超过 maxFix 次（长跑）后不能永久躺平', () => {
  const env = makeEnv({ target: 2, intervalMs: 50 });
  const v = env.getVideo();

  // 模拟长跑：平台每隔一段时间打回 1x，守护靠 tick 纠。
  // 当前实现是「总量上限 500 次」，第 501 次之后不再纠 —— 这就是「刷一半掉回 1x」。
  for (let i = 0; i < 600; i++) {
    v.playbackRate = 1; // 平台打回：直接赋值也会触发 ratechange，正好验证事件链
    env.advance(20); // 每次间隔 20ms（真实长跑是秒级，这里压缩到 12 秒总量）
    env.tick();
  }
  assert.equal(env.rateOf(), 2, '600 次打回后仍应维持在 2x，不能因为修复次数用尽而躺平');
});

test('故障5：守护自己设倍速触发的 ratechange 不能无限自激（fixes 有上限地增长）', () => {
  const env = makeEnv({ target: 2, intervalMs: 50 });
  // 安装 + 一次打回后，事件链应停下：没有平台监听时，设 2x 触发的 ratechange 再 enforce 时 current 已是 2
  env.getVideo().playbackRate = 1;
  env.tick();
  const g = env.window.__cxaRateGuard;
  assert.ok(g.fixes >= 1 && g.fixes < 50, `fixes 应有限，实际 ${g.fixes}（无限自激会爆到很大）`);
});
