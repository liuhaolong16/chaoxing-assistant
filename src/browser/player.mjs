/**
 * 知识点内容页的播放器。
 *
 * 设计原则：
 *   - 只驱动页面播放，不构造任何写接口请求
 *   - 平台是否把任务点标记为完成，不由本模块决定，也不做任何伪造
 *   - 所有选择器集中在本文件顶部，平台改版时只改这里
 */
import { cardsUrl } from '../api/chapters.mjs';

export const SELECTORS = {
  /** 视频模块 iframe 的 src 特征 */
  videoModule: 'modules/video',
  /** 从 iframe src 里提取模块名的正则 */
  moduleRegex: /modules\/([a-zA-Z0-9_]+)\//,
  /** 任务点图标 */
  jobIcon: '[class*="ans-job-icon"]',
  /**
   * 任务点「已完成」标记。**平台有两种写法，必须都认**（2026-11-28 实测）：
   *
   *   ans-job-icon-clear   —— 视频类任务点（挂在图标上）
   *   ans-job-finished     —— 文档类任务点（挂在容器 ans-attach-ct 上，
   *                           且**同时**有一个空的 `ans-job-icon ` 图标）
   *
   * 只写前者时，电化学原理（全是文档）的 clear 永远是 0，
   * 看起来像「一个都没完成」，实际上 7 个都完成了。
   */
  jobClear: '[class*="ans-job-icon-clear"], [class*="ans-job-finished"]',
  jobFinish: '[class*="ans-job-icon-finish"]',
  /** 需要点掉的弹窗按钮文案 */
  modalButtonText: /^(确定|继续学习|继续|知道了|是的|好)$/,
  /** 学生端章节链接 */
  chapterLink: '[onclick*="toOld"]',
};

/** 已知模块类型 → 人类可读分类 */
const MODULE_LABELS = {
  video: 'video',
  audio: 'audio',
  pdf: 'document',
  ppt: 'document',
  doc: 'document',
  work: 'assignment',
  exam: 'exam',
  insertbbs: 'discussion',
  live: 'live',
};

export function classifyModule(name) {
  return MODULE_LABELS[String(name || '').toLowerCase()] || 'other';
}

/**
 * 把 RegExp 转成可以安全嵌入注入脚本的表达式。
 *
 * 不能直接用 `${re.source}`：
 *   `.source` 不含前后的 `/`，拼进代码就变成 `^(确定|...)$.test(t)` —— 语法错误。
 * 必须经 JSON.stringify 包成字符串再 new RegExp。
 */
export function regexLiteral(re) {
  return `new RegExp(${JSON.stringify(re.source)}, ${JSON.stringify(re.flags || '')})`;
}

/**
 * 读取当前知识点页的任务点结构。
 */
export async function inspectKnowledge(session) {
  const raw = await session.evaluate(`JSON.stringify((() => {
    const iframes = [...document.querySelectorAll('iframe')];
    const modules = iframes.map(function (f) {
      const src = String(f.src || f.getAttribute('src') || '');
      const m = src.match(${regexLiteral(SELECTORS.moduleRegex)});
      return m ? m[1].toLowerCase() : null;
    }).filter(Boolean);

    const videoFrame = iframes.find(function (f) {
      return String(f.src || '').indexOf('${SELECTORS.videoModule}') !== -1;
    });
    let video = { found: false, duration: null, paused: null };
    if (videoFrame && videoFrame.contentDocument) {
      const v = videoFrame.contentDocument.querySelector('video');
      if (v) {
        video = {
          found: true,
          duration: Number.isFinite(v.duration) ? v.duration : null,
          paused: v.paused
        };
      }
    }

    return {
      modules: modules,
      hasVideo: modules.indexOf('video') !== -1 || video.found,
      videoEl: video,
      jobState: {
        clear: document.querySelectorAll('${SELECTORS.jobClear}').length,
        finish: document.querySelectorAll('${SELECTORS.jobFinish}').length
      }
    };
  })())`);

  let parsed = null;
  try {
    parsed = JSON.parse(raw);
  } catch {
    parsed = null;
  }
  if (!parsed) {
    return {
      modules: [],
      kinds: [],
      hasVideo: false,
      videoEl: { found: false },
      jobState: { clear: 0, finish: 0 },
    };
  }
  return { ...parsed, kinds: parsed.modules.map(classifyModule) };
}

