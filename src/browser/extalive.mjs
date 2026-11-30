/**
 * 扩展「还活着吗」探测：读扩展自己写的心跳，而不是看记录。
 *
 * ## 为什么需要
 *
 * `cxa ext status` 只能证明「Chrome 里有一条记录、路径还在」。它证明不了两件事：
 *   - 扩展真的在跑（content script 真的注入了当前页）
 *   - 当前页是不是**正确的观看路径**（studentstudy + enc），解码起没起来
 *
 * 实测翻车场景：同学那条扩展装得好好的，页面停在封面帧（只有一张大图 + 播放三角），
 * 记录一切正常，`ext status` 报 ready —— 假绿。
 *
 * ## 判据怎么来
 *
 * 扩展顶层 frame 每 5 秒把一份状态写进 `chrome.storage.local` 的 `cxAlive`：
 * `{t, href, path, pathOk, reason, ready, vw, playing, rate}`。
 * Chrome 把扩展存储落在 profile 的
 * `Local Extension Settings/<扩展ID>/` （LevelDB）。
 *
 * 我们不解析 LevelDB 结构（不值得），只在最新几个文件里按两种编码做文本扫描，
 * 抓到 `cxAlive` 那段 JSON 即可。抓到 `t` 就能算「多久没心跳」。
 *
 * ## 边界
 *
 * - **只读**：不写浏览器文件、不碰扩展存储
 * - 抓不到就报「没有心跳」，不拿「记录在」冒充「在跑」
 * - 心跳只证明扩展在跑 + 页面状态；跨机器不成立（存储在本机 profile 里）
 */
import fs from 'node:fs';
import path from 'node:path';

import { scanExtensionStatus } from './extstatus.mjs';

/** 心跳窗口（毫秒）：超过这个时间没写 = 扩展没在跑（或页面关了） */
export const DEFAULT_WITHIN_MS = 10 * 60 * 1000;

/** 只扫最新这几个 LevelDB 文件：心跳一直在写，旧文件里的是过期值 */
const MAX_FILES = 6;

/** 某个 profile 下，这个扩展 ID 的存储目录（Local 优先，Sync 兜底） */
export function storageDirFor(profileDir, id) {
  const local = path.join(profileDir, 'Local Extension Settings', id);
  if (fs.existsSync(local)) return local;
  return path.join(profileDir, 'Sync Extension Settings', id);
}

/** 目录里最新的几个 .log/.ldb（按 mtime 倒序） */
export function newestStorageFiles(dir, limit = MAX_FILES) {
  let names = [];
  try {
    names = fs.readdirSync(dir).filter((n) => /\.(log|ldb)$/.test(n));
  } catch {
    return [];
  }
  return names
    .map((n) => {
      const p = path.join(dir, n);
      let mtime = 0;
      try {
        mtime = fs.statSync(p).mtimeMs;
      } catch {
        /* 删了就算了 */
      }
      return { p, mtime };
    })
    .sort((a, b) => b.mtime - a.mtime)
    .slice(0, limit);
}

/** 一段文本里抽出 cxAlive 的 JSON 字段（找不到返回 null） */
export function parseAlive(text) {
  if (typeof text !== 'string' || !text) return null;
  const at = text.lastIndexOf('cxAlive');
  if (at < 0) return null;
  const seg = text.slice(at, at + 900);
  const t = seg.match(/"t"\s*:\s*(\d{10,14})/);
  if (!t) return null;
  const str = (k) => {
    const m = seg.match(new RegExp(`"${k}"\\s*:\\s*"([^"]*)"`));
    return m ? m[1] : '';
  };
  const num = (k) => {
    const m = seg.match(new RegExp(`"${k}"\\s*:\\s*(-?\\d+)`));
    return m ? Number(m[1]) : null;
  };
  const bool = (k) => /"pathOk"\s*:\s*true/.test(seg) && k === 'pathOk';
  return {
    t: Number(t[1]),
    href: str('href'),
    path: str('path'),
    pathOk: bool('pathOk'),
    reason: str('reason'),
    ready: num('ready'),
    vw: num('vw'),
    playing: /"playing"\s*:\s*true/.test(seg),
    rate: num('rate'),
  };
}

