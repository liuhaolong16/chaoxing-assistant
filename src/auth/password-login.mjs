/**
 * 账号密码登录（可选路线，永远不是唯一路线）。
 *
 * ## 与交互式登录的关系
 *
 *   - `cxa auth login`：开有头浏览器，用户扫码或自己输密码 —— **永远可用**，不存密码；
 *   - `cxa auth save` + 本品：把账号密码用 DPAPI 加密存本机，会话失效时自动重登一次。
 *
 * 两条线互不取代：用户不想给密码，就只走扫码。
 *
 * ## 什么时候必须停手
 *
 * 学习通登录不是"填表点按钮"这么简单，三种情况会直接绕开密码：
 *
 *   1. 图形验证码（`needVcode=1` 或出现验证码图）——识别不了，硬试就是刷验证码；
 *   2. 双因素（`doubleFactorLogin=1`）——要人工确认；
 *   3. 学校统一认证（表单不存在、只有 SSO 入口）——密码属于学校 IDP，不归超星。
 *
 * 这三条都不"猜"，直接返回失败原因，让用户手动 `cxa auth login`。
 * 另外密码错误之类会回显在页面上，也一并抓出来，避免干等到超时。
 */
import { ChromeSession } from '../browser/cdp.mjs';
import { saveCookies } from './cookies.mjs';
import {
  loadCredentialMeta,
  readCredential,
  touchAttempt,
  cooldownOk,
  MIN_RELOGIN_INTERVAL_MS,
} from './credential.mjs';

export const LOGIN_URL = 'https://passport2.chaoxing.com/login';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * 判断登录页是否"密码这条路走不通"。纯函数，可单测。
 *
 * 注意 `otherLoginUrl` 只在**表单都不存在**时才当 SSO 判据：
 * 实测该隐藏字段在普通登录页也可能有值，拿它一刀切会把所有账号密码登录误杀。
 */
export function loginBlockReason(page = {}) {
  const nv = String(page.needVcode ?? '').trim().toLowerCase();
  if (nv === '1' || nv === 'true' || Number(page.captchaImg) > 0) return 'captcha';
  const df = String(page.doubleFactor ?? '').trim().toLowerCase();
  if (df === '1' || df === 'true') return 'double-factor';
  if (page.hasForm === false) {
    if (String(page.otherLoginUrl || '').trim()) return 'sso';
    return 'no-form';
  }
  return null;
}

/** 失败原因 → 人话 */
export function loginReasonText(reason) {
  const map = {
    captcha: '登录页要求图形验证码，自动登录不做识别，请手动 cxa auth login',
    'double-factor': '账号开了双因素验证，需要人工确认，请手动 cxa auth login',
    sso: '该校走统一身份认证（SSO），超星账号密码用不上，请手动 cxa auth login',
    'no-form': '登录页没找到账号/密码输入框，页面结构可能变了',
    'no-button': '找到了输入框但没找到登录按钮',
    'no-credential': '没有保存过账号密码（cxa auth save --user <账号> --stdin）',
    cooldown: '距上次自动重登太近，按 30 分钟冷却跳过，避免账号被风控',
    'credential-unreadable': '保存的密码解不开（可能换了 Windows 用户/换机器）',
    timeout: '登录超时：cookie 一直没出现',
  };
  if (!reason) return '';
  if (String(reason).startsWith('msg:')) return '登录页报错：' + String(reason).slice(4);
  return map[reason] || String(reason);
}

/** 读登录页状态（只读，不提交任何东西） */
async function probeLoginPage(session) {
  const raw = await session.evaluate(`(function(){
    // 实测 passport2 的输入框 name 为空、id 才是 phone / pwd；
    // 老版页面则是 name=text / password —— 两套都认，最后再兜底按类型+可见性找。
    var pick = function(){
      return document.querySelector('#phone')
        || document.querySelector('input[name=text]')
        || Array.prototype.filter.call(document.querySelectorAll('input'), function(e){ return e.type === 'text' && e.offsetParent !== null; })[0];
    };
    var pickPwd = function(){
      return document.querySelector('#pwd')
        || document.querySelector('input[name=password]')
        || Array.prototype.filter.call(document.querySelectorAll('input'), function(e){ return e.type === 'password' && e.offsetParent !== null; })[0];
    };
    var q = function(s){ var e = document.querySelector(s); return e ? (e.value || '') : ''; };
    var t = pick();
    var p = pickPwd();
    var body = (document.body && document.body.innerText) || '';
    var m = body.match(/(密码错误|用户名或密码不正确|账号或密码|验证码错误|验证码已过期|账号.*锁定|操作过于频繁|请先完成验证)/);
    return JSON.stringify({
      href: location.href || '',
      needVcode: q('#needVcode'),
      doubleFactor: q('#doubleFactorLogin'),
      otherLoginUrl: q('#otherLoginUrl'),
      captchaImg: document.querySelectorAll('img#numVerCode, img#verCodeImg, img[src*=captcha i], img[src*=vcode i]').length,
      hasForm: !!(t && p),
      err: m ? m[0] : ''
    });
  })()`);
  try {
    return JSON.parse(raw);
  } catch {
    return { href: '', hasForm: false, err: '' };
  }
}