/**
 * 倍速是否「偏离」目标值（纯函数，可单测）。
 *
 * 为什么要容差：浏览器把 2 读回来可能是 2.0000001，直接 `!==` 会每个 tick 都判定偏离，
 * 于是脚本每 500ms 设一次倍速 —— 自己把自己变成抖动源。
 */
export function rateOff(current, target, eps = 0.01) {
  const c = Number(current);
  const t = Number(target);
  if (!Number.isFinite(c) || !Number.isFinite(t)) return false;
  return Math.abs(c - t) > eps;
}

/**
 * 生成「倍速守护」注入脚本。
 *
 * 为什么需要它（真实反馈）：只设一次 `playbackRate = 2` 会被打回 1.0 ——
 * 超星播放器自己会在换源、`ratechange`、重新初始化 `<video>` 时把速率重置；
 * 连播到下一个视频时视频元素是新造的，原来那个 `v` 已经失效。
 *
 * 守护做三件事：
 *   1. 监听 `ratechange`，偏离就纠回（带容差 + 次数上限，避免自己打自己无限循环）
 *   2. 每 `intervalMs` 轮询一次，重抓 `<video>`（覆盖「元素被替换」）
 *   3. 把纠正次数与当前速率暴露到 `window.__cxaRateGuard`，供 CLI 报告「被平台打回 N 次」
 */
export function rateGuardScript(target, { intervalMs = 800, maxFix = 500, windowMs = 5000, mute = true } = {}) {
  const t = Number(target) || 1;
  // 注入脚本里不写注释：①减小 CDP 载荷 ②避免任何编码/转义风险（单测断言无中文）
  return `(function () {
    var TARGET = ${t};
    var EPS = 0.01;
    var MAX_FIX = ${Number(maxFix) || 500};
    var WINDOW_MS = ${Number(windowMs) || 5000};
    var INTERVAL = ${Number(intervalMs) || 800};
    var WANT_MUTE = ${mute ? 'true' : 'false'};
    var g = window.__cxaRateGuard || (window.__cxaRateGuard = {});
    g.target = TARGET;
    g.intervalMs = INTERVAL;
    if (typeof g.fixes !== 'number') g.fixes = 0;
    if (typeof g.mutes !== 'number') g.mutes = 0;
    if (typeof g.playing !== 'boolean') g.playing = false;
    if (typeof g.last !== 'string') g.last = 'install';

    function doc() {
      // one knowledge point may host SEVERAL videos (3.1.5 has three), each iframe carries its own jobid.
      // Picking "the first video iframe" replays the same clip N times and the counter only +1.
      // startPlayback writes the target jobid to window.__cxaVideoJob; select by it.
      var want = window.__cxaVideoJob || '';
      var list = [].slice.call(document.querySelectorAll('iframe')).filter(function (f) {
        return String(f.src || '').indexOf('${SELECTORS.videoModule}') !== -1;
      });
      var ifr = null;
      if (want) {
        ifr = list.filter(function (f) { return String(f.getAttribute('jobid') || '') === String(want); })[0] || null;
      }
      if (!ifr) ifr = list[0];
      return ifr && ifr.contentDocument;
    }
    function video() {
      var d = doc();
      return d ? d.querySelector('video') : null;
    }
    function quiet(v) {
      try {
        if (WANT_MUTE && (!v.muted || v.volume !== 0)) { v.muted = true; v.volume = 0; g.mutes += 1; }
      } catch (e) {}
    }
    function enforce(reason) {
      var v = video();
      if (!v) return false;
      quiet(v);
      if (Math.abs((v.playbackRate || 1) - TARGET) > EPS) {
        var now = Date.now();
        if (!g.winStart || now - g.winStart > WINDOW_MS) { g.winStart = now; g.win = 0; }
        if (g.win >= MAX_FIX) return false;
        try { v.playbackRate = TARGET; g.fixes += 1; g.win += 1; g.last = reason; } catch (e) { return false; }
      }
      return true;
    }
    function bind() {
      var v = video();
      if (!v || v.__cxaRateBound === TARGET) return;
      v.__cxaRateBound = TARGET;
      ['ratechange', 'loadedmetadata', 'play', 'seeking'].forEach(function (ev) {
        v.addEventListener(ev, function () { setTimeout(function () { enforce(ev); }, 0); }, false);
      });
    }
    function tick() {
      g.lastTickAt = Date.now();
      bind();
      var v = video();
      g.playing = !!(v && !v.paused);
      enforce('tick');
    }
    if (g.timer) { try { clearInterval(g.timer); } catch (e) {} }
    g.timer = setInterval(function () { tick(); }, ${Number(intervalMs) || 800});
    tick();
    var out = {};
    for (var k in g) { if (k !== 'timer') out[k] = g[k]; }
    return JSON.stringify(out);
  })()`;
}

