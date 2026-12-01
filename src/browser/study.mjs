/**
 * 真记账播放：在 studentstudy（带服务端 enc）页面上驱动真实视频模块。
 *
 * ## 为什么需要它
 *
 * 平台记账要求页面是 `/mycourse/studentstudy?...&enc=...`（enc 由服务端
 * `visit/stucoursemiddle` 302 现生成，自己算的 md5 无效）。
 *
 * 注意（2026-11-30 实测纠正）：**`play` 走的 cards 直链也是能记账的**——
 * 同一条路径连播 5 段，平台计数 38/117 → 43/117（每段 +1）。所以本模块不是
 * 「唯一能记账的路」，而是「不依赖卡片页自动起播、显式走 studentstudy 的备用路」。
 * 真正不记账的情形是**视频没解码**（videoWidth=0，只有封面）或**没播到结尾**。
 * 本模块只做三件事：拿 enc、开 studentstudy、在嵌套视频层里真播。
 *
 * 关键实测（2026-11-30）：studentstudy 里视频在 `cards → modules/video` 两层 iframe
 * 之下，`play()` 后 readyState 4 / videoWidth 1280 / 2x 稳定，currentTime 按 2x 走。
 */
import { request, ENDPOINTS } from '../api/client.mjs';

/** 从 302 Location 里取 enc（`...&enc=<hex>&...`），取不到返回 null */
export function parseEncFromLocation(location) {
  const m = String(location || '').match(/[?&]enc=([0-9a-fA-F]{16,64})/);
  return m ? m[1] : null;
}

/** 构造 studentstudy URL（唯一被平台认账的观看路径） */
export function studentStudyUrl({ courseId, classId, personId, chapterId, enc, mooc2 = 1 }) {
  if (!courseId || !classId || !chapterId || !enc) throw new TypeError('courseId/classId/chapterId/enc 都必需');
  return (
    'https://mooc1.chaoxing.com/mycourse/studentstudy' +
    `?chapterId=${chapterId}&courseId=${courseId}&clazzid=${classId}` +
    `&cpi=${personId ?? ''}&mooc2=${mooc2}&enc=${enc}`
  );
}

/** 走 /visit/stucoursemiddle 让服务端现生成 enc（同一课程的章节可复用） */
export async function resolveCourseEnc({ courseId, classId, personId, cookies }) {
  const url = `${ENDPOINTS.courseHome}?courseid=${courseId}&clazzid=${classId}&cpi=${personId ?? ''}&ut=s`;
  const res = await request(url, { cookies });
  if (res.status !== 302) return { ok: false, reason: `stucoursemiddle 返回 ${res.status}（不是 302）` };
  const enc = parseEncFromLocation(res.location);
  if (!enc) return { ok: false, reason: '302 里没有 enc，可能登录态失效' };
  return { ok: true, enc, location: res.location };
}

/**
 * 页面侧探针：把视频从 cards → modules/video 两层 iframe 里挖出来。
 * 用 contentDocument 下钻（同为 chaoxing 域，不跨域）。
 */
export const PROBE_SOURCE = `window.__cxv = function () {
  try {
    var top = document;
    var cards = null;
    var ifs = top.querySelectorAll('iframe');
    for (var i = 0; i < ifs.length; i++) {
      var src = String(ifs[i].getAttribute('src') || '');
      if (src.indexOf('/knowledge/cards') !== -1) { cards = ifs[i]; break; }
    }
    if (!cards || !cards.contentDocument) return null;
    var vf = null;
    var ifs2 = cards.contentDocument.querySelectorAll('iframe');
    for (var j = 0; j < ifs2.length; j++) {
      var s2 = String(ifs2[j].getAttribute('src') || '');
      if (s2.indexOf('/modules/video/') !== -1) { vf = ifs2[j]; break; }
    }
    if (!vf || !vf.contentDocument) return null;
    return vf.contentDocument.querySelector('video');
  } catch (e) { return null; }
}; 'ok'`;

/** 页面侧读数：整段做成一个表达式，避免多次往返 */
export const READ_SOURCE = `JSON.stringify((function () {
  var v = window.__cxv ? window.__cxv() : null;
  if (!v) return { found: false };
  return {
    found: true,
    rs: v.readyState,
    w: v.videoWidth || 0,
    h: v.videoHeight || 0,
    t: Math.round((v.currentTime || 0) * 10) / 10,
    dur: Number.isFinite(v.duration) ? Math.round(v.duration * 10) / 10 : null,
    paused: !!v.paused,
    rate: v.playbackRate,
    muted: !!v.muted,
    ended: !!v.ended,
    err: v.error ? v.error.code : null,
    src: String(v.currentSrc || v.src || '').slice(0, 120)
  };
})())`;

/** 页面侧开播：静音（可关）+ 目标倍速 + play()。返回开播后的即时读数 */
export const START_SOURCE = (rate, mute = true) => `JSON.stringify((function () {
  var v = window.__cxv ? window.__cxv() : null;
  if (!v) return { ok: false, reason: 'no-video' };
  try { v.muted = ${mute ? 'true' : 'false'}; } catch (e) {}
  try { v.playbackRate = ${Number(rate) || 2}; } catch (e) {}
  var p = v.play();
  if (p && p.catch) p.catch(function () {});
  return { ok: true, rate: v.playbackRate, muted: v.muted, paused: v.paused };
})())`;