/** 往表单里填账号密码并点登录（值走 JSON.stringify，不手拼引号） */
async function submitForm(session, user, password) {
  const fn = `(function(u, p){
    var t = document.querySelector('#phone')
      || document.querySelector('input[name=text]')
      || Array.prototype.filter.call(document.querySelectorAll('input'), function(e){ return e.type === 'text' && e.offsetParent !== null; })[0];
    var pw = document.querySelector('#pwd')
      || document.querySelector('input[name=password]')
      || Array.prototype.filter.call(document.querySelectorAll('input'), function(e){ return e.type === 'password' && e.offsetParent !== null; })[0];
    if (!t || !pw) return 'no-form';
    t.focus(); t.value = u;
    pw.focus(); pw.value = p;
    [t, pw].forEach(function(el){
      ['input','change','keyup','blur'].forEach(function(ev){
        try { el.dispatchEvent(new Event(ev, { bubbles: true })); } catch (e) {}
      });
    });
    var cands = Array.prototype.slice.call(document.querySelectorAll('a, button, input[type=submit], input[type=button], div[role=button]'));
    var btn = cands.filter(function(el){
      var txt = ((el.innerText || el.value || '') + '').trim();
      return /^(登\\s*录|立即登录|登录)$/.test(txt) && el.offsetParent !== null;
    })[0];
    if (!btn) return 'no-button';
    btn.click();
    return 'ok';
  })(${JSON.stringify(String(user))}, ${JSON.stringify(String(password))})`;
  return session.evaluate(fn);
}

/** 当前有没有拿到 _uid + uf */
async function readLoginCookies(session) {
  const res = await session.send('Network.getAllCookies');
  const all = res.result?.cookies || [];
  const cx = all.filter((c) => /chaoxing/.test(c.domain || ''));
  const hasUid = cx.some((c) => c.name === '_uid' && c.value);
  const hasUf = cx.some((c) => c.name === 'uf' && c.value);
  if (!hasUid || !hasUf) return { ok: false };
  const cookies = {};
  for (const c of cx) cookies[c.name] = c.value;
  return { ok: true, cookies, count: Object.keys(cookies).length };
}

/**
 * 用账号密码登录一次。
 * @param {{user:string, password:string, timeoutMs?:number, chromePath?:string, logger?:Function, launch?:Function}} p
 */
export async function loginWithPassword(p = {}) {
  const { user, password, timeoutMs = 30000, chromePath, logger = () => {}, launch } = p;
  if (!user || !password) return { ok: false, reason: 'no-credential', text: '账号或密码为空' };

  const doLaunch = launch || ((o) => ChromeSession.launch(o));
  const session = await doLaunch({ headless: true, cookies: {}, chromePath });

  try {
    await session.goto(LOGIN_URL, 3500);

    let page = await probeLoginPage(session);
    const blocked = loginBlockReason(page);
    if (blocked) return { ok: false, reason: blocked, text: loginReasonText(blocked), page };

    const submit = await submitForm(session, user, password);
    if (submit !== 'ok') {
      return { ok: false, reason: submit === 'no-button' ? 'no-button' : 'no-form', text: loginReasonText(submit), page };
    }
    logger('  已提交账号密码，等待登录结果…');

    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      await sleep(2000);
      page = await probeLoginPage(session);
      const b = loginBlockReason(page);
      if (b) return { ok: false, reason: b, text: loginReasonText(b), page };
      if (page.err) return { ok: false, reason: 'msg:' + page.err, text: loginReasonText('msg:' + page.err), page };
      const got = await readLoginCookies(session);
      if (got.ok) {
        const file = saveCookies(got.cookies);
        return { ok: true, file, cookieCount: got.count, page };
      }
    }
    return { ok: false, reason: 'timeout', text: loginReasonText('timeout'), page };
  } catch (e) {
    return { ok: false, reason: 'error', text: '登录过程出错：' + e.message };
  } finally {
    try {
      await session.close();
    } catch {
      /* 关不掉不影响结果 */
    }
  }
}

/**
 * 自动重登：读本地凭据 → 冷却判定 → 登录 → 记一次尝试。
 * 冷却（30 分钟）是硬约束：频繁"重新登录"会让账号看起来像被盗。
 */
export async function autoRelogin(opts = {}) {
  const now = Number(opts.now) || Date.now();
  const meta = loadCredentialMeta();
  if (!meta.ok) return { ok: false, reason: 'no-credential', text: meta.reason };
  if (!cooldownOk(meta.data.lastAttemptAt, now)) {
    const waitMin = Math.max(1, Math.ceil((Number(meta.data.lastAttemptAt) + MIN_RELOGIN_INTERVAL_MS - now) / 60000));
    return { ok: false, reason: 'cooldown', text: loginReasonText('cooldown'), waitMin, user: meta.data.user };
  }

  const cred = await readCredential();
  if (!cred.ok) return { ok: false, reason: 'credential-unreadable', text: cred.reason };

  const r = await loginWithPassword({
    user: cred.user,
    password: cred.password,
    timeoutMs: opts.timeoutMs,
    chromePath: opts.chromePath,
    logger: opts.logger,
    launch: opts.launch,
  });
  touchAttempt({ ok: r.ok, now });
  return { ...r, user: cred.user };
}