/**
 * 读当前页面身份（被踢出时用来判断「是不是被赶到登录页」）。
 *
 * 只读三项：href / title / 前 160 字正文。**不点、不提交、不读凭据**。
 */
export async function probePage(session) {
  const raw = await session.evaluate(`(function () {
    try {
      return JSON.stringify({
        href: String(location.href || ''),
        title: String(document.title || ''),
        text: (document.body ? String(document.body.innerText || '') : '').replace(/\\s+/g, ' ').slice(0, 160),
      });
    } catch (e) { return 'null'; }
  })()`);
  if (!raw || raw === 'null') return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/**
 * 开始播放（静音 + 倍速守护 + 可选断点续播），返回是否成功。
 *
 * `resumeAt`：从第几秒接着播（被踢出重入时用）。0 表示从头。
 * 只在 duration 已知时做跳转，跳到 `duration - 2` 封顶，避免「跳过头直接判结束」。
 */
export async function startPlayback(session, { rate = 1.0, jobid = '', resumeAt = 0, mute = true } = {}) {
  const base = await session.evaluate(`(async () => {
    var want = ${JSON.stringify(String(jobid || ''))};
    window.__cxaVideoJob = want;
    var list = [].slice.call(document.querySelectorAll('iframe')).filter(function (f) {
      return String(f.src || '').indexOf('${SELECTORS.videoModule}') !== -1;
    });
    var ifr = null;
    var targetNotReady = '';
    if (want) {
      ifr = list.filter(function (f) { return String(f.getAttribute('jobid') || '') === want; })[0] || null;
      // Lazy siblings: a <video> element exists but duration is NaN until the module loads the
      // media. Try to kick it (load()) and wait a bounded while; if it still never becomes ready,
      // report it honestly instead of playing the wrong clip or stalling 60s.
      try {
        var v0 = ifr && ifr.contentDocument && ifr.contentDocument.querySelector('video');
        if (v0 && (!isFinite(v0.duration) || v0.duration === 0)) {
          try { v0.load(); } catch (e) {}
          var t0 = Date.now();
          while (Date.now() - t0 < 8000) {
            await new Promise(function (r) { setTimeout(r, 250); });
            if (isFinite(v0.duration) && v0.duration > 0) break;
          }
        }
        var ready = v0 && isFinite(v0.duration) && v0.duration > 0;
        if (!ready) { targetNotReady = want; ifr = null; }
      } catch (e) { targetNotReady = want; ifr = null; }
    }
    if (!ifr) ifr = list[0];
    if (!ifr || !ifr.contentDocument) return 'no-iframe';
    const v = ifr.contentDocument.querySelector('video');
    if (!v) return 'no-video';
    if (targetNotReady) {
      // fallback to the first (loaded) clip is pointless here: it is a different task point.
      return 'target-not-ready:' + targetNotReady;
    }
    var resume = ${Number(resumeAt) || 0};
    if (resume > 0 && isFinite(v.duration) && v.duration > 0) {
      var to = Math.min(resume, Math.max(0, v.duration - 2));
      if (to > 0) {
        try {
          v.currentTime = to;
          var t1 = Date.now();
          while (Date.now() - t1 < 4000 && v.seeking) {
            await new Promise(function (r) { setTimeout(r, 100); });
          }
        } catch (e) {}
      }
    }
    v.muted = ${mute ? 'true' : 'false'};
    v.volume = ${mute ? 0 : 1};
    try { v.playbackRate = ${Number(rate) || 1}; } catch (e) {}
    try { await v.play(); } catch (e) { return 'rejected: ' + e.message; }
    return 'ok';
  })()`);
  if (base !== 'ok') return base;
  // 播放起来之后再装守护：先设一次，再由守护在后台持续纠回。
  // **装完立刻回读**：装不上就要显形说原因，不能让「其实一直 1x」看起来像正常。
  const installed = await session
    .evaluate(rateGuardScript(rate))
    .then((r) => {
      try {
        const g = JSON.parse(String(r));
        return { ok: true, target: g.target };
      } catch {
        return { ok: false, reason: `注入返回不可解析：${String(r).slice(0, 120)}` };
      }
    })
    .catch((e) => ({ ok: false, reason: String(e?.message || e).slice(0, 160) }));
  if (!installed.ok) return `guard-failed: ${installed.reason}`;
  return 'ok';
}

/**
 * 读回倍速守护的统计：`{target, fixes, playing, alive}`。
 * `fixes` 就是「被平台打回多少次、我纠回多少次」——这个数字要报给用户，不能自己吞掉。
 * `alive` 是心跳判据：`lastTickAt` 距今超过 3 个 interval 就说明轮询已经死了
 * （页面清了 setInterval、或守护对象被覆盖但 window 还留着）。只看「对象在不在」
 * 会把「timer 已死」误判成「守护正常」，然后一直 1x 播下去。
 */
export async function readRateGuard(session) {
  const raw = await session.evaluate(`(function () {
    try {
      var g = window.__cxaRateGuard;
      if (!g) return 'null';
      var out = {};
      for (var k in g) { if (k !== 'timer') out[k] = g[k]; }
      out.alive = !!(g.lastTickAt && Date.now() - g.lastTickAt < (g.intervalMs || 800) * 3);
      return JSON.stringify(out);
    } catch (e) { return 'null'; }
  })()`);
  if (!raw || raw === 'null') return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/**
 * 读取页面级静音自检报告。
 * 返回 null 表示注入脚本未生效（此时只有进程级 --mute-audio 兜底，应当视为不可信）。
 */
export async function checkSilence(session) {
  const raw = await session.evaluate(`(function () {
    try {
      if (typeof window.__cxCheckSilence !== 'function') {
        return JSON.stringify({ installed: false, silent: false, media: [], problems: ['静音脚本未注入'] });
      }
      var r = window.__cxCheckSilence();
      r.installed = true;
      return JSON.stringify(r);
    } catch (e) {
      return JSON.stringify({ installed: false, silent: false, media: [], problems: [String(e && e.message)] });
    }
  })()`);
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** 一次监督采样：关弹窗、必要时恢复播放、返回进度 */
export async function samplePlayback(session) {
  const raw = await session.evaluate(`(async () => {
    let dismissed = false;
    const docs = [document];
    for (const f of document.querySelectorAll('iframe')) {
      try { if (f.contentDocument) docs.push(f.contentDocument); } catch (e) {}
    }
    for (const d of docs) {
      try {
        const btns = [...d.querySelectorAll('a,button,div,span')].filter(function (el) {
          const t = (el.innerText || '').trim();
          return ${regexLiteral(SELECTORS.modalButtonText)}.test(t) && el.offsetParent !== null;
        });
        if (btns.length) { btns[0].click(); dismissed = true; break; }
      } catch (e) {}
    }

    // 一个知识点可能有多个视频 iframe（3.1.5 实测 3 个）。**必须按 jobid 选**，
    // 否则采样器永远读第一个（未点亮的那个）→ 看到 t=0/? → 误判 stalled →
    // 抗踢自愈反复重入，而实际上真正在播的是第 2/3 个（2026-11-30 实测定位）。
    var wantJob = window.__cxaVideoJob || '';
    var vfrs = [...document.querySelectorAll('iframe')].filter(function (f) {
      return String(f.src || '').indexOf('${SELECTORS.videoModule}') !== -1;
    });
    var ifr = null;
    if (wantJob) {
      ifr = vfrs.find(function (f) { return String(f.getAttribute('jobid') || '') === String(wantJob); }) || null;
    }
    if (!ifr) ifr = vfrs[0];
    if (!ifr || !ifr.contentDocument) return JSON.stringify({ gone: true, dismissed: dismissed });
    const v = ifr.contentDocument.querySelector('video');
    if (!v) return JSON.stringify({ gone: true, dismissed: dismissed });

    if (v.paused && v.currentTime > 0 && !v.ended) {
      v.muted = true;
      try { await v.play(); } catch (e) {}
    }
    var silence = null;
    try { if (typeof window.__cxCheckSilence === 'function') silence = window.__cxCheckSilence(); } catch (e) {}

    return JSON.stringify({
      currentTime: v.currentTime,
      duration: Number.isFinite(v.duration) ? v.duration : null,
      ended: v.ended,
      paused: v.paused,
      muted: v.muted,
      dismissed: dismissed,
      silence: silence
    });
  })()`);

  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** 立刻暂停当前视频（静音失败时用于止血） */
async function pauseVideo(session) {
  await session.evaluate(`(function () {
    try {
      const ifr = [...document.querySelectorAll('iframe')].find(function (f) {
        return String(f.src || '').indexOf('${SELECTORS.videoModule}') !== -1;
      });
      const v = ifr && ifr.contentDocument && ifr.contentDocument.querySelector('video');
      if (v) { v.pause(); v.muted = true; v.volume = 0; }
    } catch (e) {}
  })()`);
}

/**
 * 播放一个知识点直到结束。
 * @returns {Promise<{status:'played'|'skipped'|'failed'|'stalled', kind?:string, duration?:number, seconds?:number, memo?:string, silence?:object}>}
 */
export async function playKnowledge(session, opts) {
  const {
    courseId,
    classId,
    personId,
    knowledgeId,
    jobid = '',
    rate = 1.0,
    testSeconds = 0,
    sampleMs = 5000,
    stallLimit = 12,
    /** 从第几秒接着播（被踢出后重入用；0 = 从头） */
    resumeAt = 0,
    /** 是否静音（默认静音；--sound 时传 false） */
    mute = true,
    onProgress,
  } = opts;

  await session.goto(cardsUrl({ courseId, classId, personId, knowledgeId }), 7000);

  const info = await inspectKnowledge(session);
  if (!info.hasVideo) {
    return ev({
      status: 'skipped',
      kind: info.kinds.join('+') || 'unknown',
      memo: '非视频知识点，留待人工处理',
    });
  }

  const started = await startPlayback(session, { rate, jobid, resumeAt, mute });
  if (started !== 'ok') {
    // 「目标视频还没加载出来」不是失败也不是完成，而是一个**显形的跳过**：
    // 同一知识点里第 2/3 个视频是懒加载，本轮拿不到就留给下一轮，别把它算成失败或成功。
    if (String(started).indexOf('target-not-ready:') === 0) {
      return ev({
        status: 'skipped',
        kind: 'video',
        memo: '目标视频 iframe 未加载（懒加载），本轮跳过：' + String(started).slice('target-not-ready:'.length),
      });
    }
    return { status: 'failed', kind: 'video', memo: String(started) };
  }

  // 静音自检：页面层没静音就立刻停，宁可失败也不让用户被声音打扰
  const silence = await checkSilence(session);
  if (silence && !silence.silent) {
    await pauseVideo(session);
    return ev({
      status: 'failed',
      kind: 'video',
      memo: '静音自检未通过，已暂停播放：' + (silence.problems || []).join('; '),
      silence,
    });
  }

  // 截止时间要给「倍速没生效」留余量：如果守护被冲掉、实际在 1x 播，
  // 按 2x 算出的 10 秒永远走不到 testSeconds=20 → 会误报「超时」而掩盖真因。
  const durationMs =
    testSeconds > 0
      ? (testSeconds / (rate || 1)) * 1000 + Math.max(15000, testSeconds * 1000 * 0.5)
      : ((info.videoEl.duration || 600) / (rate || 1)) * 1000 + 120000;
  const deadline = Date.now() + durationMs;
  const startedAt = Date.now();
  let lastSecond = -1;
  let stalled = 0;

  // ---- 播放证据 ----
  //
  // 为什么要记：`cxa play` 是全项目唯一允许写「学习进度」的路径，但平台侧的
  // 进度数字**别人也能改**（自己算 enc 发请求，见 docs 与 AGENT-CONTRACT 的说明）。
  // 我们没法阻止，但可以**留痕**：每次真播记一条 currentTime 曲线。
  // 之后 `cxa check` 就能判断「进度涨了，但本机没有对应播放记录」——
  // 那就不是本工具干的。
  //
  // 记什么：每次采样一条 {t, currentTime, paused}。伪造它需要模拟整条递增曲线，
  // 比「把进度数字改大」难得多。
  const samples = [];
  let durationSec = null;
  /** 最近一次读到的倍速守护统计；每次采样都读，读不到就重装 */
  let rateGuard = null;
  /** 重装次数：计时器死了/被页面冲掉后重装了几次（要报给用户，不能吞） */
  let reinstallCount = 0;

  /** 给任何 return 结果附上证据块（播放层只管采，落盘由调用方做） */
  const ev = (result) => ({
    ...result,
    evidence: {
      backedBy: 'playKnowledge',
      rate,
      startedAt,
      endedAt: Date.now(),
      sampleCount: samples.length,
      playedSec: samples.length ? samples[samples.length - 1].currentTime : 0,
      durationSec,
      // 倍速守护的实测：被平台打回几次、纠回几次，以及被页面冲掉后重装了几次。
      // 这个数字必须报出来——否则「二倍速其实一直在 1x 播」是看不见的。
      rateGuard: rateGuard ? { ...rateGuard, reinstalls: reinstallCount } : null,
      samples,
    },
  });

  let tick = 0;
  /** 最近一次「视频还在」的采样：元素消失后靠它判断是播完还是被中断 */
  let lastKnown = null;

  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, sampleMs));
    const sample = await samplePlayback(session);
    if (!sample) continue;

    // 每次采样都读一次倍速守护（一次 CDP 调用，代价可忽略）。
    // 不能每 5 次读：短跑（--test-seconds）只采到 1-2 个点就结束，永远读不到统计。
    tick += 1;
    {
      const g = await readRateGuard(session).catch(() => null);
      // alive=false 与 null 一样要重装：对象还在但轮询已经死了（页面清了 setInterval），
      // 再按「守护正常」处理就一直是 1x。
      if (g && g.alive !== false) {
        rateGuard = g;
      } else {
        // 读不到 = 页面已经导航/重载，window 上的守护被冲掉了；
        // alive=false = timer 被页面清掉了。
        // 这正是「倍速掉回 1x」的真身：不是设不上，是**装完之后页面又刷新/清了定时器**。
        reinstallCount += 1;
        await session.evaluate(rateGuardScript(rate, { mute })).catch(() => null);
        rateGuard = { target: rate, fixes: 0, lost: true };
      }
    }

    if (!sample.gone) {
      if (sample.duration) durationSec = Math.round(Number(sample.duration));
      lastKnown = {
        currentTime: Number(sample.currentTime) || 0,
        duration: Number(sample.duration) || null,
        ended: sample.ended === true,
      };
      samples.push({
        t: Math.round((Date.now() - startedAt) / 100) / 10,
        currentTime: Math.round((Number(sample.currentTime) || 0) * 10) / 10,
        paused: sample.paused === true,
      });
    }

    if (sample.gone) {
      // **不能默认当「播完」**：iframe 消失有三种来源——正常播完（轮到下一个/页面换卡）、
      // 被踢出（跳登录页 / 跳课程首页 / 多端登录提示）、页面自己刷新。
      // 这里只记事实（页面落点 + 最后已知进度），「算不算播完」交给 recover.mjs 判。
      const page = await probePage(session);
      return ev({
        status: 'played',
        kind: 'video',
        duration: info.videoEl.duration,
        seconds: Math.round((Date.now() - startedAt) / 1000),
        memo: '元素消失（中断或结束，由 recover 层判定）',
        gone: true,
        page,
        lastKnown,
      });
    }

    const current = Math.floor(sample.currentTime || 0);
    if (current === lastSecond) stalled += 1;
    else stalled = 0;
    lastSecond = current;

    if (onProgress) {
      onProgress({
        currentTime: current,
        duration: sample.duration ? Math.round(sample.duration) : null,
        dismissed: sample.dismissed,
        paused: sample.paused,
      });
    }

    if (testSeconds > 0 && current >= testSeconds) {
      // 状态不能写 'played'：试跑只播了 N 秒，任务点**没完成**。
      // 早先这里返回 'played'，上游按「播完」计进 handled，于是
      // `--test-seconds 20` 会报「完成 1 个」—— 而那个点其实没做完。
      // 这是状态撒谎：数字有了但语义错了，用户会以为任务点过了。
      return ev({
        status: 'partial',
        kind: 'video',
        duration: sample.duration,
        seconds: Math.round((Date.now() - startedAt) / 1000),
        memo: `试跑到 ${current}s（未播完，不算任务点完成）`,
      });
    }
    if (sample.ended || (sample.duration && current >= sample.duration - 1)) {
      return ev({
        status: 'played',
        kind: 'video',
        duration: sample.duration,
        seconds: Math.round((Date.now() - startedAt) / 1000),
      });
    }
    if (stalled >= stallLimit) {
      return ev({
        status: 'stalled',
        kind: 'video',
        duration: sample.duration,
        seconds: Math.round((Date.now() - startedAt) / 1000),
        memo: `${(stalled * sampleMs) / 1000}s 无进展`,
      });
    }
  }

  return { status: 'failed', kind: 'video', memo: '超时' };
}
