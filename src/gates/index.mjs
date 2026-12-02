/**
 * 判据门。
 *
 * 约定：每个门返回 { id, status: 'pass'|'fail'|'skip', message, evidence }。
 * - fail 必须带 evidence（可复核的数据），不允许只给布尔
 * - skip 表示前置条件不满足，不是通过
 */
import fs from 'node:fs';
import { findChrome, readChromeVersion } from '../browser/chrome.mjs';
import { loadCookies, looksLoggedIn } from '../auth/cookies.mjs';
import { request, ENDPOINTS } from '../api/client.mjs';
import { listCourses } from '../api/courses.mjs';
import { listEvidence } from '../evidence/play.mjs';

const ok = (id, message, evidence = {}) => ({ id, status: 'pass', message, evidence });
const bad = (id, message, evidence = {}) => ({ id, status: 'fail', message, evidence });
const skip = (id, message, evidence = {}) => ({ id, status: 'skip', message, evidence });

/** env：Node 版本 + Chrome 可定位 */
export async function gateEnv() {
  const nodeMajor = Number(process.versions.node.split('.')[0]);
  const evidence = { node: process.version, platform: process.platform };

  if (nodeMajor < 22) {
    return bad('env', `Node ${process.version} 过低，需要 >=22（依赖全局 WebSocket）`, evidence);
  }

  try {
    const chrome = findChrome();
    evidence.chromePath = chrome;
    evidence.chromeVersion = readChromeVersion(chrome);
    return ok('env', 'Node 与 Chrome 满足要求', evidence);
  } catch (error) {
    return bad('env', error.message, evidence);
  }
}

/** auth：cookie 存在且真实接口不返回"请重新登录" */
export async function gateAuth(cookies = loadCookies()) {
  const evidence = { cookieCount: Object.keys(cookies).length, hasKeyCookie: looksLoggedIn(cookies) };
  if (!evidence.cookieCount) {
    return bad('auth', '没有 cookie。先跑 `cxstudy auth login` 或导入浏览器导出文件', evidence);
  }

  try {
    const res = await request(`${ENDPOINTS.courseList}?view=json&rss=1`, { cookies });
    evidence.status = res.status;
    evidence.result = res.json?.result ?? null;
    evidence.msg = res.json?.msg ?? null;
    if (res.authenticated) return ok('auth', '会话可用', evidence);
    return bad('auth', '会话失效：接口返回未登录', evidence);
  } catch (error) {
    return bad('auth', '请求失败: ' + error.message, evidence);
  }
}

/** target：课程参数能命中课程列表 */
export async function gateTarget({ courseId, classId, cookies = loadCookies() }) {
  const evidence = { courseId: courseId ?? null, classId: classId ?? null };
  if (!courseId || !classId) {
    return fail2('target', '缺少 --cid 或 --clz', evidence);
  }
  const { authenticated, courses } = await listCourses({ cookies });
  if (!authenticated) return skip('target', '会话不可用，无法校验课程参数', evidence);
  const hit = courses.find((c) => String(c.courseId) === String(courseId) && String(c.classId) === String(classId));
  evidence.courseCount = courses.length;
  if (hit) {
    evidence.courseName = hit.name;
    return ok('target', `命中课程: ${hit.name}`, evidence);
  }
  return fail2('target', '在课程列表里找不到该 courseId/classId 组合', evidence);
}

const fail2 = (id, message, evidence) => ({ id, status: 'fail', message, evidence });

/**
 * reachable：能打开知识点页并让 video 进入可播放状态。
 * 需要浏览器会话；由调用方传入，避免门自己反复起浏览器。
 */
