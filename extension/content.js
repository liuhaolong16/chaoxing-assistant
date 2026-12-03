/**
 * 超星自动连播 - content script
 *
 * all_frames=true：每个 frame 都跑一份。
 *   - 任意 frame：管自己 frame 里的 <video>（静音 + 倍速 + 播放）
 *   - 顶层 frame：额外建浮窗、找「下一节」、处理无视频时的跳过
 */
(function () {
  'use strict';

  const IS_TOP = (function () {
    try { return window.top === window; } catch (e) { return false; }
  })();

  /**
   * 倍速：URL 参数 ?cxrate=1.5 → localStorage → 默认 2。
   *
   * 之前写死 2，用户想「改成 1 倍速重跑」只能改代码重装扩展。
   * 实测有模型对着这个说「可以改成 1 倍速」——它以为改得动，其实改不动。
   */
  function readRate() {
    const ok = (n) => Number.isFinite(n) && n > 0.25 && n <= 16;
    try {
      const q = parseFloat(new URL(location.href).searchParams.get('cxrate'));
      if (ok(q)) {
        try { localStorage.setItem('cxRate', String(q)); } catch (e) {}
        return q;
      }
    } catch (e) {}
    try {
      const s = parseFloat(localStorage.getItem('cxRate'));
      if (ok(s)) return s;
    } catch (e) {}
    return 2;
  }

  const state = { enabled: true };

  const CFG = {
    rate: readRate(),
    skipDelayMs: 3000,
    checkMs: 1500,
    decodeGraceMs: 6000, // 打开后 6 秒还没出画面 = 只有封面
    heartbeatMs: 5000,
    remoteGraceMs: 15000, // 有视频 iframe 但一直没收到子 frame 心跳：判注入失败，别无限等
  };

  /**
   * 观看路径门禁（2026-12-03 放宽）。
   *
   * 旧结论「cards 直链只有封面、不记账」已被 CLI 实测推翻：同一条 cards 连播 5 段，
   * 平台计数 38/117 → 43/117。真正决定能不能播/记不记账的是视频有没有解码
   * （videoWidth>0）以及有没有播到结尾，不是 URL 长什么样。
   * 所以这里只挡非学习通页面，cards/studentstudy 都放行，交给 tickTop 的解码判据。
   */
  function judgePath(href) {
    try {
      const u = new URL(href);
      if (!/(^|\.)chaoxing\.com$/.test(u.hostname)) return { ok: false, kind: 'unknown', reason: '不是学习通页面' };
      // 2026-12-03 实测纠错：cards 直链**不是**天然不记账，CLI 用同一条 cards 路径连播并记账。
      // 真正决定能不能播的是「视频有没有解码」（videoWidth>0），下面 tickTop 会检查。
      // 之前这里把 cards 一刀切拒掉，用户从 CLI/直链进来时扩展直接停住 —— 这就是「根本不跳」的来源之一。
      if (u.pathname.includes('/mycourse/studentstudy')) return { ok: true, kind: 'studentstudy', reason: '' };
      if (u.pathname.includes('/knowledge/cards') || u.pathname.includes('/cards')) return { ok: true, kind: 'cards', reason: '' };
      return { ok: false, kind: 'unknown', reason: '不是视频播放页' };
    } catch (e) {
      return { ok: false, kind: 'unknown', reason: '地址解析失败' };
    }
  }

  let PATH = judgePath(location.href);
  let PATH_HREF = location.href;
  let decodeSince = 0;

  /** 心跳：把「扩展真的在跑 + 当前页路径/解码状态」写进 chrome.storage，CLI 用 cxa ext alive 读 */
  let lastBeat = 0;
  function beat(v, reason) {
    if (!IS_TOP) return;
    const now = Date.now();
    if (now - lastBeat < CFG.heartbeatMs) return;
    lastBeat = now;
    try {
      chrome.storage.local.set({
        cxAlive: {
          t: now,
          href: location.href,
          path: PATH.kind,
          pathOk: PATH.ok,
          reason: reason || PATH.reason || '',
          ready: v ? v.readyState : -1,
          vw: v ? v.videoWidth || 0 : 0,
          playing: v ? !v.paused : false,
          rate: CFG.rate,
        },
      });
    } catch (e) {}
  }

  function refreshPath() {
    if (location.href !== PATH_HREF) {
      PATH_HREF = location.href;
      PATH = judgePath(location.href);
      decodeSince = 0;
    }
  }

  function findLocalVideo() {
    let nodes;
    try { nodes = document.querySelectorAll('video'); } catch (e) { return null; }
    for (const v of nodes) {
      if (v.currentSrc || v.src) return v;
    }
    return null;
  }

  function applyMute(v) {
    if (!state.enabled) return;
    try {
      if (!v.muted) v.muted = true;
      if (v.volume !== 0) v.volume = 0;
      if (Math.abs(v.playbackRate - CFG.rate) > 0.01) v.playbackRate = CFG.rate;
      // 已播完不能 play()：play() 会从 0 重新播，导致 ended 状态被冲掉，
      // 自动连播永远等不到“播完”，表现就是反复重播第一段、不跳下一段。
      if (v.paused && !v.ended) { const p = v.play(); if (p && p.catch) p.catch(() => {}); }
    } catch (e) {}
  }

  /**
   * 事件驱动地守倍速 / 静音 / 自动播 —— **这是「后台倍速掉成 0.82」的修复**。
   *
   * 为什么不能只靠下面那个 setInterval：
   *   Chrome/Edge 会**节流后台标签页的定时器**。用户切走窗口后（实测就是
   *   「去设置页那 4 分钟」），tick 从每 1.5 秒变成几十秒一次；播放器若在中途
   *   把 playbackRate 改回 1，扩展久久拉不回来，整段平均掉到 **0.82 倍速**。
   *   而浮窗当时写的是配置值 2x，于是用户和 AI 都以为在 2 倍跑。
   *
   * 媒体事件不吃这种节流，所以把纠偏挂到事件上：
   *   ratechange       —— 播放器一改倍速立刻纠回来（最直接，主路径）
   *   timeupdate       —— 播放中约每 250ms 一次，兜底
   *   play / playing   —— 暂停后恢复时立刻静音 + 倍速
   *   seeked / loadedmetadata —— 拖进度、换源后重新应用
   */
  function hookVideoEvents(v) {
    if (!v || v.__cxHooked) return;
    try {
      const fix = () => applyMute(v);
      for (const ev of ['ratechange', 'timeupdate', 'play', 'playing', 'seeked', 'loadedmetadata']) {
        v.addEventListener(ev, fix, { passive: true });
      }
      // ended 不能只靠顶层 1.5s 轮询：后台标签页的 setInterval 会被节流到几十秒一次，
      // 视频播完却迟迟不跳。事件不吃节流；跨域 iframe 里则 postMessage 给顶层。
      v.addEventListener('play', () => { if (!v.ended) v.__cxEndedSent = false; }, { passive: true });
      // 跨域 frame 的 1.5s 心跳会被后台标签页节流；timeupdate 在播放中约 4Hz，不吃节流，
      // 顶层靠它维持 remoteFrames 的新鲜度，避免把还在播的另一段误判成“已结束/超时”。
      v.addEventListener('timeupdate', () => {
        if (IS_TOP) return;
        const now = Date.now();
        if (now - (v.__cxStateAt || 0) < 1000) return;
        v.__cxStateAt = now;
        notifyTopState(v);
      }, { passive: true });
      v.addEventListener('ended', () => {
        if (!state.enabled) return;
        if (IS_TOP) scheduleNext();
        else notifyTopEnded();
      }, { passive: true });
      v.__cxHooked = true;
    } catch (e) {}
  }

  const ENDED_MSG = 'cx.video-ended';
  const STATE_MSG = 'cx.video-state';
  const PRIME_MSG = 'cx.prime';
  const PAUSE_MSG = 'cx.pause';
  const RESUME_MSG = 'cx.resume';
  const REQ_NEXT_MSG = 'cx.req-next';
  const REQ_RESUME_MSG = 'cx.req-resume';
  const NAV_MSG = 'cx.nav';
  let remoteVideoAt = 0;
  // 同一页可能有多个视频 iframe（一个知识点 2~3 段）。按来源窗口记账，
  // 一段播完先点亮同页下一段，全部播完才跳章节；否则会漏掉第二、三段。
  const remoteFrames = new Map();
  let remotePrimeUntil = 0;
  let remoteAdvanceAt = 0;

  /**
   * 点亮同页的下一段视频。
   *
   * 学习通一个知识点可以挂 2~3 个视频 iframe；第 2/3 个初始 readyState=0、
   * duration=NaN，直接 play() 会一直卡在 0。实测有效配方是：
   * 先点它自己的播放按钮 → preload=auto → load() → play()。
   */
  function primeVideo(v) {
    if (!v || v.__cxDone) return false;
    // 已经播完的段不能再 prime/play：play() 会从 0 重播，记两次进度还可能把当前段冲掉。
    if (v.ended) { v.__cxDone = true; return false; }
    try {
      const doc = v.ownerDocument || document;
      // 只点目标视频自己的容器，绝不能 doc.querySelectorAll('video') 全点：
      // 同页多视频时会把已经播完的第一段重新点播，永远轮不到第二段。
      // 找不到专属容器时只点 video 本身，绝不回退到 body：
      // 否则 body.querySelectorAll 会把同页其他视频的播放按钮也点一遍。
      const wrap = v.closest('.video-js, .vjs, [class*="video-wrap"], [class*="video-box"]') ||
        (v.parentElement && v.parentElement !== doc.body ? v.parentElement : v);
      let clicked = 0;
      try {
        const btns = wrap.querySelectorAll('.vjs-big-play-button, [class*="play-button"]');
        for (const el of btns) {
          if (clicked++ >= 2) break;
          try { el.click(); } catch (e) {}
        }
      } catch (e) {}
      if (!clicked && v.paused) {
        try { v.click(); } catch (e) {}
      }
      try { v.preload = 'auto'; } catch (e) {}
      try { v.muted = true; } catch (e) {}
      if (v.readyState < 2) {
        try { v.load(); } catch (e) {}
      }
      const p = v.play();
      if (p && p.catch) p.catch(() => {});
      return true;
    } catch (e) {
      return false;
    }
  }

  function findPendingVideo(exclude) {
    const list = [];
    let order = 0;
    eachDoc((doc) => {
      let nodes;
      try { nodes = doc.querySelectorAll('video'); } catch (e) { return; }
      for (const v of nodes) {
        if (v === exclude || v.__cxDone) continue;
        if (!(v.currentSrc || v.src)) continue;
        const d = Number.isFinite(v.duration) ? v.duration : 0;
        list.push({ v, d, order: order++ });
      }
    }, document, 0);
    if (!list.length) return null;
    // 同页 2~3 段按 DOM 顺序排队；按时长排会挑到第 3 段，把第 2 段跳过。
    list.sort((a, b) => (a.order - b.order) || (b.d - a.d));
    return list[0].v;
  }

  function notifyTopEnded() {
    if (IS_TOP) return;
    try { window.top.postMessage({ type: ENDED_MSG }, '*'); } catch (e) {}
  }

  function notifyTopState(v) {
    if (IS_TOP) return;
    try {
      window.top.postMessage({
        type: STATE_MSG,
        hasVideo: true,
        ended: !!v.ended,
        paused: !!v.paused,
        current: Number(v.currentTime) || 0,
        duration: Number.isFinite(v.duration) ? Number(v.duration) : null,
      }, '*');
    } catch (e) {}
  }

  /**
   * 顶层收到某个跨域视频 frame「播完」。
   *
   * 同一知识点可能有 2~3 个视频 iframe。先看还有没有别的 frame 也带视频：
   *   - 有且还没点亮 → 发 cx.prime 让它自己初始化，不跳章节；
   *   - 已经在播 → 等它播完，不跳章节；
   *   - 等 8 秒还点不亮 → 判这段不可播，继续找下一段；
   *   - 全都结束/没有别的视频 → 才 scheduleNext() 跳章节。
   */
  function onRemoteEnded(source) {
    const now = Date.now();
    const srcInfo = remoteFrames.get(source);
    if (srcInfo) {
      if (srcInfo.advanced) return; // 同一段只跳一次，子 frame 每 1.5s 会重复报 ended
      srcInfo.ended = true;
    }

    for (const [src, info] of remoteFrames) {
      if (src === source || !info.hasVideo || info.ended || info.done) continue;
      if (now - info.at > 12000) { info.done = true; continue; }
      if (info.duration > 0 || info.current > 1) {
        // 下一段已经解码/在播，等它自己的 ended
        info.started = true;
        setStatus('同页还有视频 → 等下一段播完');
        return;
      }
      if (!info.primeSentAt) {
        info.primeSentAt = now;
        try { src.postMessage({ type: PRIME_MSG }, '*'); } catch (e) {}
        setStatus('同页还有视频 → 点亮下一段');
        return;
      }
      if (now - info.primeSentAt < 8000) {
        setStatus('同页下一段点亮中…');
        return;
      }
      info.done = true; // 8 秒还没出 duration，判这段只有封面，继续下一段
    }

    if (now - remoteAdvanceAt < 1500) return;
    remoteAdvanceAt = now;
    if (srcInfo) srcInfo.advanced = true;
    scheduleNext();
  }

  /* ---------------- 每个 frame：管本地 video ---------------- */
  let localSeenAt = 0;
  function tickLocal() {
    const v = findLocalVideo();
    if (!v) return;
    localSeenAt = Date.now();
    hookVideoEvents(v); // 事件纠偏（后台不被节流）；下面的 applyMute 是首次应用
    applyMute(v);
    // 如果浏览器拦截了自动 play（播放器还没解码、停在 0），点它自己的播放按钮兜底。
    // 只在“当前时间 0、readyState<2”的初始态做，避免把用户看到一半暂停的视频 load 回 0。
    if (v.paused && !v.ended && v.currentTime === 0 && v.readyState < 2) {
      const now = Date.now();
      if (now - (v.__cxPlayTryAt || 0) > 3000) {
        v.__cxPlayTryAt = now;
        primeVideo(v);
      }
    }
    // 后台标签页的定时器可能被节流，ended 事件也可能在脚本注入前就错过了。
    // 每次 tick 补一次“已结束”通知，保证顶层最终能收到。
    if (v.ended && !v.__cxEndedSent) {
      v.__cxEndedSent = true;
      if (!IS_TOP) notifyTopEnded();
    }
    notifyTopState(v);
  }

  /* ---------------- 顶层：递归找 video / 下一节 / 浮窗 ---------------- */
  function eachDoc(fn, doc, depth) {
    if (depth > 6) return;
    try { fn(doc); } catch (e) {}
    let frames = [];
    try { frames = [...doc.querySelectorAll('iframe')]; } catch (e) { return; }
    for (const f of frames) {
      let inner = null;
      try { inner = f.contentDocument; } catch (e) { inner = null; }
      if (inner) eachDoc(fn, inner, depth + 1);
    }
  }

  /**
   * 找「主播放器」。
   *
   * 踩过的坑：页面上可能同时存在多个 <video>（预加载壳、广告、隐藏元素），
   * 取第一个会拿到错的那个——表现为浮窗进度和播放器显示对不上（81 vs 737）。
   *
   * 策略：收集所有带 src 的 video，按 duration 从大到小排，取第一个。
   * 主视频通常几十分钟；壳子往往是 NaN 或极短。
   */
  function findAnyVideo() {
    const candidates = [];
    let order = 0;
    eachDoc((doc) => {
      let nodes;
      try { nodes = doc.querySelectorAll('video'); } catch (e) { return; }
      for (const v of nodes) {
        if (!(v.currentSrc || v.src)) continue;
        if (v.__cxDone) continue; // 同页上一段已经播完，别反复选它
        const d = Number.isFinite(v.duration) ? v.duration : 0;
        // 不能只按时长选主视频：学习通会预加载下一段，下一段时长更长，
        // 结果把“当前这段”当成壳子，tick 去 prime 下一段，直接把当前视频跳过。
        // 改为按“正在播/已播进度/已解码/可见”打分，时长只做同分兜底。
        const t = Number.isFinite(v.currentTime) ? v.currentTime : 0;
        let visible = false;
        try { visible = v.offsetParent !== null && v.getClientRects().length > 0; } catch (e) {}
        const score =
          Math.min(t, 3600) * 10 +
          (v.paused ? 0 : 50) +
          (v.readyState >= 3 ? 10 : 0) +
          (visible ? 4 : 0);
        candidates.push({ v, d, score, order: order++ });
      }
    }, document, 0);
    if (!candidates.length) return null;
    candidates.sort((a, b) => (b.score - a.score) || (a.order - b.order) || (b.d - a.d));
    const best = candidates[0].v;
    // 把诊断信息挂在元素上，供浮窗显示：页面上一共有几个 video、各自时长
    try {
      best.__cxCandidates = candidates.length;
      best.__cxAllDur = candidates.map((c) => (c.d ? Math.round(c.d) : '?')).join(',');
    } catch (e) {}
    return best;
  }

  /** 静音页面上所有 video（不管是不是主播放器，都不能出声） */
  function muteAll() {
    eachDoc((doc) => {
      let nodes;
      try { nodes = doc.querySelectorAll('video, audio'); } catch (e) { return; }
      for (const el of nodes) {
        try {
          if (!el.muted) el.muted = true;
          if (el.volume !== 0) el.volume = 0;
        } catch (e) {}
      }
    }, document, 0);
  }

  function pauseAllSameOrigin() {
    eachDoc((doc) => {
      let nodes;
      try { nodes = doc.querySelectorAll('video, audio'); } catch (e) { return; }
      for (const el of nodes) {
        try { el.pause(); } catch (e) {}
      }
    }, document, 0);
  }

  function broadcastToFrames(type) {
    const frames = [];
    eachDoc((doc) => {
      let nodes;
      try { nodes = doc.querySelectorAll('iframe'); } catch (e) { return; }
      for (const f of nodes) if (f.contentWindow) frames.push(f.contentWindow);
    }, document, 0);
    for (const win of frames) {
      try { win.postMessage({ type: type }, '*'); } catch (e) {}
    }
  }

  /**
   * 找可点击的「下一节/下一章」。
   *
   * 不能只按文档顺序取第一个 innerText 命中的元素：真实页面里常有
   * `<div><span>下一节</span></div>` 这种包一层的外壳，点外层 div 不会触发
   * 任何跳转，但代码会误以为“已经点了下一节”，于是播完停住。这里改成打分：
   * a/button 优先，其次带 onclick / role=button / cursor:pointer 的元素，
   * 纯文字容器排最后；同分时取最内层（子元素最少）。
   */
  function normalizeButtonText(raw) {
    // 学习通不同版式会给按钮加 › / → / 空格；按文字精确匹配会把它们全漏掉。
    return String(raw || '')
      .replace(/[\s\u00a0]+/g, '')
      .replace(/^[<>‹›«»←→]+/, '')
      .replace(/[<>‹›«»←→]+$/, '');
  }

  function isVisible(el) {
    try {
      if (!el || el.getClientRects().length === 0) return false;
      const st = getComputedStyle(el);
      return st.visibility !== 'hidden' && st.display !== 'none' && Number(st.opacity) !== 0;
    } catch (e) {
      return true;
    }
  }

  function clickableScore(el, text) {
    let score = 0;
    const tag = (el.tagName || '').toLowerCase();
    if (tag === 'a' || tag === 'button') score += 10;
    if (el.hasAttribute('onclick')) score += 6;
    if (el.getAttribute('role') === 'button') score += 4;
    try { if (getComputedStyle(el).cursor === 'pointer') score += 3; } catch (e) {}
    if (el.getAttribute('aria-disabled') === 'true' || el.disabled) score -= 20;
    if (normalizeButtonText(el.innerText) !== text) score -= 25; // 父容器文字被拼进来
    let kids = 0;
    try { kids = el.querySelectorAll('a,button,span,div').length; } catch (e) {}
    score -= Math.min(kids, 8); // 越内层越可信
    return score;
  }

  function findTextButton(labels, maxLen) {
    let best = null;
    let bestScore = -999;
    eachDoc((doc) => {
      let els;
      try { els = doc.querySelectorAll('a,button,div,span'); } catch (e) { return; }
      for (const el of els) {
        // 血泪 bug：浮窗自己也有一个「下一节」按钮。goNext() 查找时先命中它，
        // 点下去只是再调一次 goNext()，页面原地不动 —— 表现就是“播完自动停、跳不过去”。
        if (panel && (el === panel || panel.contains(el))) continue;
        const t = normalizeButtonText(el.innerText);
        if (t.length > maxLen || labels.indexOf(t) < 0) continue;
        // 不能用 offsetParent：position:fixed 的底部“下一节”栏 offsetParent 是 null，会被误判隐藏。
        if (!isVisible(el)) continue;
        const sc = clickableScore(el, t);
        if (sc > bestScore) { bestScore = sc; best = el; }
      }
    }, document, 0);
    return best;
  }

  function findNextButton() {
    return findTextButton(['下一节', '下一章', '下一个'], 4);
  }

  function findBackButton() {
    return findTextButton(['返回课程', '返回', '返回列表'], 6);
  }

  /**
   * 在章节列表里找「下一个未完成的任务点」。
   *
   * 2026-12-03 修复：以前只看顶层 document，而且不排除当前章节。
   * 新版学习通的目录可能在 iframe 里；不排除当前章节又会在视频播完后
   * 反复点回自己，表现就是「播完停住、跳不过去」。
   */
  function currentChapterId() {
    try {
      const u = new URL(location.href);
      return String(u.searchParams.get('chapterId') || u.searchParams.get('chapterid') || '');
    } catch (e) {
      return '';
    }
  }

  function itemChapterId(item) {
    try {
      const direct = String(item.getAttribute('chapterid') || item.getAttribute('data-chapterid') || item.getAttribute('data-id') || '').trim();
      if (direct) return direct;
      const blob = String(item.getAttribute('onclick') || '') + ' ' + String(item.getAttribute('href') || '') + ' ' + String(item.outerHTML || '').slice(0, 600);
      const m = blob.match(/(?:chapterId|chapterid|chapter_id)[=:'"&]+(\d+)/i);
      return m ? m[1] : '';
    } catch (e) {
      return '';
    }
  }

  function findNextUnfinished(afterId) {
    const items = [];
    eachDoc((doc) => {
      let nodes;
      try { nodes = [...doc.querySelectorAll('.chapter_item')]; } catch (e) { return; }
      for (const it of nodes) items.push(it);
    }, document, 0);
    const cur = String(afterId || currentChapterId() || '');
    let start = 0;
    if (cur) {
      const idx = items.findIndex((it) => itemChapterId(it) === cur);
      // 目录里能找到当前章节，就只往后找；不能因为前面还有旧未完成章节
      // 就点回第 2 章 —— 那不是“下一节”，是往回跳。
      if (idx >= 0) start = idx + 1;
    }
    for (let i = start; i < items.length; i += 1) {
      const item = items[i];
      let clear = null;
      try { clear = item.querySelector('[class*="ans-job-icon-clear"]'); } catch (e) {}
      if (!clear) continue;
      if (cur && itemChapterId(item) === cur) continue; // 不点回当前这一节
      const t = (item.innerText || '').trim();
      if (!t) continue;
      let title = null;
      try { title = item.querySelector('.catalog_title, .clicktitle, a'); } catch (e) {}
      // 不要求标题以数字结尾：各校目录文案不一样，完成态已由 clear 图标判过；
      // 旧的正则会把“第一节 视频”这类真实目录全部过滤掉。
      if (title && isVisible(title)) return title;
    }
    return null;
  }

  /** 从当前视频页拼回课程目录：只保留 courseId / clazzid，去掉 chapterId */
  function courseFallbackUrl() {
    try {
      const u = new URL(location.href);
      if (!/(^|\.)chaoxing\.com$/.test(u.hostname)) return '';
      const cid = u.searchParams.get('courseId') || u.searchParams.get('courseid');
      const clz = u.searchParams.get('clazzid') || u.searchParams.get('clazzId');
      if (!cid || !clz) return '';
      const to = new URL('/mycourse/studentstudy', u.origin);
      to.searchParams.set('courseId', cid);
      to.searchParams.set('clazzid', clz);
      return to.href;
    } catch (e) {
      return '';
    }
  }

  const NEED_NEXT_KEY = '__cxNeedNext';
  const NEED_NEXT_CHAPTER_KEY = '__cxNeedNextChapter';

  /**
   * 续播标记：**不能只用 sessionStorage**。
   *
   * 视频页在 mooc1.chaoxing.com，课程列表在 mooc2-ans.chaoxing.com；
   * sessionStorage 按 origin 隔离，视频页写的标记到了列表页根本读不到，
   * 表现就是“返回列表后不点下一节”。改用扩展级 chrome.storage.local（跨子域共享），
   * 同时保留 sessionStorage 兜底；120 秒内有效，读完即清。
   *
   * 按 courseId/clazzid 分 key：同一浏览器开两门课时，A 课的“返回列表”标记
   * 不会被 B 课的列表页消费掉；同时把当前 chapterId 带过去，列表页只往后点，
   * 不会因为前面有旧未完成章节而往回跳。
   */
  function needScope() {
    try {
      const u = new URL(location.href);
      const cid = u.searchParams.get('courseId') || u.searchParams.get('courseid') || '';
      const clz = u.searchParams.get('clazzid') || u.searchParams.get('clazzId') || '';
      if (cid || clz) return 'cxNeedNext:' + cid + ':' + clz;
    } catch (e) {}
    return 'cxNeedNextAt';
  }

  function markNeedNext(chapterId, done) {
    const chapter = String(chapterId || '');
    try {
      sessionStorage.setItem(NEED_NEXT_KEY, '1');
      sessionStorage.setItem(NEED_NEXT_CHAPTER_KEY, chapter);
    } catch (e) {}
    const fire = (function () {
      let fired = false;
      return function () {
        if (fired) return;
        fired = true;
        if (done) done();
      };
    })();
    try {
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        const key = needScope();
        const value = { at: Date.now(), chapterId: chapter };
        chrome.storage.local.set({ [key]: value }, fire);
        // storage 回调偶发不回来时也不能卡住导航；250ms 后照常走。
        setTimeout(fire, 250);
        return;
      }
    } catch (e) {}
    fire();
  }

  function readNeedNext(cb) {
    const fromSession = function () {
      let need = false;
      let chapterId = '';
      try {
        need = sessionStorage.getItem(NEED_NEXT_KEY) === '1';
        chapterId = String(sessionStorage.getItem(NEED_NEXT_CHAPTER_KEY) || '');
      } catch (e) {}
      return need ? { need: true, chapterId: chapterId } : null;
    };
    const clearSession = function () {
      try {
        sessionStorage.removeItem(NEED_NEXT_KEY);
        sessionStorage.removeItem(NEED_NEXT_CHAPTER_KEY);
      } catch (e) {}
    };
    const finish = function (info) {
      if (info && info.need) {
        clearSession();
        cb(info);
        return;
      }
      cb(null);
    };
    const parse = function (raw) {
      if (!raw) return null;
      if (typeof raw === 'number') {
        return Date.now() - raw < 120000 ? { need: true, chapterId: '', at: raw } : null;
      }
      if (typeof raw === 'object' && raw.at) {
        return Date.now() - Number(raw.at) < 120000
          ? { need: true, chapterId: String(raw.chapterId || ''), at: Number(raw.at) }
          : null;
      }
      return null;
    };
    try {
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        const key = needScope();
        chrome.storage.local.get([key, 'cxNeedNextAt'], function (d) {
          const info = parse(d && (d[key] || d.cxNeedNextAt));
          if (info) {
            try { chrome.storage.local.remove([key, 'cxNeedNextAt']); } catch (e) {}
            finish(info);
            return;
          }
          finish(fromSession());
        });
        return;
      }
    } catch (e) {}
    finish(fromSession());
  }

  let panel = null;
  function ensurePanel() {
    if (panel && document.body && document.body.contains(panel)) return panel;
    if (!document.body) return null;
    panel = document.createElement('div');
    panel.style.cssText = [
      'position:fixed', 'right:16px', 'bottom:16px', 'z-index:2147483647',
      'background:rgba(20,20,24,.92)', 'color:#eee',
      'font:12px/1.6 system-ui,-apple-system,sans-serif',
      'padding:10px 12px', 'border-radius:10px',
      'box-shadow:0 4px 18px rgba(0,0,0,.4)', 'min-width:170px',
      'cursor:move', 'user-select:none'
    ].join(';');
    var extVer = '';
    try { extVer = chrome.runtime.getManifest().version; } catch (e) { }
    panel.innerHTML =
      '<div style="font-weight:700;margin-bottom:4px">超星自动连播' + (extVer ? ' <span style="font-weight:400;opacity:.7">v' + extVer + '</span>' : '') + '</div>' +
      '<div id="cx-status" style="opacity:.85">启动中…</div>' +
      '<div style="margin-top:6px">' +
      '<button id="cx-toggle" style="all:unset;cursor:pointer;padding:2px 8px;border-radius:6px;background:#2f6feb;color:#fff">暂停</button>' +
      '<button id="cx-next" style="all:unset;cursor:pointer;padding:2px 8px;border-radius:6px;background:#333;color:#fff;margin-left:6px">下一节</button>' +
      '</div>';
    document.body.appendChild(panel);

    panel.querySelector('#cx-toggle').addEventListener('click', (e) => {
      e.stopPropagation();
      state.enabled = !state.enabled;
      e.target.textContent = state.enabled ? '暂停' : '继续';
      e.target.style.background = state.enabled ? '#2f6feb' : '#444';
      if (state.enabled) {
        broadcastToFrames(RESUME_MSG);
        const v = findAnyVideo();
        if (v) applyMute(v);
      } else {
        // 只改 state 不够：applyMute 之前会立刻把视频重新 play 回来。
        pauseAllSameOrigin();
        broadcastToFrames(PAUSE_MSG);
      }
    });
    panel.querySelector('#cx-next').addEventListener('click', (e) => {
      e.stopPropagation();
      goNext();
    });

    let drag = null;
    panel.addEventListener('mousedown', (e) => {
      if (e.target.tagName === 'BUTTON') return;
      drag = { x: e.clientX - panel.offsetLeft, y: e.clientY - panel.offsetTop };
    });
    document.addEventListener('mousemove', (e) => {
      if (!drag) return;
      panel.style.left = (e.clientX - drag.x) + 'px';
      panel.style.top = (e.clientY - drag.y) + 'px';
      panel.style.right = 'auto';
      panel.style.bottom = 'auto';
    });
    document.addEventListener('mouseup', () => { drag = null; });

    return panel;
  }

  function setStatus(text) {
    ensurePanel();
    const el = panel && panel.querySelector('#cx-status');
    if (el) el.textContent = text;
  }

  let endedAt = 0;
  let lastAdvanceAt = 0;
  let resumeKeepUntil = 0;
  let videoFrameSince = 0;
  let noVideoSince = 0;

  /**
   * 学习通有些版式把「下一节」按钮/章节目录放在**另一个子域**的 iframe 里，
   * 顶层 contentDocument 读不到，findTextButton/findNextUnfinished 只能看到白页。
   * 0.24.3 增加帧间协作：顶层请非视频 iframe 在自己页面里找并点，点到了回 cx.nav。
   */
  function navFrames() {
    const wins = [];
    eachDoc((doc) => {
      let nodes;
      try { nodes = doc.querySelectorAll('iframe'); } catch (e) { return; }
      for (const f of nodes) {
        const src = String(f.getAttribute('src') || '');
        if (src.indexOf('/ananas/modules/video') >= 0 || src.indexOf('/ananas/modules/audio') >= 0) continue;
        // 只问课程/目录类 iframe；广告、统计、about:blank 不参与，避免每次跳转都白等回复。
        if (!/(mycourse|studentstudy|knowledge\/cards|mooc-ans|mooc2-ans)/.test(src)) continue;
        if (f.contentWindow) wins.push(f.contentWindow);
      }
    }, document, 0);
    return wins;
  }

  let navSeq = 0;
  let navPending = null;

  function requestRemoteNav(afterId, fallback) {
    const wins = navFrames();
    if (!wins.length) return false;
    const seq = ++navSeq;
    navPending = { seq: seq, clicked: false, expected: wins.length, at: Date.now() };
    for (const win of wins) {
      try { win.postMessage({ type: REQ_NEXT_MSG, seq: seq, afterId: String(afterId || '') }, '*'); } catch (e) {}
    }
    setStatus('→ 子窗口找下一节…');
    setTimeout(function () {
      if (navPending && navPending.seq === seq && !navPending.clicked) {
        navPending = null;
        fallback();
      }
    }, 1800);
    return true;
  }

  function requestRemoteResume(afterId) {
    const wins = navFrames();
    if (!wins.length) return false;
    for (const win of wins) {
      try { win.postMessage({ type: REQ_RESUME_MSG, afterId: String(afterId || '') }, '*'); } catch (e) {}
    }
    return true;
  }

  function goNext() {
    if (!state.enabled) return false;
    const now = Date.now();
    if (now - lastAdvanceAt < 2000) return false; // 防止 ended + 心跳 + 定时器重复点击同一下一节点成死循环
    lastAdvanceAt = now;
    const curChapter = currentChapterId();

    // 1. 顶层可见的「下一节」按钮：直接点
    const btn = findNextButton();
    if (btn) {
      setStatus('→ 下一节');
      try { btn.click(); } catch (e) {}
      endedAt = 0;
      noVideoSince = 0;
      return true;
    }

    // 1.5 跨域子窗口里的「下一节」/目录：顶层看不见，交给子 frame 自己找。
    //     有可协作的帧就先等它回复；都没有点击才走下面的本地兜底。
    if (requestRemoteNav(curChapter, function () { goNextFallback(curChapter); })) {
      endedAt = 0;
      noVideoSince = 0;
      return true;
    }

    return goNextFallback(curChapter);
  }

  function goNextFallback(curChapter) {
    if (!state.enabled) return false;
    // 2. 目录就在当前页/iframe 里：直接点下一个未完成章节。
    //    这比「返回列表」少一次整页导航，也不会因为找不到返回按钮而卡死。
    const nextItem = findNextUnfinished(curChapter);
    if (nextItem) {
      setStatus('→ 下一个未完成章节');
      // 这里点的是“下一节的入口”，点完就落到新视频页了；不能再写续播标记，
      // 否则新页 boot 会把标记消费掉、再点一次下一节，直接跳过这一节视频。
      try { nextItem.click(); } catch (e) {}
      endedAt = 0;
      noVideoSince = 0;
      return true;
    }

    // 3. 有「返回课程」按钮就点它
    const back = findBackButton();
    if (back) {
      setStatus('→ 返回课程，找下一个未完成');
      markNeedNext(curChapter, function () {
        try { back.click(); } catch (e) {}
      });
      return true;
    }

    // 4. 没有可见按钮：只有上一页确实是课程/目录页时才 history.back()。
    //    直接从外部链接/登录页打开视频时，blind back 会退回登录页或首页，
    //    列表页再也回不去；这种情况改用下面的 courseId/clazzid 兜底。
    const ref = String(document.referrer || '');
    const refIsCourse = /(mycourse|studentcourse|studentstudy|knowledge\/cards|mooc-ans|mooc2-ans)/.test(ref);
    try {
      if (history.length > 1 && refIsCourse) {
        setStatus('→ 返回上一页，找下一个未完成');
        markNeedNext(curChapter, function () { history.back(); });
        return true;
      }
    } catch (e) {}

    // 5. 最后兜底：按 courseId/clazzid 回到课程页，让 tryResumeNext 接着找
    const listUrl = courseFallbackUrl();
    if (listUrl) {
      setStatus('→ 回课程目录，找下一个未完成');
      markNeedNext(curChapter, function () { location.href = listUrl; });
      return true;
    }

    let catalogCount = 0;
    try { catalogCount = document.querySelectorAll('.chapter_item').length; } catch (e) {}
    setStatus('找不到下一节/下一任务点（目录 ' + catalogCount + ' 项 · 历史 ' + history.length + ' 步）');
    return false;
  }

  let nextScheduledAt = 0;
  function scheduleNext() {
    const now = Date.now();
    if (now - nextScheduledAt < 1500) return;
    nextScheduledAt = now;
    setTimeout(() => {
      if (state.enabled) goNext();
    }, 1200);
  }

  /** 从视频页返回列表后，自动点下一个未完成的任务点 */
  function tryResumeNext() {
    resumeKeepUntil = Date.now() + 15000;
    readNeedNext(function (info) {
      if (!info || !info.need) { resumeKeepUntil = 0; return; }
      const afterId = String(info.chapterId || '');
      setStatus('列表页：找下一个未完成…');
      let tries = 0;
      let askedFrames = false;
      const attempt = function () {
        const next = findNextUnfinished(afterId);
        if (next) {
          setStatus('→ 下一个未完成任务点');
          try { next.click(); } catch (e) {}
          return;
        }
        tries += 1;
        // 目录可能在跨域 iframe 里，顶层 DOM 看不到：第一次找不到就请子 frame 自己找。
        if (!askedFrames) {
          askedFrames = true;
          requestRemoteResume(afterId);
        }
        // 列表/目录是异步渲染的，1.5 秒一次常常还没出来；轮询 10 次再判没有。
        if (tries < 10) {
          setStatus('列表页：等目录加载…（' + tries + '/10）');
          setTimeout(attempt, 1000);
          return;
        }
        resumeKeepUntil = 0;
        setStatus('没有未完成的任务点了');
      };
      setTimeout(attempt, 1200);
    });
  }

  function hasVideoFrame() {
    let found = false;
    eachDoc((doc) => {
      if (found) return;
      let frames;
      try { frames = doc.querySelectorAll('iframe'); } catch (e) { return; }
      for (const f of frames) {
        const src = String(f.getAttribute('src') || f.src || '');
        if (src.indexOf('/ananas/modules/video/') >= 0 || src.indexOf('modules/video') >= 0) {
          found = true; return;
        }
      }
    }, document, 0);
    return found;
  }

  function tickTop() {
    if (!state.enabled) return;
    refreshPath();
    if (!PATH.ok) {
      beat(null);
      // 返回课程列表后，tryResumeNext 正在轮询目录；别被每 1.5s 的
      // “⛔ 不是视频播放页”覆盖掉“列表页：找下一个…”，用户会以为扩展没动。
      if (Date.now() < resumeKeepUntil) return;
      setStatus('⛔ ' + PATH.reason);
      return;
    }
    const v = findAnyVideo();

    if (v) {
      noVideoSince = 0;
      // 只有封面、没有解码：readyState 卡在 0/1 且 videoWidth=0。
      // 常见于内置浏览器 / 远程桌面 / HEVC 解不了 —— 这时播了也是白播，直接停下报原因。
      if (v.readyState <= 1 || !v.videoWidth) {
        if (!decodeSince) {
          decodeSince = Date.now();
          // 同页第 2/3 段初始 duration=NaN、readyState=0；只等不点会永远等不到。
          if (v.paused && !v.ended) primeVideo(v);
        }
        if (Date.now() - decodeSince > CFG.decodeGraceMs) {
          // 同页还有下一段：先点亮它，别把整章直接跳掉
          const pending = findPendingVideo(v);
          if (pending) {
            v.__cxDone = true;
            setStatus('本段没解码 → 尝试同页下一段');
            primeVideo(pending);
            decodeSince = 0;
            endedAt = 0;
            return;
          }
          setStatus('⛔ 视频没解码（只有封面）：换 Edge，或退出内置/远程浏览器');
          beat(v, 'decode');
          return;
        }
      } else {
        decodeSince = 0;
      }
      beat(v);
      muteAll();
      hookVideoEvents(v); // 事件纠偏（后台不被节流）
      applyMute(v);

      if (v.ended) {
        if (!endedAt) endedAt = Date.now();
        if (Date.now() - endedAt > 1500) {
          v.__cxDone = true;
          const pending = findPendingVideo(v);
          if (pending) {
            setStatus('本段播完 → 同页下一段');
            primeVideo(pending);
            decodeSince = 0;
            endedAt = 0;
            noVideoSince = 0;
            return;
          }
          goNext();
          endedAt = 0;
        } else {
          setStatus('本段播完 → 下一段');
        }
        return;
      }
      endedAt = 0;
      const cur = Math.round(v.currentTime);
      const dur = Number.isFinite(v.duration) ? Math.round(v.duration) : '?';
      // 诊断后缀：[页面video数:各自时长] —— 选错元素时一眼能看出来
      const diag = v.__cxCandidates && v.__cxCandidates > 1
        ? ` · [${v.__cxCandidates}个:${v.__cxAllDur}]`
        : '';
      // 显示**实际** playbackRate，不是配置值。
      // 之前直接写 CFG.rate，于是倍速掉了浮窗照样显示 2x ——
      // 实测整段只有 0.82 倍，用户和 AI 都以为在 2 倍跑（据此算出的时长全错）。
      const real = Number.isFinite(v.playbackRate) ? Math.round(v.playbackRate * 100) / 100 : CFG.rate;
      const drift = Math.abs(real - CFG.rate) > 0.05;
      setStatus(`${cur}/${dur} · ${real}x${drift ? ' ⚠目标' + CFG.rate + 'x' : ''} · 静音${diag}`);
      return;
    }

    // 顶层看不到跨域 iframe 里的 video。只要页面上还有视频 iframe，就不能判“无视频”
    // 直接跳走——后台标签页的定时器/心跳会被节流，6 秒没消息不代表视频播完了。
    if (hasVideoFrame()) {
      noVideoSince = 0;
      if (!videoFrameSince) videoFrameSince = Date.now();
      beat(null, 'remote'); // 否则 cxa ext alive 在跨域 iframe 场景下看不到心跳
      // 有视频 iframe 但从来没有收到过子 frame 心跳：多半是 content script
      // 没注入（URL 不匹配/扩展未重载），顶层再等也等不到 ended，必须兜底跳过。
      if (!remoteVideoAt && Date.now() - videoFrameSince > CFG.remoteGraceMs) {
        videoFrameSince = 0;
        setStatus('子窗口一直没响应 → 尝试跳过');
        goNext();
        return;
      }
      setStatus(remoteVideoAt ? '子窗口视频播放中…' : '视频在子窗口，等待结束事件…');
      return;
    }
    videoFrameSince = 0;
    if (!noVideoSince) { noVideoSince = Date.now(); setStatus('无视频，等待跳过…'); return; }
    if (remoteVideoAt && Date.now() - remoteVideoAt < 6000) {
      setStatus('子窗口视频播放中…');
      return;
    }
    if (Date.now() - noVideoSince > CFG.skipDelayMs) {
      goNext();
      noVideoSince = Date.now();
    }
  }

  /* ---------------- 启动 ---------------- */
  setInterval(tickLocal, CFG.checkMs);
  tickLocal();

  if (!IS_TOP) {
    // 顶层发现同页还有视频时，会发 cx.prime 让这个 frame 自己点亮播放器
    window.addEventListener('message', function (e) {
      if (!e || !e.data) return;
      const t = e.data.type;
      if (t !== PRIME_MSG && t !== PAUSE_MSG && t !== RESUME_MSG && t !== REQ_NEXT_MSG && t !== REQ_RESUME_MSG) return;
      try {
        if (!/(^|\.)chaoxing\.com$/.test(new URL(e.origin).hostname)) return;
      } catch (err) {
        return;
      }
      if (t === PAUSE_MSG) {
        state.enabled = false;
        pauseAllSameOrigin();
        return;
      }
      if (t === REQ_NEXT_MSG || t === REQ_RESUME_MSG) {
        if (!state.enabled) {
          try { window.top.postMessage({ type: NAV_MSG, seq: Number(e.data.seq) || 0, clicked: false }, '*'); } catch (err) {}
          return;
        }
        refreshPath();
        const afterId = String((e.data && e.data.afterId) || currentChapterId() || '');
        let clicked = false;
        let kind = '';
        if (t === REQ_RESUME_MSG) {
          const item = findNextUnfinished(afterId);
          if (item) { try { item.click(); clicked = true; kind = 'resume'; } catch (err) {} }
        } else {
          const btn = findNextButton();
          if (btn) { try { btn.click(); clicked = true; kind = 'button'; } catch (err) {} }
          if (!clicked) {
            const item = findNextUnfinished(afterId);
            if (item) { try { item.click(); clicked = true; kind = 'catalog'; } catch (err) {} }
          }
          // 只有视频/课程页才允许点“返回”；别把答题/资料 iframe 里的“返回”点了。
          if (!clicked && PATH.ok) {
            const back = findBackButton();
            if (back) {
              markNeedNext(afterId);
              try { back.click(); clicked = true; kind = 'back'; } catch (err) {}
            }
          }
        }
        try { window.top.postMessage({ type: NAV_MSG, seq: Number(e.data.seq) || 0, clicked: clicked, kind: kind }, '*'); } catch (err) {}
        return;
      }
      if (t === RESUME_MSG) state.enabled = true;
      const v = findLocalVideo();
      if (v && !v.__cxDone) primeVideo(v);
    }, false);
  }

/** 给 background 的自更新检查用：页面里还有没播完的视频（播放或暂停）就算忙。 */
  function isBusy() {
    try {
      const v = findAnyVideo();
      if (v && !v.ended) return true;
    } catch (e) { }
    const now = Date.now();
    for (const info of remoteFrames.values()) {
      if (info.hasVideo && !info.ended && now - info.at < 15000) return true;
    }
    return false;
  }

  if (IS_TOP) {
    try {
      chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
        if (msg && msg.type === 'cx.isBusy') sendResponse({ busy: isBusy() });
      });
    } catch (e) { }

    function boot() {
      ensurePanel();
      setStatus('已启动，等待视频…');
      setInterval(tickTop, CFG.checkMs);
      tickTop();
      tryResumeNext();
      let resumeOnRestoreAt = 0;
      window.addEventListener('pageshow', function (e) {
        if (!e.persisted) return;
        const now = Date.now();
        if (now - resumeOnRestoreAt < 2000) return;
        resumeOnRestoreAt = now;
        setTimeout(function () { tryResumeNext(); }, 800);
      });
      // 跨域视频 iframe 的 ended 事件只能 postMessage 上来；这里接住并跳下一节。
      window.addEventListener('message', function (e) {
        if (!e || !e.data) return;
        try {
          if (!/(^|\.)chaoxing\.com$/.test(new URL(e.origin).hostname)) return;
        } catch (err) {
          return;
        }
        if (e.data.type === STATE_MSG) {
          remoteVideoAt = Date.now();
          if (e.source) {
            const prev = remoteFrames.get(e.source);
            if (prev && !e.data.ended) prev.advanced = false;
          }
          if (e.source) {
            const old = remoteFrames.get(e.source) || {};
            remoteFrames.set(e.source, {
              at: remoteVideoAt,
              hasVideo: !!e.data.hasVideo,
              ended: !!e.data.ended,
              paused: !!e.data.paused,
              current: Number(e.data.current) || 0,
              duration: Number(e.data.duration) || 0,
              done: !!old.done,
              primeSentAt: old.primeSentAt || 0,
              advanced: !!old.advanced,
            });
          }
          if (e.data.ended) onRemoteEnded(e.source);
          return;
        }
        if (e.data.type === ENDED_MSG) {
          remoteVideoAt = Date.now();
          onRemoteEnded(e.source);
        }
        if (e.data.type === NAV_MSG) {
          if (navPending && Number(e.data.seq) === navPending.seq) {
            if (e.data.clicked) {
              navPending.clicked = true;
              setStatus('子窗口已跳转');
            }
          }
        }
      }, false);
    }
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', boot);
    } else {
      boot();
    }
  }
})();


