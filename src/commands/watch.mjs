/**
 * `cxa watch` —— 真记账的长时观看守护。
 *
 * 为什么做成"守护进程 + 状态文件"而不是"让 AI 一直盯着浏览器"：
 * 观看是几十分钟到几小时的阻塞任务，任何一个上下文都扛不住；
 * 主 agent 只需要 start 一次，然后每几分钟 status 一次，按规定轮询即可。
 *
 * 三个子命令：
 *   watch start  开一个（默认后台）守护，写状态文件
 *   watch status 读状态（--json 可机读）
 *   watch stop   停守护
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { ChromeSession } from '../browser/cdp.mjs';
import { loadCookies } from '../auth/cookies.mjs';
import { listChapters } from '../api/chapters.mjs';
import { resolveCourseEnc, playChapter, formatChapterResult } from '../browser/study.mjs';

const STATE_DIR = path.join(process.env.LOCALAPPDATA || os.homedir(), 'cxstudy', 'watch');
const STATE_FILE = path.join(STATE_DIR, 'state.json');
const STOP_FILE = path.join(STATE_DIR, 'stop.flag');

function ensureDir() {
  fs.mkdirSync(STATE_DIR, { recursive: true });
}

function writeState(patch) {
  ensureDir();
  let prev = {};
  try {
    prev = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  } catch {
    prev = {};
  }
  const next = { ...prev, ...patch, updatedAt: Date.now() };
  const tmp = STATE_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2), 'utf8');
  fs.renameSync(tmp, STATE_FILE);
  return next;
}

function readState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  } catch {
    return null;
  }
}

function isAlive(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function ageSec(ts) {
  return ts ? Math.round((Date.now() - ts) / 1000) : null;
}

/** 后台守护本体：前台阻塞，直到播完/失败/被 stop */
async function runWorker(flags) {
  ensureDir();
  try {
    fs.unlinkSync(STOP_FILE);
  } catch {
    /* 没有就算了 */
  }

  const courseId = Number(flags.cid);
  const classId = Number(flags.clz);
  const personId = Number(flags.cpi);
  const rate = Number(flags.rate) || 1; // 与 play 一致：默认 1x，要快显式 --rate 2
  const ratio = Number(flags.ratio) || 1;
  const limit = Number(flags.limit) || 0;
  const kid = flags.kid ? String(flags.kid) : '';
  // 默认静音：挂课通常在后台，没人想深夜被网课声音吵醒；--sound 才出声。
  const mute = !flags.sound;

  const base = {
    pid: process.pid,
    status: 'starting',
    courseId,
    classId,
    personId,
    rate,
    ratio,
    mute,
    startedAt: Date.now(),
    done: [],
    failed: [],
    skipped: [],
    current: null,
    lastError: null,
  };
  writeState(base);

  let session = null;
  try {
    const encRes = await resolveCourseEnc({ courseId, classId, personId, cookies: loadCookies() });
    if (!encRes.ok) throw new Error(encRes.reason);
    writeState({ enc: encRes.enc, status: 'running' });

    session = await ChromeSession.launch({ headless: !flags.headed, silent: mute, cookies: loadCookies() });
    const data = await listChapters(session, { courseId, classId, personId });
    if (!data?.chapters?.length) throw new Error('章节列表为空：' + (data?.reason || '未知'));

    writeState({ progress: data.progress || null, total: data.chapters.length });

    let targets = data.chapters.map((c, i) => ({ ...c, idx: i + 1 }));
    if (kid) targets = targets.filter((c) => String(c.knowledgeId) === kid);
    const fromKid = flags.from ? String(flags.from) : '';
    if (fromKid) {
      const at = targets.findIndex((c) => String(c.knowledgeId) === fromKid);
      if (at >= 0) targets = targets.slice(at);
    }
    if (limit > 0) targets = targets.slice(0, limit);

    writeState({ queue: targets.map((c) => ({ knowledgeId: c.knowledgeId, title: c.title })) });

    for (const t of targets) {
      if (fs.existsSync(STOP_FILE)) {
        writeState({ status: 'stopped', current: null });
        break;
      }
      writeState({ current: { knowledgeId: t.knowledgeId, title: t.title, idx: t.idx, t: 0, dur: null, since: Date.now() } });
      let lastWrite = 0;
      const result = await playChapter(session, {
        courseId,
        classId,
        personId,
        chapterId: t.knowledgeId,
        enc: encRes.enc,
        mute,
        rate,
        ratio,
        onTick: ({ t: cur, dur }) => {
          const now = Date.now();
          if (now - lastWrite < 4000) return;
          lastWrite = now;
          const st = readState() || {};
          writeState({
            current: { ...(st.current || {}), knowledgeId: t.knowledgeId, title: t.title, idx: t.idx, t: cur, dur, since: st.current?.since || now },
          });
        },
      });
      const row = { knowledgeId: t.knowledgeId, title: t.title, ...result, at: Date.now() };
      const st = readState() || {};
      if (result.status === 'played') writeState({ done: [...(st.done || []), row], current: null });
      else if (result.status === 'no-video') writeState({ skipped: [...(st.skipped || []), row], current: null });
      else writeState({ failed: [...(st.failed || []), row], current: null });
      await new Promise((r) => setTimeout(r, 1500));
    }

    const st = readState() || {};
    if (st.status !== 'stopped') writeState({ status: 'done', finishedAt: Date.now(), current: null });
  } catch (e) {
    writeState({ status: 'failed', lastError: String(e && e.message ? e.message : e) });
    process.exitCode = 2;
  } finally {
    if (session) await session.close().catch(() => {});
  }
}

