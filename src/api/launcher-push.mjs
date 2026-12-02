/**
 * 让「对方的 AI」自己把回传通道配好，不用人点界面。
 *
 * 两条路，优先走活的客户端：
 *   ① 客户端在跑 → POST 到它的本机接口 /push（立即生效，立刻写盘，不覆盖别的配置）
 *   ② 客户端没跑 → 直接改 launcher.json 的 pushUrl（下次启动生效）
 *
 * 地址永远不进报告/事件/日志正文，只在本机配置里；这里也不把完整 URL 回显给调用方，
 * 只回 host（排障够用，又不至于把带 token 的路径摊到对话里）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { CANDIDATE_PORTS, readHttpStatusAny } from './launcher-info.mjs';
import { launcherDataDir } from '../launcher-paths.mjs';

// 路径不再在这里拼：唯一真源是 src/launcher-paths.mjs。
// 旧实现写死 `%LOCALAPPDATA%\cxstudy`，与官方「学习通」桌面客户端**同目录**
// （那目录里有它的 853MB 数据），卸载学习通可能连带删掉我们的推送配置。
export { launcherDataDir };

export function configPath() {
  return path.join(launcherDataDir(), 'launcher.json');
}

export function hostOf(u) {
  try {
    return new URL(u).host || '';
  } catch {
    return '';
  }
}

export function validPushUrl(u) {
  const s = String(u || '').trim();
  if (!s) return { ok: true, url: '' };
  if (!/^https?:\/\//i.test(s)) return { ok: false, error: '地址必须以 http:// 或 https:// 开头' };
  try {
    const parsed = new URL(s);
    if (!parsed.host) return { ok: false, error: '地址缺少主机名' };
  } catch {
    return { ok: false, error: '地址不是合法 URL' };
  }
  return { ok: true, url: s };
}

async function livePort() {
  const hit = await readHttpStatusAny({ ports: CANDIDATE_PORTS, timeoutMs: 1200 });
  return hit ? hit.port : null;
}

async function postJson(port, route, payload, timeoutMs = 4000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`http://127.0.0.1:${port}${route}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload || {}),
      signal: ctrl.signal,
    });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = { ok: res.ok, raw: text };
    }
    return { ...json, httpStatus: res.status };
  } catch (e) {
    return { ok: false, error: String(e && e.message ? e.message : e) };
  } finally {
    clearTimeout(timer);
  }
}

/** 改盘上的配置（客户端没跑时的退路）。保留其它键，坏文件当空对象。 */
export function writePushUrlToConfig(u) {
  const p = configPath();
  let cfg = {};
  try {
    if (fs.existsSync(p)) cfg = JSON.parse(fs.readFileSync(p, 'utf8')) || {};
  } catch {
    cfg = {};
  }
  if (u) cfg.pushUrl = u;
  else delete cfg.pushUrl;
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(cfg, null, 2), 'utf8');
  return { ok: true, path: p, pushEnabled: Boolean(u) };
}

/** 现状：客户端在线就取 /status，离线就读配置。 */
export async function pushStatus() {
  const port = await livePort();
  const p = configPath();
  let cfg = {};
  try {
    if (fs.existsSync(p)) cfg = JSON.parse(fs.readFileSync(p, 'utf8')) || {};
  } catch {
    cfg = {};
  }
  const cfgUrl = String(cfg.pushUrl || '');
  if (port) {
    const status = await postJson(port, '/push', { action: 'status' });
    if (status && status.ok) {
      return { ok: true, source: 'client', port, ...status };
    }
  }
  return {
    ok: true,
    source: 'config',
    port: null,
    pushEnabled: Boolean(cfgUrl),
    pushHost: hostOf(cfgUrl),
    eventsPath: path.join(launcherDataDir(), 'launcher-events.jsonl'),
    configPath: p,
    note: '客户端没在运行：这里读的是配置文件，改动会在下次启动生效',
  };
}

/** 设置地址（空字符串 = 关闭推送）。 */
export async function setPushUrl(u) {
  const v = validPushUrl(u);
  if (!v.ok) return { ok: false, error: v.error };
  const port = await livePort();
  if (port) {
    const r = await postJson(port, '/push', { url: v.url });
    if (r && r.ok) return { ...r, source: 'client', port };
    // 接口在但没接住：退回改盘，并如实说明
    const w = writePushUrlToConfig(v.url);
    return { ...w, source: 'config', port, warning: '客户端接口没接住，已改配置文件（可能被运行中的客户端覆盖）' };
  }
  const w = writePushUrlToConfig(v.url);
  return { ...w, source: 'config', port: null, note: '客户端没在运行：下次启动生效' };
}

export async function clearPushUrl() {
  return setPushUrl('');
}

/** 让客户端立刻发一条测试事件（没客户端就跑不了，如实返回）。 */
export async function testPush() {
  const port = await livePort();
  if (!port) return { ok: false, error: '客户端没在运行：先打开「超星小助手」再发测试事件' };
  const r = await postJson(port, '/push/test', {});
  return { ...r, source: 'client', port };
}
