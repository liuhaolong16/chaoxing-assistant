/**
 * 把「exe 客户端」的情况读给 AI 看。
 *
 * 为什么需要它：客户端本来就在写 `launcher-status.json` / `launcher-report.json`，
 * 还在 127.0.0.1:8799 开了只读接口——但那些是给「人」和「碰巧知道路径的 AI」用的。
 * AI 客户端要的是**一条确定入口**：一次调用就能回答「客户端什么版本、在跑什么、播放到哪」。
 *
 * 三态分明（不许把「读不到」说成「没在跑」）：
 *   ① http 通 → source=http（最新）
 *   ② http 不通但文件在 → source=file（可能旧，带 ageMs 让人判断）
 *   ③ 都没有 → ok:false + reason（客户端没开，或装的是老版本没有这个接口）
 */
import fs from 'node:fs';
import path from 'node:path';

export const DEFAULT_PORT = 8799;

/**
 * 端口不是写死的：启动器在 8799 被占时会顺延（实测同时跑两个实例时，后起的落在 8800）。
 * 顺序固定，方便出问题时一眼看出试过哪些。
 */
/**
 * 与启动器的监听范围**必须一致**：Launcher.cs 里是
 * `for (int port = 8799; port <= 8805; port++)`。
 * 少探几个，8799–8802 全被占时就会把「端口被占」误报成「客户端没开」。
 */
export const PORT_RANGE = { from: 8799, to: 8805 };
export const CANDIDATE_PORTS = Array.from(
  { length: PORT_RANGE.to - PORT_RANGE.from + 1 },
  (_, i) => PORT_RANGE.from + i,
);

/** 纯函数：把客户端的两份状态合并成「给 AI 的一份」。缺的字段保持 null，不编。 */
export function mergeLauncherState({ http = null, file = null, now = Date.now() } = {}) {
  const base = http || file || {};
  const out = {
    ok: Boolean(http || file),
    source: http ? 'http' : file ? 'file' : null,
    app: base.app || null,
    name: base.name || null,
    version: base.version || null,
    pid: base.pid ?? null,
    updatedAt: base.updatedAt || null,
    machine: base.machine || null,
    port: base.httpPort ?? null,
    // 客户端在哪、跑的是哪份脚本：排障时 AI 不用反问用户
    node: base.node || null,
    cli: base.cli || null,
    dataDir: base.dataDir || null,
    eventsPath: base.eventsPath || null,
    pushEnabled: base.pushEnabled ?? null,
    // 对方的 AI 靠这三个字段就能自己把回传配好，不必反问人
    pushHost: base.pushHost || null,
    pushApi: base.pushApi || null,
    pushCli: base.pushCli || null,
    loginMode: base.loginMode || null,
    lastAction: base.lastAction || null,
    config: base.config || null,
    watch: base.watch || null,
    ageMs: null,
    stale: null,
    probedPort: null,
  };
  // 时间戳只用于「多久以前」，判不出来就 null（不假装新鲜）
  const t = out.updatedAt ? Date.parse(String(out.updatedAt).replace(' ', 'T')) : NaN;
  if (Number.isFinite(t)) {
    out.ageMs = Math.max(0, now - t);
    out.stale = out.ageMs > 120000; // 超过 2 分钟没刷新：客户端可能已退出
  }
  if (!out.ok) {
    out.reason = '读不到客户端状态：既连不上 127.0.0.1:8799，也没有 launcher-status.json（客户端没开，或版本太老没有这个接口）';
  }
  return out;
}

