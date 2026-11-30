/**
 * 账号密码路线单测。
 *
 * 真跑一次登录要起浏览器 + 联网 + 30 秒，所以这里只测**判定**与**落盘**：
 *   - 什么情况下必须停手（验证码/双因素/SSO），这是安全红线，错一次就是刷验证码；
 *   - 冷却窗口（30 分钟）算得对不对，这决定账号会不会被风控；
 *   - 凭据文件读回的内容对不对（加密函数注入桩，不依赖 Windows）。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { loginBlockReason, loginReasonText } from '../src/auth/password-login.mjs';
import {
  saveCredential,
  readCredential,
  loadCredentialMeta,
  clearCredential,
  cooldownOk,
  touchAttempt,
  MIN_RELOGIN_INTERVAL_MS,
} from '../src/auth/credential.mjs';

function tmpCred() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cx-cred-'));
  const file = path.join(dir, 'credential.json');
  process.env.CX_CREDENTIAL_FILE = file;
  return { dir, file };
}

function cleanup(dir) {
  delete process.env.CX_CREDENTIAL_FILE;
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    /* 临时目录删不掉不影响结论 */
  }
}

// ---------------- 停手判据 ----------------

test('loginBlockReason：needVcode=1 判验证码', () => {
  assert.equal(loginBlockReason({ needVcode: '1', hasForm: true }), 'captcha');
  assert.equal(loginBlockReason({ needVcode: ' true ', hasForm: true }), 'captcha');
});

test('loginBlockReason：页面出现验证码图也算验证码（字段可能没置位）', () => {
  assert.equal(loginBlockReason({ needVcode: '', captchaImg: 1, hasForm: true }), 'captcha');
});

test('loginBlockReason：doubleFactorLogin=1 判双因素', () => {
  assert.equal(loginBlockReason({ doubleFactor: '1', hasForm: true }), 'double-factor');
});

test('loginBlockReason：有表单时 otherLoginUrl 有值**不**算 SSO（关键回归）', () => {
  // 实测普通登录页这个隐藏字段也可能带值，一刀切会把所有账号密码登录误杀
  const page = { hasForm: true, needVcode: '', doubleFactor: '', otherLoginUrl: 'https://sso.example.com/login' };
  assert.equal(loginBlockReason(page), null);
});

test('loginBlockReason：没表单 + 有 SSO 入口 → sso；没表单也没入口 → no-form', () => {
  assert.equal(loginBlockReason({ hasForm: false, otherLoginUrl: 'https://sso.x/login' }), 'sso');
  assert.equal(loginBlockReason({ hasForm: false, otherLoginUrl: '' }), 'no-form');
});

test('loginBlockReason：正常登录页返回 null（可以继续填表）', () => {
  assert.equal(loginBlockReason({ hasForm: true, needVcode: '', doubleFactor: '' }), null);
});

test('loginReasonText：每种失败都能翻成人话，页面报错原样带出', () => {
  assert.match(loginReasonText('captcha'), /验证码/);
  assert.match(loginReasonText('double-factor'), /双因素/);
  assert.match(loginReasonText('sso'), /统一身份认证/);
  assert.match(loginReasonText('cooldown'), /30 分钟/);
  assert.match(loginReasonText('msg:密码错误'), /密码错误/);
});

// ---------------- 冷却 ----------------

test('cooldownOk：从未尝试过 → 放行', () => {
  assert.equal(cooldownOk(0, 1000), true);
});

test('cooldownOk：刚试过 → 拦；满 30 分钟 → 放行', () => {
  const now = 1_700_000_000_000;
  assert.equal(cooldownOk(now - 1000, now), false);
  assert.equal(cooldownOk(now - MIN_RELOGIN_INTERVAL_MS, now), true);
  assert.equal(cooldownOk(now - MIN_RELOGIN_INTERVAL_MS - 1, now), true);
});

// ---------------- 落盘 ----------------

test('凭据：保存后能读回同一个密码，且文件里没有明文', async () => {
  const { dir, file } = tmpCred();
  try {
    const r = await saveCredential({
      user: '120243301019',
      password: 'p@ss-中文-1',
      protect: async (v) => ({ ok: true, value: 'CIPHER:' + Buffer.from(v, 'utf8').toString('base64') }),
    });
    assert.equal(r.ok, true);
    assert.equal(fs.existsSync(file), true);

    const raw = fs.readFileSync(file, 'utf8');
    assert.equal(raw.includes('p@ss-中文-1'), false, '文件里不该有明文密码');
    const data = JSON.parse(raw);
    assert.equal(data.user, '120243301019');

    const back = await readCredential({ unprotect: async (c) => ({ ok: true, value: Buffer.from(c.replace('CIPHER:', ''), 'base64').toString('utf8') }) });
    assert.equal(back.ok, true);
    assert.equal(back.user, '120243301019');
    assert.equal(back.password, 'p@ss-中文-1');
  } finally {
    clearCredential();
    cleanup(dir);
  }
});

test('凭据：没保存过时 loadCredentialMeta 给出可读原因', () => {
  const { dir } = tmpCred();
  try {
    const meta = loadCredentialMeta();
    assert.equal(meta.ok, false);
    assert.match(meta.reason, /没有保存过/);
  } finally {
    cleanup(dir);
  }
});

test('凭据：空账号/空密码直接拒绝，不写文件', async () => {
  const { dir, file } = tmpCred();
  try {
    const a = await saveCredential({ user: '', password: 'x', protect: async () => ({ ok: true, value: 'c' }) });
    assert.equal(a.ok, false);
    const b = await saveCredential({ user: 'u', password: '  ', protect: async () => ({ ok: true, value: 'c' }) });
    assert.equal(b.ok, false);
    assert.equal(fs.existsSync(file), false);
  } finally {
    cleanup(dir);
  }
});

test('凭据：加密失败时不落盘（避免存半截垃圾）', async () => {
  const { dir, file } = tmpCred();
  try {
    const r = await saveCredential({ user: 'u', password: 'p', protect: async () => ({ ok: false, reason: 'DPAPI 不可用' }) });
    assert.equal(r.ok, false);
    assert.match(r.reason, /DPAPI/);
    assert.equal(fs.existsSync(file), false);
  } finally {
    cleanup(dir);
  }
});

test('touchAttempt：成功后同时更新 lastAttemptAt 与 lastOkAt', async () => {
  const { dir } = tmpCred();
  try {
    await saveCredential({ user: 'u', password: 'p', protect: async () => ({ ok: true, value: 'c' }) });
    const before = loadCredentialMeta().data.lastAttemptAt;
    assert.equal(before, 0);
    touchAttempt({ ok: true, now: 1_700_000_000_000 });
    const after = loadCredentialMeta().data;
    assert.equal(after.lastAttemptAt, 1_700_000_000_000);
    assert.equal(after.lastOkAt, 1_700_000_000_000);
  } finally {
    clearCredential();
    cleanup(dir);
  }
});
