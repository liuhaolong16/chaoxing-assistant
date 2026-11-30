/**
 * 登录态保活（cookie keepalive）。
 *
 * 干什么：隔一段时间用**本地 cookie** 打一次最轻的鉴权接口，确认会话还活着。
 * 不干什么：
 *   - 不提交任何账号密码、不点登录、不写任何平台数据；
 *   - 不伪造「有人在学」的心跳以外的东西（心跳本身在本项目另有实现）；
 *   - 不承诺"能延长 cookie 有效期"——平台怎么发 cookie 由平台决定。
 *
 * 它真正提供的价值有两个：
 *   ① **早预警**：会话已经失效时，在开跑长任务之前就知道，而不是播到一半被踢；
 *   ② **可挂后台**：`cxa auth keepalive --minutes 480 --interval 15` 或每 15 分钟跑一次 `--once`，
 *      让长期挂着的任务不至于拿着死 cookie 硬跑。
 */
import { loadCookies, looksLoggedIn } from './cookies.mjs';
import { request, ENDPOINTS } from '../api/client.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, Math.max(0, Number(ms) || 0)));

/**
 * 查一次会话状态。
 *
 * 判据只认服务端回答：302 到 passport / 正文出现「请先登录」都算失效；
 * 本地没有 `_uid/uf` 直接判 no-cookie，不浪费一次请求。
 *
 * @param {{cookies?:Record<string,string>, timeoutMs?:number, now?:number}} [opts]
 * @returns {Promise<{ok:boolean, authenticated:boolean, reason?:string, status?:number, cookieCount:number, at:number, message?:string}>}
 */
export async function sessionStatus(opts = {}) {
  const cookies = opts.cookies || loadCookies();
  const cookieCount = Object.keys(cookies || {}).length;
  const at = Number(opts.now) || Date.now();

  if (!looksLoggedIn(cookies)) {
    return {
      ok: false,
      authenticated: false,
      reason: cookieCount ? 'cookie 里没有 _uid/uf（可能是导入不完整）' : '本地没有 cookie',
      cookieCount,
      at,
    };
  }

  const res = await request(`${ENDPOINTS.courseList}?view=json&rss=1`, {
    cookies,
    timeoutMs: opts.timeoutMs ?? 12000,
  });
  const authenticated = res.authenticated === true && res.status < 400;
  return {
    ok: authenticated,
    authenticated,
    status: res.status,
    cookieCount,
    at,
    message: authenticated ? '' : String(res.json?.msg || res.location || `HTTP ${res.status}`),
  };
}

/** 一次检查结果 → 一行日志 */
export function formatStatus(st, index = 0) {
  const t = new Date(Number(st?.at) || Date.now());
  const p = (n) => String(n).padStart(2, '0');
  const stamp = `${p(t.getHours())}:${p(t.getMinutes())}:${p(t.getSeconds())}`;
  const no = index ? `#${index} ` : '';
  if (st?.ok) return `${stamp} ${no}✓ 会话可用（cookie ${st.cookieCount} 个）`;
  return `${stamp} ${no}✖ 会话不可用：${st?.reason || st?.message || '未知'}`;
}

/**
 * 保活循环。
 *
 * 终止条件（任一）：
 *   - `once`（只查一次，适合交给计划任务）；
 *   - 会话失效（返回 ok:false，交给上层提示重新登录）；
 *   - 到达 `minutes` 时长上限。
 *
 * @param {{minutes?:number, intervalMin?:number, once?:boolean, logger?:(m:string)=>void,
 *          check?:()=>Promise<object>, sleepFn?:(ms:number)=>Promise<void>, nowFn?:()=>number}} [opts]
 */
export async function runKeepalive(opts = {}) {
  const {
    minutes = 60,
    intervalMin = 10,
    once = false,
    logger = () => {},
    check = () => sessionStatus(),
    sleepFn = sleep,
    nowFn = () => Date.now(),
  } = opts;

  const history = [];
  const started = nowFn();
  const intervalMs = Math.max(1, Number(intervalMin) || 10) * 60 * 1000;
  const endAt = once ? started : started + Math.max(0, Number(minutes) || 0) * 60 * 1000;

  // 上限保护：别让一个 while 在极端参数下跑成无限循环
  const maxChecks = once ? 1 : Math.ceil((endAt - started) / intervalMs) + 1;

  let checks = 0;
  while (checks < maxChecks) {
    const st = await check();
    checks += 1;
    history.push(st);
    logger(formatStatus(st, checks));
    if (!st.ok) {
      return { ok: false, checks, history, reason: st.reason || st.message || '会话不可用' };
    }
    if (once || nowFn() >= endAt) break;
    await sleepFn(Math.min(intervalMs, Math.max(0, endAt - nowFn())));
  }

  return { ok: true, checks, history, reason: '' };
}