/** 读本机 http 接口；超时/连不上返回 null（不抛）。 */
export async function readHttpStatus({ port = DEFAULT_PORT, timeoutMs = 1500 } = {}) {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    const res = await fetch(`http://127.0.0.1:${port}/status`, { signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

/**
 * 依次试 CANDIDATE_PORTS，返回第一个有响应的 { info, port }；都没响应返回 null。
 * **不按"第一个端口不通就当客户端没开"处理** —— 那会把「端口被别的实例占了」误报成「没在跑」。
 */
export async function readHttpStatusAny({ ports = CANDIDATE_PORTS, timeoutMs = 1200 } = {}) {
  for (const port of ports) {
    const info = await readHttpStatus({ port, timeoutMs });
    if (info) return { info, port };
  }
  return null;
}

/** 读本机写盘的那份；坏了就当没有（返回 null，不抛）。 */
export function readFileStatus(dir) {
  try {
    const p = path.join(dir, 'launcher-status.json');
    if (!fs.existsSync(p)) return null;
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch {
    return null;
  }
}

/** 读客户端日志尾部（/log 是纯文本；读不到返回 ''）。 */
export async function readHttpLog({ port = DEFAULT_PORT, timeoutMs = 1500 } = {}) {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    const res = await fetch(`http://127.0.0.1:${port}/log`, { signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) return '';
    return await res.text();
  } catch {
    return '';
  }
}

export async function launcherInfo({ dir, port = null, now = Date.now() } = {}) {
  // port 显式给了就只试它（调用方知道自己在试什么）；没给就按候选表逐个探
  const hit = port ? { info: await readHttpStatus({ port }), port } : await readHttpStatusAny();
  const http = hit ? hit.info : null;
  const file = dir ? readFileStatus(dir) : null;
  const merged = mergeLauncherState({ http, file, now });
  if (http && hit) merged.probedPort = hit.port;
  return merged;
}

/**
 * 客户端版本 vs 引擎版本（纯函数）。
 *
 * 为什么需要：桌面客户端和 CLI 是**两个独立产物**，各自有版本号。
 * 用户升级了 CLI（`git pull`）但没重装客户端时，会出现「新命令能用、客户端面板还是旧行为」——
 * 表现成「你说有这个功能，我这没有」。而 `cxa agent` 当时只报客户端版本，不做比较。
 *
 * 必须**按数字段比**，不能按字符串比：字符串比会得出 `0.9.0 > 0.10.0`（错）。
 *
 * @returns {{state:'same'|'launcher-older'|'launcher-newer'|'unknown', launcher:string|null, engine:string|null, hint:string}}
 */
export function versionDrift(launcherVersion, engineVersion) {
  const norm = (v) => (typeof v === 'string' ? v.trim().replace(/^v/i, '') : '');
  const a = norm(launcherVersion);
  const b = norm(engineVersion);
  if (!a || !b) {
    return { state: 'unknown', launcher: a || null, engine: b || null, hint: '版本号取不到，无法比较' };
  }
  const pa = a.split('.').map((n) => Number.parseInt(n, 10));
  const pb = b.split('.').map((n) => Number.parseInt(n, 10));
  if (pa.some(Number.isNaN) || pb.some(Number.isNaN)) {
    return { state: 'unknown', launcher: a, engine: b, hint: '版本号不是 x.y.z 形式，无法比较' };
  }
  const len = Math.max(pa.length, pb.length);
  let cmp = 0;
  for (let i = 0; i < len; i += 1) {
    const x = pa[i] ?? 0;
    const y = pb[i] ?? 0;
    if (x !== y) {
      cmp = x > y ? 1 : -1;
      break;
    }
  }
  if (cmp === 0) return { state: 'same', launcher: a, engine: b, hint: '' };
  if (cmp < 0) {
    return {
      state: 'launcher-older',
      launcher: a,
      engine: b,
      hint: `桌面客户端 ${a} 比引擎 ${b} 旧：新命令能用，但客户端面板可能还是旧行为。重装 setup.exe 即可。`,
    };
  }
  return {
    state: 'launcher-newer',
    launcher: a,
    engine: b,
    hint:
      `桌面客户端 ${a} 比引擎 ${b} 新：你在跑较旧的源码分支（不是故障）。` +
      `要么切到与你客户端对应的那条分支/版本，要么把客户端重装成 ${b} 的 setup.exe。`,
  };
}