/**
 * 从若干 LevelDB 文件里读心跳。
 *
 * Chrome 的扩展存储值实测是按 **UTF-16LE** 落盘的（同一份文件里 key 又是 ASCII），
 * 所以我们两种解码都试，取「能解析出 t」的那份。测试里两种都覆盖。
 */
export function readAliveFromFiles(files, readFile = (p) => fs.readFileSync(p)) {
  let best = null;
  for (const f of files) {
    let buf;
    try {
      buf = readFile(f.p ?? f);
    } catch {
      continue;
    }
    for (const enc of ['utf16le', 'utf8']) {
      const rec = parseAlive(buf.toString(enc));
      if (rec && (!best || rec.t > best.t)) best = rec;
    }
  }
  return best;
}

/** 心跳 + 路径结论 */
export function judgeAlive(rec, now = Date.now(), withinMs = DEFAULT_WITHIN_MS) {
  if (!rec) return { state: 'never', ageMs: null, why: '没有心跳：扩展没在跑，或者页面没打开' };
  const age = Math.max(0, now - rec.t);
  if (age > withinMs) {
    return { state: 'stale', ageMs: age, why: `最后一次心跳在 ${Math.round(age / 60000)} 分钟前，超过窗口` };
  }
  if (rec.pathOk) {
    return { state: 'alive', ageMs: age, why: rec.playing ? '在跑，路径正确，正在播' : '在跑，路径正确，但没在播（可能暂停/等操作）' };
  }
  const reason = rec.reason || '观看路径不对';
  return { state: 'alive', ageMs: age, why: '在跑，但' + reason };
}

/**
 * 扫所有 profile：扩展在不在跑、当前页路径对不对。
 *
 * @param {object} opts
 * @param {number} [opts.withinMs] 心跳窗口
 * @param {number} [opts.now] 测试注入
 * @param {object} [opts.scanOpts] 透传给 scanExtensionStatus（测试注入 roots）
 */
export function checkExtensionAlive(opts = {}) {
  const now = opts.now ?? Date.now();
  const withinMs = opts.withinMs ?? DEFAULT_WITHIN_MS;
  const scan = opts.scan ?? scanExtensionStatus(opts.scanOpts || {});
  const rows = [];

  for (const p of scan.profiles) {
    for (const r of p.own) {
      if (!r.ok) continue;
      const dir = storageDirFor(p.dir, r.id);
      const files = newestStorageFiles(dir);
      const rec = readAliveFromFiles(files);
      const v = judgeAlive(rec, now, withinMs);
      rows.push({ browser: p.browser, profile: p.profile, id: r.id, storageDir: dir, ...v, last: rec || null });
    }
  }

  const alive = rows.filter((r) => r.state === 'alive');
  return {
    rows,
    summary: {
      checked: rows.length,
      alive: alive.length,
      ok: alive.length > 0,
      verdict: alive.length > 0 ? 'alive' : rows.length ? 'silent' : 'absent',
    },
  };
}

export function formatAlive(result) {
  const lines = [];
  const s = result.summary;
  if (s.verdict === 'alive') lines.push(`✓ 扩展在跑：${s.alive}/${s.checked} 个 profile 有心跳`);
  else if (s.verdict === 'silent') lines.push('✗ 记录在，但没有心跳：扩展没注入，或者没打开学习通视频页');
  else lines.push('✗ 没有可查的 profile：先跑 cxa ext status 看装没装');

  for (const r of result.rows) {
    const tag = r.state === 'alive' ? (r.last?.pathOk ? '✓' : '!') : '✗';
    const age = r.ageMs == null ? '—' : r.ageMs < 60000 ? `${Math.round(r.ageMs / 1000)} 秒前` : `${Math.round(r.ageMs / 60000)} 分钟前`;
    lines.push(`  ${tag} ${r.browser} / ${r.profile}：${r.why}（心跳 ${age}）`);
    if (r.last?.href) lines.push(`      ${r.last.href.slice(0, 120)}`);
    if (r.last && r.last.pathOk && r.last.vw === 0) {
      lines.push('      解码：videoWidth=0 —— 只有封面，换 Edge / 退出内置浏览器 / 回到章节页');
    }
  }
  return lines.join('\n');
}
