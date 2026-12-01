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
    loginMode: base.loginMode || null,
    lastAction: base.lastAction || null,
    config: base.config || null,
    watch: base.watch || null,
    ageMs: null,
    stale: null,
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

export async function launcherInfo({ dir, port = DEFAULT_PORT, now = Date.now() } = {}) {
  const http = await readHttpStatus({ port });
  const file = dir ? readFileStatus(dir) : null;
  return mergeLauncherState({ http, file, now });
}
