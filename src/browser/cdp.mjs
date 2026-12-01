/**
 * 最小 CDP 客户端（零第三方依赖）。
 *
 * 依赖 Node 22+ 的全局 WebSocket。Node 18/20 需要额外 polyfill，故 engines 收紧到 >=22。
 *
 * 用法：
 *   const sess = await ChromeSession.launch({ headless: true, cookies });
 *   await sess.goto(url);
 *   const title = await sess.evaluate('document.title');
 *   await sess.close();
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findChrome, assertLocalBrowser } from './chrome.mjs';
import { AUDIO_MUTE_SOURCE } from './audio-mute.mjs';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * 构造浏览器启动参数（**纯函数，可单测**）。
 *
 * 抽出来的理由：这些参数决定「窗口在不在前台」，而那是实测里 8 分钟折腾的根因。
 * 如果参数逻辑埋在 launch() 里，就只能靠真开一次浏览器才能验——太贵。
 * 抽成纯函数后，测「foreground 会不会带 --new-window / 会不会和 offScreen 打架」不发一个进程。
 *
 * @param {{headless?:boolean, offScreen?:boolean, foreground?:boolean, port:number, profileDir:string}} o
 * @returns {string[]}
 */
export function buildBrowserArgs(o) {
  const baseArgs = [
    `--remote-debugging-port=${o.port}`,
    `--user-data-dir=${o.profileDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--autoplay-policy=no-user-gesture-required',
    '--mute-audio',
    '--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
    '--disable-features=Translate,MediaRouter',
  ];

  if (o.headless) {
    return ['--headless=new', '--disable-gpu', '--disable-dev-shm-usage', '--window-size=1280,860', ...baseArgs];
  }

  // 前台模式优先于 offScreen：两个一起传时按"要让用户看见"处理（一个要藏一个要显，逻辑上互斥）
  if (o.foreground) {
    return ['--new-window', '--start-maximized', '--window-position=0,0', ...baseArgs];
  }

  return [
    '--window-size=960,700',
    ...(o.offScreen ? ['--window-position=-2500,-2500'] : []),
    ...baseArgs,
  ];
}

/**
 * 用 CDP 把窗口设成最大化（尽力而为）。
 *
 * 为什么需要：`--start-maximized` 在同时带 `--new-window` 时**经常不生效**——
 * 实测屏幕 1707×1019，窗口只开到 1050×1000。命令行开关不可靠，CDP 这条能真正生效。
 *
 * 失败一律吞掉：这是一个"锦上添花"，窗口此时已经在 (0,0) 且 visible，
 * 不该因为拿不到 windowId 就让启动流程报错。
 */
async function maximizeWindow(session) {
  try {
    const t = await session.send('Target.getTargets');
    const page = (t?.result?.targetInfos || []).find((x) => x.type === 'page');
    if (!page) return;
    const w = await session.send('Browser.getWindowForTarget', { targetId: page.targetId });
    const windowId = w?.result?.windowId;
    if (windowId == null) return;
    await session.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'maximized' } });
  } catch {
    /* 设不了就算了 */
  }
}

/**
 * 把某个 pid 的主窗口拉到前台（仅 Windows）。
 *
 * 为什么用 PowerShell 而不是 native 模块：项目是**零第三方依赖**的，
 * 为一个"锦上添花"的抢焦点引入 node-gyp 编译链不值得。
 *
 * 纪律：**失败一律静默**。抢不到焦点不该让登录失败——用户仍然可以自己点任务栏。
 * 用 detached + unref，不阻塞也不进入事件循环退出等待。
 */
function focusWindowOf(pid) {
  if (process.platform !== 'win32' || !pid) return;
  try {
    const child = spawn(
      'powershell',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        // 等窗口真正画出来再抢；失败吞掉
        `Start-Sleep -Milliseconds 1200; try { (New-Object -ComObject WScript.Shell).AppActivate(${pid}) | Out-Null } catch {}`,
      ],
      { stdio: 'ignore', windowsHide: true },
    );
    child.on('error', () => {});
    child.unref();
  } catch {
    /* 抢焦点是尽力而为，不能影响登录 */
  }
}

function assertWebSocket() {
  if (typeof globalThis.WebSocket !== 'function') {
    throw new Error(
      `当前 Node ${process.version} 没有全局 WebSocket。\n` +
        '本工具需要 Node 22 或更高版本（可用 nvm / fnm / 官方安装包升级）。'
    );
  }
}

async function waitForDevtools(port, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/version`, {
        signal: AbortSignal.timeout(1500),
      });
      if (res.ok) return await res.json();
    } catch {
      /* 还没起来 */
    }
    await sleep(200);
  }
  return null;
}