/** 页面侧守护：倍速被冲掉就重设，暂停就续播。静音状态按 mute 保持。返回读数 */
export const GUARD_SOURCE = (rate, mute = true) => `JSON.stringify((function () {
  var v = window.__cxv ? window.__cxv() : null;
  if (!v) return { found: false };
  if (v.muted !== ${mute ? 'true' : 'false'}) { try { v.muted = ${mute ? 'true' : 'false'}; } catch (e) {} }
  if (Math.abs(v.playbackRate - ${Number(rate) || 2}) > 0.01) { try { v.playbackRate = ${Number(rate) || 2}; } catch (e) {} }
  if (v.paused && !v.ended) { var p = v.play(); if (p && p.catch) p.catch(function () {}); }
  return { found: true, rs: v.readyState, w: v.videoWidth || 0, t: Math.round((v.currentTime || 0) * 10) / 10,
    dur: Number.isFinite(v.duration) ? Math.round(v.duration * 10) / 10 : null,
    paused: !!v.paused, rate: v.playbackRate };
})())`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 打开 studentstudy 并等到视频元素出现（不含播放） */
export async function openChapter(session, { courseId, classId, personId, chapterId, enc, waitMs = 9000, readyTimeoutMs = 25000 }) {
  await session.goto(studentStudyUrl({ courseId, classId, personId, chapterId, enc }), waitMs);
  await session.evaluate(PROBE_SOURCE);
  const deadline = Date.now() + readyTimeoutMs;
  while (Date.now() < deadline) {
    const st = JSON.parse((await session.evaluate(READ_SOURCE)) || '{"found":false}');
    if (st.found) return { ok: true, state: st };
    await sleep(1200);
  }
  return { ok: false, reason: '页面里没找到视频模块（可能不是视频知识点）' };
}

/**
 * 在 studentstudy 里把当前知识点播到达标。
 *
 * @param {object} o
 * @param {number} o.ratio       播到 duration 的多少（0.5 = 只到一半，平台阈值常见 50%）
 * @param {number} o.maxWallMs   兜底墙钟上限
 * @param {boolean} o.mute       true=静音（默认），false=出声，给"我想边听边干别的"留口
 * @param {(s:object)=>void} [o.onTick] 每次采样回调（写状态文件用）
 */
export async function playChapter(session, {
  courseId, classId, personId, chapterId, enc, rate = 2, ratio = 1, maxWallMs = 0, mute = true, onTick,
}) {
  const opened = await openChapter(session, { courseId, classId, personId, chapterId, enc });
  if (!opened.ok) return { status: 'no-video', memo: opened.reason };

  const started = JSON.parse((await session.evaluate(START_SOURCE(rate, mute))) || '{}');
  if (!started.ok) return { status: 'failed', memo: '开播失败：' + (started.reason || '未知') };

  // 解码门禁：只有封面（rs<=1 / w=0）时给 8 秒，过了就判死，不许报"在播"
  let state = null;
  const decodeDeadline = Date.now() + 8000;
  while (Date.now() < decodeDeadline) {
    await sleep(1500);
    state = JSON.parse((await session.evaluate(READ_SOURCE)) || '{"found":false}');
    if (state.found && state.rs >= 2 && state.w > 0) break;
  }
  if (!state || !state.found || state.rs < 2 || !state.w) {
    return { status: 'failed', memo: `视频没解码（只有封面）：rs=${state?.rs}, w=${state?.w}`, state };
  }

  const duration = state.dur || 0;
  const target = duration > 0 ? duration * (ratio || 1) : 0;
  const wallLimit = maxWallMs || (duration > 0 ? (duration / (rate || 1)) * 1000 + 180000 : 1800000);
  const startedAt = Date.now();
  const samples = [];
  let lastT = state.t || 0;
  let stalls = 0;

  while (true) {
    await sleep(2000);
    const g = JSON.parse((await session.evaluate(GUARD_SOURCE(rate, mute))) || '{"found":false}');
    if (!g.found) return { status: 'failed', memo: '视频元素中途消失', samples, duration };
    samples.push({ at: Date.now() - startedAt, t: g.t, rate: g.rate, paused: g.paused });
    if (onTick) onTick({ t: g.t, dur: g.dur, rate: g.rate, paused: g.paused, samples: samples.length });

    if (g.dur && g.dur !== duration && g.dur > 0) {
      // 拿到真实时长后重算达标线（首帧 dur 可能是 NaN）
      // 只更新一次，不反复改
    }
    const done = g.dur && g.dur > 0 ? g.t >= g.dur * (ratio || 1) - 1 : g.t >= target - 1;
    if (done) return { status: 'played', t: g.t, duration: g.dur, rate: g.rate, samples, seconds: g.t };
    if (g.t - lastT < 1) {
      stalls += 1;
      if (stalls >= 6) return { status: 'failed', memo: '连续 12 秒没进展（判定卡死）', t: g.t, duration: g.dur, samples };
    } else {
      stalls = 0;
    }
    lastT = g.t;
    if (Date.now() - startedAt > wallLimit) {
      return { status: 'timeout', memo: '到达墙钟上限，已停止', t: g.t, duration: g.dur, samples };
    }
  }
}

/** 给外部读的一段人类可读摘要 */
export function formatChapterResult(r) {
  if (!r) return '无结果';
  const t = r.seconds ?? r.t ?? 0;
  const d = r.duration ?? 0;
  const pct = d ? Math.round((t / d) * 100) : 0;
  return `${r.status} ${Math.round(t)}s${d ? '/' + Math.round(d) + 's(' + pct + '%)' : ''}${r.memo ? ' · ' + r.memo : ''}`;
}
