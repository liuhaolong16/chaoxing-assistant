/**
 * 抗踢自愈的判定单测（kick.mjs + recover.mjs）。
 *
 * 为什么值得单独测：真跑一次「被踢」要等老师在课上发题、或者手动去别的标签点作业，
 * 复现成本极高；而判定写错的两种坏法都很隐蔽——
 *   ① 把正常播完误判成中断 → 每个视频都白重入 3 次；
 *   ② 把被踢误判成播完 → 报表显示「完成」，实际进度没动（最危险）。
 * 所以判定与重入全部抽成纯逻辑，用假 play 函数跑循环。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isLoginLike, judgeGone, classifyOutcome, kickReasonText } from '../src/browser/kick.mjs';
import { playWithRecovery, RESUME_BACKOFF_SEC } from '../src/browser/recover.mjs';

/** 正常的课程播放页（不是登录页） */
const coursePage = {
  href: 'https://mooc1.chaoxing.com/mycourse/studentstudy?chapterId=1&courseId=2&clazzid=3&cpi=4&mooc2=1',
  title: '高分子化学',
  text: '任务点 视频',
};

test('isLoginLike：passport 地址算登录落点', () => {
  assert.equal(isLoginLike({ href: 'https://passport2.chaoxing.com/login?fid=31256' }), true);
  assert.equal(isLoginLike({ href: 'https://fxlogin.chaoxing.com/auth/carsilogin_qikan.jsp' }), true);
});

test('isLoginLike：课程页不算；正文出现「其他设备登录」才算', () => {
  assert.equal(isLoginLike(coursePage), false);
  assert.equal(isLoginLike({ href: coursePage.href, title: '提示', text: '您的账号已在其他设备登录' }), true);
  assert.equal(isLoginLike(null), false);
});

test('judgeGone：明确播到结尾 = 正常结束，不重入', () => {
  const v = judgeGone({ page: coursePage, playedSec: 239, durationSec: 240, lastKnown: { ended: true } });
  assert.deepEqual(v, { interrupted: false, reason: null });
  const w = judgeGone({ page: coursePage, playedSec: 240, durationSec: 240 });
  assert.equal(w.interrupted, false);
});

test('judgeGone：播到一半 iframe 没了 = 被切断，并报缺口', () => {
  const v = judgeGone({ page: coursePage, playedSec: 61, durationSec: 240, lastKnown: { currentTime: 61, duration: 240 } });
  assert.equal(v.interrupted, true);
  assert.equal(v.reason, 'cut');
  assert.equal(v.missing, 179);
});

test('judgeGone：被赶到登录页 = login（优先于进度判断）', () => {
  const v = judgeGone({ page: { href: 'https://passport2.chaoxing.com/login' }, playedSec: 238, durationSec: 240 });
  assert.equal(v.reason, 'login');
});

test('judgeGone：一点没播就消失 = vanish', () => {
  const v = judgeGone({ page: coursePage, playedSec: 0 });
  assert.equal(v.reason, 'vanish');
});

test('judgeGone：时长未知但播过一段就消失 = 保守算 cut', () => {
  const v = judgeGone({ page: coursePage, playedSec: 30, durationSec: null });
  assert.equal(v.reason, 'cut');
});

test('classifyOutcome：stalled/failed 都算中断，skipped 不算', () => {
  assert.equal(classifyOutcome({ status: 'stalled' }).interrupted, true);
  assert.equal(classifyOutcome({ status: 'failed' }).interrupted, true);
  assert.equal(classifyOutcome({ status: 'skipped' }).interrupted, false);
  assert.equal(classifyOutcome({ status: 'played', gone: false }).interrupted, false);
});

test('kickReasonText：每种原因都有人话', () => {
  assert.match(kickReasonText('login'), /登录/);
  assert.match(kickReasonText('cut'), /切断/);
  assert.match(kickReasonText('vanish'), /不见/);
  assert.notEqual(kickReasonText(''), '');
});

/** 造一个 play 桩：按调用次数给出预设结果，并记下每次收到的 resumeAt */
function stubPlay(results) {
  const calls = [];
  const fn = async (_session, opts) => {
    const r = results[Math.min(calls.length, results.length - 1)];
    calls.push({ resumeAt: opts.resumeAt, jobid: opts.jobid });
    return typeof r === 'function' ? r(opts) : r;
  };
  return { fn, calls };
}

const playedOk = {
  status: 'played',
  kind: 'video',
  gone: false,
  evidence: { playedSec: 240, durationSec: 240, samples: [] },
};

const cutAt = (playedSec) => ({
  status: 'played',
  kind: 'video',
  gone: true,
  page: coursePage,
  lastKnown: { currentTime: playedSec, duration: 240, ended: false },
  evidence: { playedSec, durationSec: 240, samples: [] },
});

