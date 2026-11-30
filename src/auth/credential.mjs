/**
 * 本地账号密码凭据（可选）。
 *
 * ## 为什么单独一个文件
 *
 * cookie 是「登进去之后的门票」，账号密码是「门票的源头」。前者泄露顶多被顶号，
 * 后者泄露是把整个账号交出去——所以它不进 cookies.json，单独一个文件、
 * 单独一套加解密、默认权限 600。
 *
 * ## 加密：Windows DPAPI
 *
 * 用 `ConvertFrom-SecureString` / `ConvertTo-SecureString`（默认 CurrentUser 作用域），
 * 密文只有**这台机器的这个 Windows 用户**能解；把文件拷到别的电脑、换用户都解不开。
 * 这比「自己写个 AES + 固定 key」强得多：key 不会跟着文件走。
 *
 * 非 Windows 上不落密码（直接拒绝），避免出现"看起来很安全其实没有"的假保护。
 *
 * ## 两条线
 *
 *   ① 扫码/手动登录：`cxa auth login`（已存在，交互式，永不需要密码）；
 *   ② 账号密码：`cxa auth save --user <账号> --stdin` 存一次，
 *      之后会话失效时 `cxa auth autologin` 或 play 的 --auto-relogin 可自动重登。
 *      **遇到验证码/双因素/统一认证一律停手**，绝不猜。
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

import { homeDir } from '../paths.mjs';

/** 两次自动重登之间的最小间隔（防把账号打成异常登录） */
export const MIN_RELOGIN_INTERVAL_MS = 30 * 60 * 1000;

export function credentialPath() {
  return process.env.CX_CREDENTIAL_FILE || path.join(homeDir(), 'credential.json');
}

export function dpapiSupported() {
  return process.platform === 'win32';
}

const PS_BODY = `param([string]$Mode)
$val = [Console]::In.ReadLine()
if ($null -eq $val) { exit 3 }
Add-Type -AssemblyName System.Security -ErrorAction SilentlyContinue
$scope = [Security.Cryptography.DataProtectionScope]::CurrentUser
if ($Mode -eq 'protect') {
  $in = [Convert]::FromBase64String($val)
  $out = [Security.Cryptography.ProtectedData]::Protect($in, $null, $scope)
  [Console]::Out.WriteLine([Convert]::ToBase64String($out))
} elseif ($Mode -eq 'unprotect') {
  try {
    $in = [Convert]::FromBase64String($val)
    $out = [Security.Cryptography.ProtectedData]::Unprotect($in, $null, $scope)
    [Console]::Out.WriteLine([Convert]::ToBase64String($out))
  } catch { exit 2 }
} else { exit 4 }
`;

/** 把 helper 脚本落到配置目录（只写一次，内容固定） */
function ensureHelper() {
  const file = path.join(homeDir(), 'dpapi.ps1');
  try {
    const cur = fs.readFileSync(file, 'utf8');
    if (cur === PS_BODY) return file;
  } catch {
    /* 不存在或读不到，重写 */
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, PS_BODY, { mode: 0o600 });
  return file;
}

/**
 * 调 PowerShell 做一次 DPAPI 加/解密。
 *
 * 值只走 **stdin**，不进命令行参数——否则同机其它进程能在进程列表里看到密码。
 * @returns {Promise<{ok:boolean, value?:string, reason?:string}>}
 */
function runHelper(mode, value) {
  return new Promise((resolve) => {
    let helper;
    try {
      helper = ensureHelper();
    } catch (e) {
      resolve({ ok: false, reason: '写不了 DPAPI 脚本：' + e.message });
      return;
    }
    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', helper, '-Mode', mode],
      { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true },
    );
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => {
      out += String(d);
    });
    child.stderr.on('data', (d) => {
      err += String(d);
    });
    child.on('error', (e) => resolve({ ok: false, reason: 'powershell 起不来：' + e.message }));
    child.on('close', (code) => {
      const value2 = out.replace(/\r?\n$/, '').trim();
      if (code === 0 && value2) resolve({ ok: true, value: value2 });
      else resolve({ ok: false, reason: `helper 退出 ${code}${err ? '：' + err.trim().slice(0, 120) : ''}` });
    });
    child.stdin.end(String(value) + '\n');
  });
}

