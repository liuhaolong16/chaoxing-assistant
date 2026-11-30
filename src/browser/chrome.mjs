/**
 * 定位本机 Chrome / Edge。
 *
 * 顺序：CX_CHROME_PATH 环境变量 → 各平台常见安装路径 → PATH 查找。
 * 找不到时抛出带安装指引的错误，不静默降级。
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const CANDIDATES = {
  win32: [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ],
  darwin: [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
  ],
  linux: [
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/snap/bin/chromium',
  ],
};

function fromPath() {
  const names =
    process.platform === 'win32'
      ? ['chrome.exe', 'msedge.exe']
      : ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge'];
  for (const name of names) {
    try {
      const which = execFileSync(process.platform === 'win32' ? 'where' : 'which', [name], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      const first = which
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean)[0];
      if (first && fs.existsSync(first)) return first;
    } catch {
      /* 继续尝试下一个 */
    }
  }
  return null;
}

/**
 * 判断"当前这台机器像不像云/沙箱"，用于把报错说人话。
 *
 * 只做提示，不做拦截：Linux 桌面用户（有 DISPLAY）也合法；
 * 拦不拦由调用方决定，这里只给证据。
 */
export function describeBrowserEnv() {
  const linuxNoDisplay = process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY;
  let container = false;
  try {
    container = fs.existsSync('/.dockerenv') || fs.existsSync('/run/.containerenv');
  } catch {
    /* 读不到就当不是 */
  }
  // 宿主会写 DOUBAO_SANDBOX_TYPE：本机是 "Local"，云端/沙箱才是别的值。
  // 实测本机 Windows 上变量存在但值是 Local —— 只看"有没有这个变量"会全员误判。
  const sandboxType = String(process.env.DOUBAO_SANDBOX_TYPE || '').trim();
  const sandboxEnv = Boolean(sandboxType) && !/^local$/i.test(sandboxType);
  return {
    platform: process.platform,
    linuxNoDisplay,
    container,
    sandboxType: sandboxType || null,
    sandboxEnv,
    /** 综合判断（保守：只要有一条硬证据就算） */
    likelyCloud: linuxNoDisplay || container || sandboxEnv,
  };
}

/**
 * 拒在云/沙箱里起浏览器：这类环境会被回收，进度断了还找不到原因，
 * 而且那不是用户自己的浏览器。确需在容器里跑（CI/调试）用 `CXA_ALLOW_CLOUD=1` 显式放行。
 *
 * @param {{env?:object, allowCloud?:boolean}} [opts] 便于单测注入环境
 * @throws 判定为云/沙箱且未放行时抛错
 */
export function assertLocalBrowser(opts = {}) {
  const env = opts.env || describeBrowserEnv();
  const allowCloud = opts.allowCloud !== undefined ? Boolean(opts.allowCloud) : process.env.CXA_ALLOW_CLOUD === '1';
  if (env.likelyCloud && !allowCloud) {
    throw new Error(
      '这活儿要在**你自己的电脑**上跑，不能在云端/沙箱里跑。\n' +
        `  当前环境：platform=${env.platform}${env.linuxNoDisplay ? '、无图形显示' : ''}${env.container ? '、容器内' : ''}${env.sandboxEnv ? '、沙箱类型=' + (env.sandboxType || 'unknown') : ''}。\n` +
        '  做法：在豆包客户端里把任务切到「本机」设备再执行；本项目的浏览器一律用本机 Chrome/Edge，不用虚拟桌面。\n' +
        '  云桌面会被回收，播到一半被关掉时，平台记账缺一段、本地证据也存不下来。\n' +
        '  真要在容器里跑（调试/CI）：设 CXA_ALLOW_CLOUD=1 再执行。'
    );
  }
  return env;
}

/**
 * @returns {string} Chrome 可执行文件绝对路径
 * @throws 找不到时抛错，附带安装提示
 */
export function findChrome() {
  if (process.env.CX_CHROME_PATH) {
    if (!fs.existsSync(process.env.CX_CHROME_PATH)) {
      throw new Error(`CX_CHROME_PATH 指向的文件不存在: ${process.env.CX_CHROME_PATH}`);
    }
    return process.env.CX_CHROME_PATH;
  }

  for (const candidate of CANDIDATES[process.platform] || []) {
    if (candidate && fs.existsSync(candidate)) return candidate;
  }

  const viaPath = fromPath();
  if (viaPath) return viaPath;

  const env = describeBrowserEnv();
  const cloudHint = env.likelyCloud
    ? '当前这台看起来是云端/沙箱（Linux 且无图形显示，或容器环境）。本项目**不用虚拟桌面/沙箱浏览器**：\n' +
      '  请把任务切回你自己的电脑再跑（豆包客户端里选「本机」设备，别让它落到云桌面）。\n' +
      '  云端上继续开浏览器没有意义：沙箱一回收，进度就断，而且那不是你的 Chrome。\n'
    : '';
  throw new Error(
    '未找到 Chrome / Edge。\n' +
      cloudHint +
      '  如果这就是你自己的电脑：装 Chrome，或设置环境变量 CX_CHROME_PATH 指向其可执行文件。\n' +
      '  Windows: set CX_CHROME_PATH=C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe\n' +
      '  macOS/Linux: export CX_CHROME_PATH=/path/to/chrome'
  );
}

/** 读取浏览器版本（尽力而为，读不到返回 null） */
export function readChromeVersion(exePath) {
  if (process.platform === 'darwin') return 'unknown (macOS bundle)';
  try {
    const out = execFileSync(exePath, ['--version'], { encoding: 'utf8', timeout: 8000 }).trim();
    if (out) return out;
  } catch {
    /* Windows 上 chrome.exe 走 GUI 子系统，--version 常无输出，属正常 */
  }
  return null;
}