export class ChromeSession {
  /**
   * @param {object} opts
   * @param {string} [opts.chromePath]
   * @param {boolean} [opts.headless=true]
   * @param {boolean} [opts.offScreen=false] 有头但窗口移到屏幕外（部分站点对 headless 更敏感时使用）
   * @param {boolean} [opts.foreground=false]
   *   **登录场景用**：新开窗口 + 最大化 + 拉到屏幕左上角，并在启动后尝试抢前台。
   *   为什么需要：宿主 AI 的窗口常常盖在上面，用户/模型都找不到那个浏览器，
   *   实测会让一次登录耗掉 8 分钟（一路在"切窗口 / 恢复窗口 / 移开别的窗口"）。
   *   与 offScreen 互斥（一个要藏、一个要显），同时传时 foreground 优先。
   * @param {Record<string,string>} [opts.cookies]
   * @param {string} [opts.cookieDomain='.chaoxing.com']
   * @param {number} [opts.port=0] 0 = 自动挑一个
   */
  static async launch(opts = {}) {
    assertWebSocket();
    // 云/沙箱里一律不起浏览器：会被回收，而且那不是用户自己的浏览器
    assertLocalBrowser();
    const chromePath = opts.chromePath || findChrome();
    const headless = opts.headless !== false;
    const offScreen = Boolean(opts.offScreen);
    const foreground = Boolean(opts.foreground);
    const port = opts.port || 9300 + Math.floor(Math.random() * 500);
    const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cx-toolkit-'));

    const args = buildBrowserArgs({ headless, offScreen, foreground, port, profileDir });

    const child = spawn(chromePath, args, { stdio: 'ignore' });

    const version = await waitForDevtools(port);
    if (!version) {
      child.kill();
      throw new Error('Chrome 的 DevTools 端口未就绪，可能是启动失败或被安全软件拦截。');
    }

    // 抢一次前台：失败一律忽略（拿不到焦点不该让登录失败），也不阻塞主流程。
    if (foreground) focusWindowOf(child.pid);

    const session = new ChromeSession({ child, port, profileDir, version });
    await session._connect();

    // 命令行里的 --start-maximized 与 --new-window 一起时经常不生效
    // （实测：屏幕 1707 宽，窗口只到 1050）。用 CDP 再明确设一次。
    // 失败忽略 —— 窗口此时已经在屏幕内且可见，够用户看见了。
    if (foreground) await maximizeWindow(session);

    // 默认注入页面级静音（含 Web Audio 接管）：本工具的浏览器没有需要出声的场景。
    // 传 silent:false 可关闭，用于排查"到底是哪一层没静音"。
    if (opts.silent !== false) {
      await session.addInitScript(AUDIO_MUTE_SOURCE);
    }

    if (opts.cookies && Object.keys(opts.cookies).length) {
      await session.setCookies(opts.cookies, opts.cookieDomain || '.chaoxing.com');
    }
    return session;
  }

  constructor({ child, port, profileDir, version }) {
    this.child = child;
    this.port = port;
    this.profileDir = profileDir;
    this.version = version;
    this._ws = null;
    this._msgId = 0;
    this._pending = new Map();
    this._eventHandlers = new Map();
    this._sid = null;
    this.closed = false;
    // 页面发出的 XHR/fetch 记录（只看收发的地址与状态，不读 cookie）。
    // 用途：提交作业时「点了但没生效」的排障——看它到底打没打接口、打到哪、回什么。
    this._net = [];
  }

