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

  const CFG = {
    rate: readRate(),
    skipDelayMs: 3000,
    checkMs: 1500,
    decodeGraceMs: 6000, // 打开后 6 秒还没出画面 = 只有封面
    heartbeatMs: 5000,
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
    try {
      if (!v.muted) v.muted = true;
      if (v.volume !== 0) v.volume = 0;
      if (Math.abs(v.playbackRate - CFG.rate) > 0.01) v.playbackRate = CFG.rate;
      if (v.paused) { const p = v.play(); if (p && p.catch) p.catch(() => {}); }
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
  let remoteVideoAt = 0;

  function notifyTopEnded() {
    if (IS_TOP) return;
    try { window.top.postMessage({ type: ENDED_MSG }, '*'); } catch (e) {}
  }

  function notifyTopState(v) {
    if (IS_TOP) return;
    try {
      window.top.postMessage({
        type: STATE_MSG,
        ended: !!v.ended,
        paused: !!v.paused,
        current: Number(v.currentTime) || 0,
        duration: Number.isFinite(v.duration) ? Number(v.duration) : null,
      }, '*');
    } catch (e) {}
  }

  /* ---------------- 每个 frame：管本地 video ---------------- */
  let localSeenAt = 0;
  function tickLocal() {
    const v = findLocalVideo();
    if (!v) return;
    localSeenAt = Date.now();
    hookVideoEvents(v); // 事件纠偏（后台不被节流）；下面的 applyMute 是首次应用
    applyMute(v);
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
    eachDoc((doc) => {
      let nodes;
      try { nodes = doc.querySelectorAll('video'); } catch (e) { return; }
      for (const v of nodes) {
        if (!(v.currentSrc || v.src)) continue;
        const d = Number.isFinite(v.duration) ? v.duration : 0;
        candidates.push({ v, d });
      }
    }, document, 0);
    if (!candidates.length) return null;
    candidates.sort((a, b) => b.d - a.d);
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

  function findNextButton() {
    let btn = null;
    eachDoc((doc) => {
      if (btn) return;
      let els;
      try { els = doc.querySelectorAll('a,button,div,span'); } catch (e) { return; }
      for (const el of els) {
        // 血泪 bug：浮窗自己也有一个「下一节」按钮。goNext() 查找时先命中它，
        // 点下去只是再调一次 goNext()，页面原地不动 —— 表现就是“播完自动停、跳不过去”。
        if (panel && (el === panel || panel.contains(el))) continue;
        const t = (el.innerText || '').trim();
        if (t !== '下一节' && t !== '下一章' && t !== '下一个') continue;
        if (t.length > 4) continue;
        if (el.offsetParent === null) continue;
        btn = el;
        return;
      }
    }, document, 0);
    return btn;
  }

  function findBackButton() {
    let btn = null;
    eachDoc((doc) => {
      if (btn) return;
      let els;
      try { els = doc.querySelectorAll('a,button,div,span'); } catch (e) { return; }
      for (const el of els) {
        // 血泪 bug：浮窗自己也有一个「下一节」按钮。goNext() 查找时先命中它，
        // 点下去只是再调一次 goNext()，页面原地不动 —— 表现就是“播完自动停、跳不过去”。
        if (panel && (el === panel || panel.contains(el))) continue;
        const t = (el.innerText || '').trim();
        if (t !== '返回课程' && t !== '返回' && t !== '返回列表') continue;
        if (t.length > 6) continue;
        if (el.offsetParent === null) continue;
        btn = el;
        return;
      }
    }, document, 0);
    return btn;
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

  function findNextUnfinished() {
    const items = [];
    eachDoc((doc) => {
      let nodes;
      try { nodes = [...doc.querySelectorAll('.chapter_item')]; } catch (e) { return; }
      for (const it of nodes) items.push(it);
    }, document, 0);
    const cur = currentChapterId();
    for (const item of items) {
      let clear = null;
      try { clear = item.querySelector('[class*="ans-job-icon-clear"]'); } catch (e) {}
      if (!clear) continue;
      if (cur && itemChapterId(item) === cur) continue; // 不点回当前这一节
      const t = (item.innerText || '').trim();
      if (!/\s\d+\s*$/.test(t)) continue;
      let title = null;
      try { title = item.querySelector('.catalog_title, .clicktitle, a'); } catch (e) {}
      if (title && title.offsetParent !== null) return title;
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
    panel.innerHTML =
      '<div style="font-weight:700;margin-bottom:4px">超星自动连播</div>' +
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

  const state = { enabled: true };
  let endedAt = 0;
  let noVideoSince = 0;

  function goNext() {
    if (!state.enabled) return false;

    // 1. 有「下一节」按钮就直接点
    const btn = findNextButton();
    if (btn) {
      setStatus('→ 下一节');
      try { btn.click(); } catch (e) {}
      endedAt = 0;
      noVideoSince = 0;
      return true;
    }

    // 2. 目录就在当前页/iframe 里：直接点下一个未完成章节。
    //    这比「返回列表」少一次整页导航，也不会因为找不到返回按钮而卡死。
    const nextItem = findNextUnfinished();
    if (nextItem) {
      setStatus('→ 下一个未完成章节');
      try { sessionStorage.setItem(NEED_NEXT_KEY, '1'); } catch (e) {}
      try { nextItem.click(); } catch (e) {}
      endedAt = 0;
      noVideoSince = 0;
      return true;
    }

    // 3. 有「返回课程」按钮就点它
    const back = findBackButton();
    if (back) {
      setStatus('→ 返回课程，找下一个未完成');
      try { sessionStorage.setItem(NEED_NEXT_KEY, '1'); } catch (e) {}
      try { back.click(); } catch (e) {}
      return true;
    }

    // 4. 没有可见按钮：回浏览器上一页（正常从章节列表点进来，上一页就是列表）
    try {
      sessionStorage.setItem(NEED_NEXT_KEY, '1');
      if (history.length > 1) {
        setStatus('→ 返回上一页，找下一个未完成');
        history.back();
        return true;
      }
    } catch (e) {}

    // 5. 最后兜底：按 courseId/clazzid 回到课程页，让 tryResumeNext 接着找
    const listUrl = courseFallbackUrl();
    if (listUrl) {
      setStatus('→ 回课程目录，找下一个未完成');
      try { sessionStorage.setItem(NEED_NEXT_KEY, '1'); } catch (e) {}
      location.href = listUrl;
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
    let need = false;
    try { need = sessionStorage.getItem(NEED_NEXT_KEY) === '1'; } catch (e) {}
    if (!need) return;
    try { sessionStorage.removeItem(NEED_NEXT_KEY); } catch (e) {}
    setStatus('列表页：找下一个未完成…');
    setTimeout(() => {
      const next = findNextUnfinished();
      if (next) {
        setStatus('→ 下一个未完成任务点');
        next.click();
      } else {
        setStatus('没有未完成的任务点了');
      }
    }, 1500);
  }

  function tickTop() {
    if (!state.enabled) return;
    refreshPath();
    if (!PATH.ok) {
      setStatus('⛔ ' + PATH.reason);
      beat(null);
      return;
    }
    const v = findAnyVideo();

    if (v) {
      noVideoSince = 0;
      // 只有封面、没有解码：readyState 卡在 0/1 且 videoWidth=0。
      // 常见于内置浏览器 / 远程桌面 / HEVC 解不了 —— 这时播了也是白播，直接停下报原因。
      if (v.readyState <= 1 || !v.videoWidth) {
        if (!decodeSince) decodeSince = Date.now();
        if (Date.now() - decodeSince > CFG.decodeGraceMs) {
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
        if (Date.now() - endedAt > 1500) { goNext(); endedAt = 0; }
        setStatus('本段播完 → 下一节');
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

    if (!noVideoSince) { noVideoSince = Date.now(); setStatus('无视频，等待跳过…'); return; }
    // 顶层读不到跨域 iframe 里的 video，但子 frame 每 1.5s 会报一次状态。
    // 6 秒内还有心跳就说明视频在播，绝不能按「无视频」跳走。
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

  if (IS_TOP) {
    function boot() {
      ensurePanel();
      setStatus('已启动，等待视频…');
      setInterval(tickTop, CFG.checkMs);
      tickTop();
      tryResumeNext();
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
          if (e.data.ended) scheduleNext();
          return;
        }
        if (e.data.type === ENDED_MSG) scheduleNext();
      }, false);
    }
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', boot);
    } else {
      boot();
    }
  }
})();
