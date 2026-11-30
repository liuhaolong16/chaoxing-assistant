/**
 * 「这个目录装进去会得到哪个扩展 ID」。
 *
 * 为什么值得单独做：
 *   - 未解压（location=4）扩展的 ID 是**路径派生的**（Chromium: GenerateIdForPath），
 *     换个目录装 = 换 ID = `Local Extension Settings\<旧ID>` 里的 chrome.storage.local 全部丢失。
 *   - 所以「装之前先知道 ID」能避免白装一次、白丢一次数据。
 *
 * 两条获取方式，都只给**事实**、不给猜数：
 *   1. 回读（默认）：扫所有 profile，找 path 完全等于目标目录的那条，返回它的 ID。
 *   2. 问 Chrome（`--oracle`）：起一个**临时 profile** 的 Chrome，用 CDP
 *      `Extensions.loadUnpacked` 让它自己算，拿回 ID 后立刻关掉。
 *      不碰用户自己的 profile、不改任何已有扩展。
 *
 * 2026-11-30 实测记录：我们试过直接按「sha256(路径) → 前 16 字节 → a..p」自己算，
 * 对纯 ASCII 路径也对不上（Chromium 内部还做了路径规范化），所以**不提供离线预测**，
 * 宁可多起一次临时 Chrome，也不给一个会算错的数字。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn, execFile } from 'node:child_process';

/** 在已扫到的结果里，按路径精确找 ID（大小写不敏感，Windows 语义） */
export function findIdByPath(scan, dir) {
  const norm = (p) => path.resolve(String(p || '')).toLowerCase();
  const want = norm(dir);
  const hits = [];
  for (const f of scan?.found ?? []) {
    if (norm(f.extPath) === want) hits.push(f);
  }
  return hits;
}

function chromeCandidates() {
  const pf = process.env.ProgramFiles || 'C:\\Program Files';
  const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  return [
    path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(process.env.LOCALAPPDATA || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
  ].filter((p) => p && fs.existsSync(p));
}

function httpJson(port) {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port, path: '/json/version', timeout: 3000 }, (res) => {
      let b = '';
      res.on('data', (c) => (b += c));
      res.on('end', () => {
        try { resolve(JSON.parse(b)); } catch (e) { reject(e); }
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
  });
}

async function waitForCdp(port, ms) {
  const until = Date.now() + ms;
  let lastErr = null;
  while (Date.now() < until) {
    try { return await httpJson(port); } catch (e) { lastErr = e; await new Promise((r) => setTimeout(r, 400)); }
  }
  throw lastErr || new Error('CDP 没起来');
}

/**
 * 让 Chrome 自己算一次 ID。会在用户屏幕上短暂出现一个空白窗口（临时 profile）。
 * @returns {Promise<{ok:boolean, id?:string, chrome?:string, ms?:number, reason?:string}>}
 */
export async function oracleIdForPath(dir, opts = {}) {
  const target = path.resolve(dir);
  if (!fs.existsSync(target)) return { ok: false, reason: '目录不存在：' + target };
  const exe = opts.chromeExe || chromeCandidates()[0];
  if (!exe) return { ok: false, reason: '没找到 Chrome（只支持用 Chrome 当预言机）' };
  if (process.platform !== 'win32' && !process.env.DISPLAY) {
    return { ok: false, reason: '没有图形环境，起不了 Chrome' };
  }

  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cxid-'));
  const port = opts.port || 9300 + Math.floor(Math.random() * 80);
  const started = Date.now();
  const child = spawn(
    exe,
    [
      '--user-data-dir=' + profile,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-gpu',
      '--remote-debugging-port=' + port,
      '--enable-unsafe-extension-debugging',
      'about:blank',
    ],
    { stdio: 'ignore', windowsHide: false },
  );

  const cleanup = () => {
    try {
      if (process.platform === 'win32') execFile('taskkill', ['/PID', String(child.pid), '/T', '/F'], () => {});
      else child.kill('SIGKILL');
    } catch { /* ignore */ }
    setTimeout(() => { try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* ignore */ } }, 1500);
  };

  try {
    const info = await waitForCdp(port, opts.waitMs || 20000);
    const id = await new Promise((resolve, reject) => {
      const ws = new WebSocket(info.webSocketDebuggerUrl);
      const timer = setTimeout(() => { try { ws.close(); } catch { /* ignore */ } reject(new Error('loadUnpacked 超时')); }, opts.callMs || 15000);
      ws.addEventListener('open', () => {
        ws.send(JSON.stringify({ id: 1, method: 'Extensions.loadUnpacked', params: { path: target } }));
      });
      ws.addEventListener('message', (ev) => {
        let m = null;
        try { m = JSON.parse(ev.data); } catch { return; }
        if (m.id !== 1) return;
        clearTimeout(timer);
        try { ws.close(); } catch { /* ignore */ }
        if (m.error) reject(new Error(m.error.message || 'loadUnpacked 失败'));
        else resolve(String(m.result?.id || ''));
      });
      ws.addEventListener('error', (e) => { clearTimeout(timer); reject(new Error('websocket 错误')); });
    });
    if (!/^[a-p]{32}$/.test(id)) return { ok: false, reason: '拿回来的不是合法 ID：' + id };
    return { ok: true, id, chrome: path.basename(exe), ms: Date.now() - started };
  } catch (e) {
    return { ok: false, reason: String(e.message || e) };
  } finally {
    cleanup();
  }
}