export async function gateReachable({ session, courseId, classId, personId, knowledgeId }) {
  if (!session || !knowledgeId) {
    return skip('reachable', '缺少浏览器会话或知识点 id', {});
  }
  const { inspectKnowledge } = await import('../browser/player.mjs');
  const { cardsUrl } = await import('../api/chapters.mjs');

  await session.goto(cardsUrl({ courseId, classId, personId, knowledgeId }), 7000);
  const info = await inspectKnowledge(session);

  const evidence = {
    knowledgeId,
    modules: info.modules,
    hasVideo: info.hasVideo,
    duration: info.videoEl?.duration ?? null,
    jobState: info.jobState,
  };

  if (!info.hasVideo) {
    return skip('reachable', '该知识点不含视频（可能只有文档/作业）', evidence);
  }
  if (!info.videoEl?.found) {
    return fail2('reachable', '存在视频模块但取不到 video 元素', evidence);
  }
  return ok('reachable', '视频元素可用', evidence);
}

/**
 * progress：播放前后「已完成任务点」计数是否变化。
 *
 * 判据本身只做一件事：比较两次读数。它不预设结论。
 *
 * 已知事实（详见 docs/PROGRESS-FINDINGS.md）：
 *   - 用本工具的 CLI（headless 或有头）播放，计数**可以**变化（2026-11-28 实测 38→43）
 *   - 用 extension/ 里的浏览器扩展，在用户自己登录过的浏览器里播放，也会变化
 *   - 变不变的关键是那次运行是否拿到了平台下发的课程级 cookie（<courseid>enc / ut / cpi / t）
 *
 * 所以这里不写"恒红"也不写"恒绿"——有读数就按读数判，没读数就说没读数。
 */
export async function gateProgress({ before, after }) {
  const evidence = { before: before ?? null, after: after ?? null, sampledAt: new Date().toISOString() };

  if (!before || !after) {
    return skip(
      'progress',
      '未提供播放前后的进度读数，这一门判不了（不是没通过）。要判就带 --cid/--clz 先完整播完一段再核对；记账的完整条件是播完整个视频（见 docs/PROGRESS-FINDINGS.md 第 10 节）',
      evidence
    );
  }

  const grew = (after.done ?? 0) > (before.done ?? 0);
  if (grew) {
    return ok('progress', `计数增加: ${before.done}/${before.total} → ${after.done}/${after.total}`, evidence);
  }
  return fail2(
    'progress',
    `计数未增加: ${before.done}/${before.total} → ${after.done}/${after.total}（先确认视频是完整播完的——没播完不记账，见 PROGRESS-FINDINGS 第 10 节）`,
    evidence
  );
}

/**
 * authentic：进度涨了，是不是**这个工具播的**？
 *
 * ## 为什么单开一门
 *
 * `progress` 只回答「计数变了没」。它**无法区分**：
 *   - 我们真播了一段视频，平台记上了
 *   - 别人自己算出 `enc` 发请求，把进度数字刷上去了
 *
 * 平台那边两种情况长得一样。但**本机有区别**：真播会落一条
 * `.cxstudy-evidence/play-<jobid>.json`（一串递增的 `currentTime` 采样），
 * 自己刷不会。
 *
 * 所以这一门比对的是「平台的数字」和「本机的物理痕迹」。
 *
 * ## 三态
 *
 * | 情况 | 判定 |
 * |---|---|
 * | 没给前后读数 | `skip`（同 progress，判不了就别冒充判过了） |
 * | 进度**没涨** | `pass`（没涨就不需要证据，不是这一门的事） |
 * | 进度涨了 **且有**证据 | `pass`，带采样点数与最近一条的时间 |
 * | 进度涨了 **且无**证据 | **`fail`**，明说「非本工具所为」 |
 *
 * **局限（写清，不假装）**：证据只能证明「这台机器上播过」，不能证明
 * 「涨的那几分正好是这几条播的」。跨机、跨工具的情况判断不了 —— 但那就是
 * `skip` 该出现的地方，不该硬判。
 */