export async function protectSecret(text) {
  if (!dpapiSupported()) return { ok: false, reason: '当前系统不是 Windows，不落账号密码（避免假保护）' };
  if (!text) return { ok: false, reason: '密码为空' };
  // 明文先转 base64 再过 stdin：避免 PowerShell 控制台编码把中文/符号弄乱
  return runHelper('protect', Buffer.from(String(text), 'utf8').toString('base64'));
}

export async function unprotectSecret(cipher) {
  if (!dpapiSupported()) return { ok: false, reason: '当前系统不是 Windows，无法解密' };
  if (!cipher) return { ok: false, reason: '密文为空' };
  const r = await runHelper('unprotect', cipher);
  if (!r.ok) return r;
  // helper 统一以 base64 回传明文，避免 PowerShell 控制台编码把中文密码弄乱
  try {
    return { ok: true, value: Buffer.from(r.value, 'base64').toString('utf8') };
  } catch (e) {
    return { ok: false, reason: '解密结果解码失败：' + e.message };
  }
}

/**
 * 保存账号密码（密码用 DPAPI 加密后落盘）。
 * @param {{user:string, password:string, protect?:Function, now?:number}} p
 */
export async function saveCredential({ user, password, protect = protectSecret, now = Date.now() }) {
  if (!user || !String(user).trim()) return { ok: false, reason: '账号为空' };
  if (!password || !String(password).trim()) return { ok: false, reason: '密码为空' };

  const enc = await protect(String(password));
  if (!enc.ok) return { ok: false, reason: enc.reason };

  const file = credentialPath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const data = {
    v: 1,
    mode: dpapiSupported() ? 'dpapi' : 'unsupported',
    user: String(user).trim(),
    cipher: enc.value,
    savedAt: new Date(Number(now) || Date.now()).toISOString(),
    lastAttemptAt: 0,
    lastOkAt: 0,
  };
  fs.writeFileSync(file, JSON.stringify(data, null, 2), { mode: 0o600 });
  try {
    fs.chmodSync(file, 0o600);
  } catch {
    /* Windows 上 chmod 语义有限 */
  }
  return { ok: true, file, user: data.user };
}

/** 只读元信息（不含密码） */
export function loadCredentialMeta() {
  const file = credentialPath();
  if (!fs.existsSync(file)) return { ok: false, reason: '没有保存过账号密码' };
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!data || !data.user || !data.cipher) return { ok: false, reason: '凭据文件不完整（可能被改过）' };
    return { ok: true, data };
  } catch (e) {
    return { ok: false, reason: '凭据文件读不出：' + e.message };
  }
}

/** 读出账号 + 明文密码（仅在真正要登录时调用，别拿来打日志） */
export async function readCredential({ unprotect = unprotectSecret } = {}) {
  const meta = loadCredentialMeta();
  if (!meta.ok) return meta;
  const dec = await unprotect(meta.data.cipher);
  if (!dec.ok) return { ok: false, reason: dec.reason };
  return { ok: true, user: meta.data.user, password: dec.value, data: meta.data };
}

/** 删掉凭据（用户改主意时用） */
export function clearCredential() {
  const file = credentialPath();
  try {
    if (fs.existsSync(file)) fs.unlinkSync(file);
    return { ok: true, file };
  } catch (e) {
    return { ok: false, reason: e.message };
  }
}

/**
 * 冷却判定：两次自动重登间隔不得小于 minMs。
 * 纯函数，便于单测（真跑一次登录要几十秒）。
 */
export function cooldownOk(lastAttemptAt, now = Date.now(), minMs = MIN_RELOGIN_INTERVAL_MS) {
  const last = Number(lastAttemptAt) || 0;
  if (!last) return true;
  return Number(now) - last >= Number(minMs);
}

/** 记一次尝试（成功与否都记，防"失败也连打"） */
export function touchAttempt({ ok = false, now = Date.now() } = {}) {
  const meta = loadCredentialMeta();
  if (!meta.ok) return { ok: false, reason: meta.reason };
  const data = { ...meta.data, lastAttemptAt: Number(now) };
  if (ok) data.lastOkAt = Number(now);
  try {
    fs.writeFileSync(credentialPath(), JSON.stringify(data, null, 2), { mode: 0o600 });
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: e.message };
  }
}