test('recover：一次播完 → attempts=1，没有 kick', async () => {
  const s = stubPlay([playedOk]);
  const r = await playWithRecovery({}, { jobid: 'job-1', play: s.fn });
  assert.equal(r.status, 'played');
  assert.equal(r.attempts, 1);
  assert.equal(r.kicks.length, 0);
  assert.equal(s.calls.length, 1);
});

test('recover：先被切断再续播 → 第二次带断点（回退 2 秒）', async () => {
  const s = stubPlay([cutAt(61), playedOk]);
  const r = await playWithRecovery({}, { jobid: 'job-1', play: s.fn, reentryDelayMs: 1 });
  assert.equal(r.status, 'played');
  assert.equal(r.kicks.length, 1);
  assert.equal(s.calls.length, 2);
  assert.equal(s.calls[1].resumeAt, 61 - RESUME_BACKOFF_SEC);
  assert.equal(s.calls[1].jobid, 'job-1'); // 重入必须还是同一个任务点
});

test('recover：被赶到登录页 → 立刻停手，状态 kicked，不再重入', async () => {
  const kicked = {
    status: 'played',
    gone: true,
    page: { href: 'https://passport2.chaoxing.com/login' },
    evidence: { playedSec: 61, durationSec: 240, samples: [] },
  };
  const s = stubPlay([kicked, playedOk]);
  const r = await playWithRecovery({}, { jobid: 'job-1', play: s.fn, reentryDelayMs: 1 });
  assert.equal(r.status, 'kicked');
  assert.equal(r.kicks.length, 1);
  assert.equal(s.calls.length, 1);
});

test('recover：一直卡住 → 重入 maxReentry 次后失败，kicks 记录完整', async () => {
  const stalled = { status: 'stalled', evidence: { playedSec: 30, durationSec: 240, samples: [] } };
  const s = stubPlay([stalled]);
  const r = await playWithRecovery({}, { jobid: 'job-1', play: s.fn, reentryDelayMs: 1, maxReentry: 2 });
  assert.equal(r.status, 'failed');
  assert.equal(r.kicks.length, 3); // 首轮 + 2 次重入都失败
  assert.equal(s.calls.length, 3);
});

test('recover：maxReentry=0 时退化成旧行为（不重入）', async () => {
  const s = stubPlay([cutAt(61)]);
  const r = await playWithRecovery({}, { jobid: 'job-1', play: s.fn, maxReentry: 0 });
  assert.equal(r.status, 'failed');
  assert.equal(s.calls.length, 1);
});

// ---- 登录态：给了重登回调才自动重登，没给就停手 ----

test('recover：被赶到登录页 + 重登成功 → 续播这一段，kick 标记 relogged', async () => {
  const kicked = {
    status: 'played',
    gone: true,
    page: { href: 'https://passport2.chaoxing.com/login' },
    evidence: { playedSec: 61, durationSec: 240, samples: [] },
  };
  const s = stubPlay([kicked, playedOk]);
  const relogCalls = [];
  const r = await playWithRecovery({}, {
    jobid: 'job-1',
    play: s.fn,
    reentryDelayMs: 1,
    recoverLogin: async () => (relogCalls.push(1), { ok: true, cookieCount: 19 }),
  });
  assert.equal(r.status, 'played');
  assert.equal(relogCalls.length, 1);
  assert.equal(s.calls.length, 2);
  assert.equal(s.calls[1].resumeAt, 61 - RESUME_BACKOFF_SEC); // 重登后从断点续，不从头
  assert.equal(r.kicks[0].relogged, true);
});

test('recover：重登失败 → 仍然 kicked，memo 写明原因，不再空转', async () => {
  const kicked = {
    status: 'played',
    gone: true,
    page: { href: 'https://passport2.chaoxing.com/login' },
    evidence: { playedSec: 61, durationSec: 240, samples: [] },
  };
  const s = stubPlay([kicked, playedOk]);
  const r = await playWithRecovery({}, {
    jobid: 'job-1',
    play: s.fn,
    reentryDelayMs: 1,
    recoverLogin: async () => ({ ok: false, reason: 'cooldown', text: '距上次自动重登太近' }),
  });
  assert.equal(r.status, 'kicked');
  assert.match(r.memo, /自动重登未成功/);
  assert.match(r.memo, /太近/);
  assert.equal(s.calls.length, 1);
});

test('recover：重登回调抛错不炸整轮，按失败处理', async () => {
  const kicked = {
    status: 'played',
    gone: true,
    page: { href: 'https://passport2.chaoxing.com/login' },
    evidence: { playedSec: 30, durationSec: 240, samples: [] },
  };
  const s = stubPlay([kicked, playedOk]);
  const r = await playWithRecovery({}, {
    jobid: 'job-1',
    play: s.fn,
    reentryDelayMs: 1,
    recoverLogin: async () => {
      throw new Error('浏览器起不来');
    },
  });
  assert.equal(r.status, 'kicked');
  assert.match(r.memo, /浏览器起不来/);
});