export async function gateAuthentic({ before, after, evidenceDir }) {
  const grew = before && after ? (after.done ?? 0) > (before.done ?? 0) : false;
  const all = listEvidence(evidenceDir);

  const evidence = {
    before: before ? `${before.done}/${before.total}` : null,
    after: after ? `${after.done}/${after.total}` : null,
    grew,
    evidenceFiles: all.length,
    lastPlayedAt: all.length
      ? new Date(Math.max(...all.map((e) => Number(e.endedAt) || 0))).toISOString()
      : null,
  };

  if (!before || !after) {
    return skip('authentic', '未提供播放前后的进度读数，无法比对「数字」与「本机痕迹」', evidence);
  }

  if (!grew) {
    return ok('authentic', '进度没有增长，这一门不适用（没有需要解释的增量）', evidence);
  }

  if (all.length === 0) {
    return bad(
      'authentic',
      '进度增长了，但本机**没有任何**播放证据（.cxstudy-evidence/ 为空）。' +
        '这意味着这次进度不是 `cxa play` 播出来的 —— 可能是别的工具/脚本直接改了进度。' +
        '本工具不阻止这种行为，但会如实报告。',
      evidence,
    );
  }

  // 有证据：先做「这条证据能不能解释这次的增量」的**结构校验**，再校验采样递增。
  //
  // 第三次评审 P1：旧实现只要 `.cxstudy-evidence/` 里有**任意**一个文件、且它的 samples 递增，
  // 就算通过 —— 手写两行 JSON（`{samples:[{currentTime:1},{currentTime:2}]}`）即可收买这一门。
  // 现在要求三条**只有真播放才会同时满足**的性质：
  //   ① 时间对得上：证据的 endedAt 落在「这次播放」的窗口内（没给窗口就要求 12 小时内）
  //   ② 形状是我们写的：要么带 `backedBy === 'playKnowledge'`（新版本），
  //      要么带 `sampleCount` + `playedSec`（老版本）；两样都没有的就是手写的
  //   ③ 速率像真的：currentTime 的推进速度在 0.25x–4x 之间（手写 0→1 秒跳 100 秒会露馅）
  const now = Date.now();
  const winStart = Number(before?.at) || 0;
  const winEnd = Number(after?.at) || now;
  const RECENT_MS = 12 * 3600 * 1000;
  const inWindow = (t) => (winStart ? t >= winStart - 60_000 && t <= winEnd + 60_000 : now - t <= RECENT_MS);
  const shaped = all.filter((e) => {
    const t = Number(e.endedAt) || 0;
    // 只认「我们播放器写的」形状：新版本带 backedBy，老版本至少带 sampleCount+playedSec。
    // 两样都没有 = 手写的（评审就是拿两行 JSON 糊过去的）。
    const ours =
      e.backedBy === 'playKnowledge' ||
      (Number.isFinite(Number(e.sampleCount)) && Number.isFinite(Number(e.playedSec)));
    return ours && Array.isArray(e.samples) && t > 0 && inWindow(t);
  });
  evidence.usableEvidence = shaped.length;
  evidence.window = winStart ? `${new Date(winStart).toISOString()} → ${new Date(winEnd).toISOString()}` : '最近 12 小时';

  if (shaped.length === 0) {
    return bad(
      'authentic',
      '有播放证据文件，但**没有一条能解释这次的增量**：' +
        `要么时间对不上（要求落在 ${evidence.window} 内），` +
        '要么不是 `cxa play/watch` 写的（缺 backedBy/sampleCount/playedSec）。' +
        '手写一个只有 samples 的 JSON 不再能通过这一门。',
      evidence,
    );
  }
  // 之后的递增加速率检查只看「可用的」那批（上面 already 过滤过形状与时间窗）
  const usable = shaped;

  // 有证据：再校验「采样确实是递增的」，且推进速率像真的
  let monotonic = 0;
  let checked = 0;
  let rateSane = 0;
  for (const e of usable) {
    const s = Array.isArray(e.samples) ? e.samples : [];
    if (s.length < 2) continue;
    checked += 1;
    let inc = true;
    for (let i = 1; i < s.length; i++) {
      if (!(Number(s[i].currentTime) >= Number(s[i - 1].currentTime))) {
        inc = false;
        break;
      }
    }
    if (inc) monotonic += 1;

    // 速率体检：currentTime 的推进 / 采样时间的推进，应当落在 0.25x–4x。
    // 手写 `[{currentTime:0},{currentTime:100}]` 这类「一秒跳 100 秒」会在这里露馅。
    const t0 = Number(s[0].t);
    const t1 = Number(s[s.length - 1].t);
    const c0 = Number(s[0].currentTime);
    const c1 = Number(s[s.length - 1].currentTime);
    if (Number.isFinite(t0) && Number.isFinite(t1) && t1 > t0 && c1 > c0) {
      const r = (c1 - c0) / (t1 - t0);
      if (r >= 0.2 && r <= 4.5) rateSane += 1;
    }
  }
  evidence.monotonicOk = `${monotonic}/${checked}`;
  evidence.rateSane = `${rateSane}/${checked}`;

  if (checked > 0 && monotonic === 0) {
    return bad(
      'authentic',
      '有播放证据文件，但**没有任何一条**的 currentTime 是递增的 —— 这不像真播放留下的痕迹',
      evidence,
    );
  }

  // 全部证据的采样速率都不合理 → 判不可信（宁可判红，也不放过「数字涨了但没真播」）
  if (checked > 0 && rateSane === 0) {
    return bad(
      'authentic',
      '有播放证据，但**没有一条**的推进速率像真实播放（要求 0.25x–4x）—— ' +
        '证据看起来是手写的（比如 1 秒跳了 100 秒）',
      evidence,
    );
  }

  return ok(
    'authentic',
    `进度增长有本机播放记录支撑（${usable.length} 条可用证据，${monotonic}/${checked} 条采样递增，${rateSane} 条速率合理）`,
    evidence,
  );
}