  async _connect() {
    const ws = new WebSocket(this.version.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.onopen = resolve;
      ws.onerror = (e) => reject(new Error('DevTools WebSocket 连接失败: ' + (e?.message || 'unknown')));
    });
    this._ws = ws;
    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this._pending.has(msg.id)) {
        this._pending.get(msg.id)(msg);
        this._pending.delete(msg.id);
        return;
      }
      if (msg.method) {
        const handlers = this._eventHandlers.get(msg.method) || [];
        for (const handler of handlers) {
          try {
            handler(msg.params);
          } catch {
            /* 事件处理异常不应中断会话 */
          }
        }
      }
    };

    const created = await this._send('Target.createTarget', { url: 'about:blank' });
    const attached = await this._send('Target.attachToTarget', {
      targetId: created.result.targetId,
      flatten: true,
    });
    this._sid = attached.result.sessionId;
    await this.send('Page.enable');

    // 提交作业/测验时会弹原生 confirm()（"确定提交吗？"）。无人在场时这个框会把
    // JS 线程卡住，之后每一次 Runtime.evaluate 都会 60s 超时，整个提交流程半路死掉
    // （2026-11-30 实测：保存成功、提交点了，最后一步 #popok 卡在 dialog 上）。
    // 这里统一自动接受——本工具的浏览器没有需要人确认的交互。
    this.on('Page.javascriptDialogOpening', () => {
      this.send('Page.handleJavaScriptDialog', { accept: true }).catch(() => {});
    });
    await this.send('Network.enable');
    // 记 XHR/fetch/Document：提交类动作「点了没生效」时，先看它到底有没有打接口。
    // Document 也要记——表单提交是一次导航，只记 XHR 会漏掉整条提交请求。
    this.on('Network.requestWillBeSent', (p) => {
      if (!p || !p.request) return;
      if (p.type && p.type !== 'XHR' && p.type !== 'Fetch' && p.type !== 'Document') return;
      this._net.push({
        at: Date.now(),
        id: p.requestId,
        method: p.request.method,
        url: String(p.request.url || '').slice(0, 300),
        post: String(p.request.postData || '').slice(0, 400),
      });
      if (this._net.length > 200) this._net.shift();
    });
    this.on('Network.responseReceived', (p) => {
      if (!p || !p.response) return;
      const row = [...this._net].reverse().find((r) => r.url === p.response.url);
      if (row) row.status = p.response.status;
    });
    await this.send('Runtime.enable');
  }

  /** 最近的 XHR/fetch 记录（排障用） */
  networkLog(limit = 30) {
    return this._net.slice(-limit);
  }

  /** 取某条请求的响应体（排障用：提交被拒时看平台回了什么） */
  async responseBody(requestId) {
    const r = await this._send('Network.getResponseBody', { requestId }, this._sid);
    return String((r && r.body) || '').slice(0, 1200);
  }

  _send(method, params = {}, sessionId) {
    return new Promise((resolve, reject) => {
      const id = ++this._msgId;
      const timer = setTimeout(() => {
        this._pending.delete(id);
        reject(new Error(`CDP 调用超时: ${method}`));
      }, 60000);
      this._pending.set(id, (msg) => {
        clearTimeout(timer);
        if (msg.error) reject(new Error(`${method} 失败: ${msg.error.message}`));
        else resolve(msg);
      });
      this._ws.send(
        JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })
      );
    });
  }

  /** 在页面会话上调用 CDP 方法 */
  send(method, params = {}) {
    return this._send(method, params, this._sid);
  }

  /** 注册 CDP 事件回调 */
  on(method, handler) {
    if (!this._eventHandlers.has(method)) this._eventHandlers.set(method, []);
    this._eventHandlers.get(method).push(handler);
    return () => {
      const list = this._eventHandlers.get(method) || [];
      const idx = list.indexOf(handler);
      if (idx >= 0) list.splice(idx, 1);
    };
  }

  /**
   * 注入初始化脚本：在每次导航的页面脚本执行之前运行。
   * 必须在 goto 之前调用。
   */
  async addInitScript(source) {
    const res = await this.send('Page.addScriptToEvaluateOnNewDocument', { source });
    return res.result?.identifier || null;
  }

  /** 批量注入 cookie 到指定域 */
  async setCookies(cookies, domain = '.chaoxing.com') {
    let ok = 0;
    let failed = 0;
    for (const [name, value] of Object.entries(cookies || {})) {
      try {
        const res = await this.send('Network.setCookie', {
          name,
          value: String(value),
          domain,
          path: '/',
        });
        if (res.result?.success) ok += 1;
        else failed += 1;
      } catch {
        failed += 1;
      }
    }
    return { ok, failed };
  }

  /**
   * 在视口坐标 (x, y) 上发一次**真实鼠标左键点击**（按下 → 抬起）。
   *
   * 为什么需要：超星个人空间左侧导航是纯 JS 驱动的 <li>，既无 href 也无 onclick，
   * 用 DOM `el.click()` 点它**不会换主区域 iframe**（实测 10 个 tab 点完仍是课表）。
   * 只有 CDP 的 Input.dispatchMouseEvent 才会被当成真实输入。
   */
  async clickAt(x, y, { clickCount = 1 } = {}) {
    const base = { x: Math.round(x), y: Math.round(y), button: "left", clickCount };
    await this.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: base.x, y: base.y });
    await this.send("Input.dispatchMouseEvent", { type: "mousePressed", ...base });
    await sleep(40);
    await this.send("Input.dispatchMouseEvent", { type: "mouseReleased", ...base });
    return base;
  }

  /** 按选择器找到元素中心，再用 clickAt 点它。找不到返回 null（不猜坐标）。 */
  async clickSelector(selector, { waitMs = 300 } = {}) {
    const raw = await this.evaluateJson(
      `JSON.stringify((function(){
        var el = document.querySelector(${JSON.stringify(selector)});
        if (!el) return { ok: false };
        var r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) return { ok: false, reason: "zero-size" };
        return { ok: true, x: r.left + r.width / 2, y: r.top + r.height / 2 };
      })())`,
    );
    const d = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!d || !d.ok) return null;
    await this.clickAt(d.x, d.y);
    if (waitMs) await sleep(waitMs);
    return { x: d.x, y: d.y };
  }

  /** 导航并等待（等固定时长比等 load 事件更可靠，SPA 页面 load 早于内容） */
  async goto(url, waitMs = 7000) {
    await this.send('Page.navigate', { url });
    await sleep(waitMs);
  }

  /** 在页面上下文求值，返回可序列化结果 */
  async evaluate(expression, { awaitPromise = true, userGesture = true } = {}) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise,
      userGesture,
    });
    if (res.result?.exceptionDetails) {
      const detail = res.result.exceptionDetails;
      // exception.description 通常带真实错误与堆栈；detail.text 往往只有 "Uncaught"
      const description =
        detail.exception?.description ||
        detail.exception?.value ||
        detail.text ||
        'unknown';
      const line = detail.lineNumber !== undefined ? ` (line ${detail.lineNumber})` : '';
      throw new Error('页面求值异常' + line + ': ' + description);
    }
    return res.result?.result?.value;
  }

  /** 求值并 JSON.parse（约定页面侧返回 JSON.stringify 的结果） */
  async evaluateJson(expression, options) {
    const raw = await this.evaluate(expression, options);
    if (raw === undefined || raw === null) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  /** 取 frame 树（用于诊断 iframe 结构） */
  async frameTree() {
    const res = await this.send('Page.getFrameTree');
    return res.result?.frameTree || null;
  }

  /**
   * 截图，返回 PNG 的 base64（不含 data: 前缀）。
   *
   * `clip` 用**页面坐标**（不是视口坐标），`{x, y, width, height, scale}`。
   * 实测 `Page.captureScreenshot` 偶发超时，重试 4 次；
   * **不要**用 `fromSurface:false`（更糟，见 AGENTS.md 已知坑）。
   */
  async screenshot({ clip = null, retries = 4 } = {}) {
    let lastErr = null;
    for (let i = 0; i < retries; i++) {
      try {
        const params = { format: 'png', captureBeyondViewport: true };
        if (clip) {
          // 同时接受 width/height 与 w/h —— `quizClipRect` 返回的是后者，
          // 只认前者会让宽高落到 Math.max(1, undefined) = 1，截出 1x1 的空白图。
          const cw = clip.width != null ? clip.width : clip.w;
          const ch = clip.height != null ? clip.height : clip.h;
          if (!(Number(cw) > 1) || !(Number(ch) > 1)) {
            throw new Error(`截图区域无效: width=${cw} height=${ch}（需要 >1）`);
          }
          params.clip = {
            x: Number(clip.x) || 0,
            y: Number(clip.y) || 0,
            width: Number(cw),
            height: Number(ch),
            scale: Number(clip.scale) || 1,
          };
        }
        const res = await this.send('Page.captureScreenshot', params);
        const data = res.result?.data;
        if (data) return data;
        lastErr = new Error('captureScreenshot 返回空 data');
      } catch (e) {
        lastErr = e;
        await new Promise((s) => setTimeout(s, 400 * (i + 1)));
      }
    }
    throw new Error('截图失败（重试 ' + retries + ' 次）：' + (lastErr ? lastErr.message : 'unknown'));
  }

  async close() {
    if (this.closed) return;
    this.closed = true;
    try {
      this._ws?.close();
    } catch {
      /* ignore */
    }
    try {
      this.child.kill();
    } catch {
      /* ignore */
    }
    await sleep(300);
    try {
      fs.rmSync(this.profileDir, { recursive: true, force: true });
    } catch {
      /* 临时目录清理失败不影响主流程 */
    }
  }
}