/** /status 的人读格式 */
function formatStatus(st) {
  if (!st) return '没有状态文件（可能还没启动过）';
  const lines = [];
  const age = ageSec(st.updatedAt);
  lines.push(`状态: ${st.status}${age !== null ? `（${age}s 前更新）` : ''}`);
  if (st.courseId) lines.push(`课程: ${st.courseId} · 班级 ${st.classId} · ${st.rate}x · 达标线 ${Math.round((st.ratio || 1) * 100)}%`);
  if (st.progress) lines.push(`平台进度: ${st.progress.done}/${st.progress.total}`);
  if (st.queue) lines.push(`队列: ${st.queue.length} 个知识点`);
  if (st.current) {
    const c = st.current;
    const pct = c.dur ? Math.round((c.t / c.dur) * 100) : 0;
    lines.push(`正在播: [${c.idx}] ${c.title} · ${Math.round(c.t || 0)}s${c.dur ? '/' + Math.round(c.dur) + 's(' + pct + '%)' : ''}`);
  }
  lines.push(`完成 ${(st.done || []).length} · 跳过(非视频) ${(st.skipped || []).length} · 失败 ${(st.failed || []).length}`);
  for (const f of (st.failed || []).slice(-3)) lines.push(`  ✗ ${f.title || f.knowledgeId}: ${f.memo || f.status}`);
  if (st.lastError) lines.push(`错误: ${st.lastError}`);
  return lines.join('\n');
}

export async function cmdWatch({ log, has, arg, num, sub }) {
  const flags = {
    cid: num('cid'),
    clz: num('clz'),
    cpi: num('cpi'),
    rate: num('rate', 1), // 与 play、与 help 一致（默认 1x；要快显式 --rate 2）
    ratio: num('ratio', 1),
    limit: num('limit', 0),
    kid: arg('kid'),
    from: arg('from'),
    headed: has('headed'),
    sound: has('sound'),
  };

  if (sub === 'worker') return runWorker(flags);

  if (sub === 'stop') {
    const st = readState();
    ensureDir();
    fs.writeFileSync(STOP_FILE, String(Date.now()), 'utf8');
    if (st?.pid && isAlive(st.pid)) {
      try {
        process.kill(st.pid);
      } catch {
        /* 已退出 */
      }
    }
    writeState({ status: 'stopped', current: null, finishedAt: Date.now() });
    log('已请求停止（后台会在下一次采样时退出）');
    return 0;
  }

  if (sub === 'status') {
    const st = readState();
    if (has('json')) {
      log(JSON.stringify({ ok: !!st, alive: isAlive(st?.pid), ...(st || {}) }));
    } else {
      log(formatStatus(st));
    }
    return st ? 0 : 1;
  }

  if (sub === 'start') {
    if (!flags.cid || !flags.clz || !flags.cpi) {
      log('需要 --cid --clz --cpi（课程/班级/人名 ID，`cxa courses --json` 里都有）');
      return 1;
    }
    const st = readState();
    if (st?.status === 'running' && isAlive(st.pid)) {
      log(`已有守护在跑（pid ${st.pid}）：${st.current ? st.current.title : ''}。要换先 watch stop`);
      return 1;
    }

    const passthrough = [];
    for (const [k, v] of Object.entries(flags)) {
      if (v === undefined || v === null || v === false || v === '' || v === 0) continue;
      passthrough.push('--' + k, String(v));
    }
    const self = process.argv[1];
    const child = spawn(process.execPath, [self, 'watch', 'worker', ...passthrough], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    child.unref();
    ensureDir();
    try {
      fs.unlinkSync(STOP_FILE);
    } catch {
      /* ignore */
    }
    writeState({ pid: child.pid, status: 'starting', startedAt: Date.now() });
    if (has('json')) log(JSON.stringify({ ok: true, pid: child.pid, stateFile: STATE_FILE }));
    else log(`守护已启动（pid ${child.pid}）。以后用 \`cxa watch status\` 看进度，\`cxa watch stop\` 停。`);
    return 0;
  }

  log('用法: cxa watch start|status|stop [--cid --clz --cpi --rate --ratio --limit --kid --from --headed --sound --json]');
  return 1;
}

export { STATE_FILE };