export async function runGates(options = {}) {
  const only = options.only && options.only.length ? new Set(options.only) : null;
  const ctx = options.context || {};
  const want = (id) => !only || only.has(id);
  const results = [];

  if (want('env')) results.push(await gateEnv());
  const cookies = ctx.cookies || loadCookies();
  if (want('auth')) results.push(await gateAuth(cookies));
  // target 门**必须在结果里显形**：旧写法 `want('target') && (ctx.courseId || ctx.classId)`
  // 在没给 `--cid/--clz` 时把门整个跳过 —— `cxa check` 的结果里**一条 target 都没有**，
  // 而 gateTarget 自己那条「缺少 --cid 或 --clz」的分支永远走不到（第三次评审 P1）。
  //
  // 但「没给目标」不等于「目标错了」：直接判 fail 会让每个人的日常 `cxa check` 变红。
  // 所以分两种：给了参数 → 真校验（不对就 fail）；没给 → 显式 skip 并说清「不适用，不是通过」。
  if (want('target')) {
    const hasTarget = Boolean(ctx.courseId || ctx.classId);
    results.push(
      hasTarget
        ? await gateTarget({ ...ctx, cookies })
        : skip('target', '没给 --cid/--clz，target 门不适用（**不是通过**）；要校验就带上课程参数', {
            courseId: null,
            classId: null,
          }),
    );
  }
  if (want('reachable')) results.push(await gateReachable(ctx));
  if (want('progress')) results.push(await gateProgress(ctx));
  // authentic 紧跟 progress：progress 说「变了没」，authentic 说「是不是我们干的」。
  // 两门一起看才完整 —— 单看 progress 会把「别人刷的」也算成成功。
  if (want('authentic')) results.push(await gateAuthentic(ctx));

  return results;
}

/** 汇总三数：pass / fail / skip */
export function summarize(results) {
  const counts = { pass: 0, fail: 0, skip: 0 };
  for (const r of results) counts[r.status] = (counts[r.status] || 0) + 1;
  return { total: results.length, ...counts, green: counts.fail === 0 && counts.skip === 0 };
}
