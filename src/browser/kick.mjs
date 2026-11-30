/**
 * 判定「这次播放是被踢断的，还是正常播完的」。
 *
 * 背景（2026-11-30 用户反馈）：上课时老师发题，人去作答会离开当前页；
 * 视频那一侧可能被导航走 / 被平台赶到登录页。原实现把「iframe 消失」
 * 一律当 `played`，于是「人已经被踢出来」在报表里显示成「播完了」——最危险的一种误报。
 *
 * 本模块只做**纯判定**：不碰浏览器、不发请求，输入是播放层已经采到的事实
 * （页面落点 + 最后已知进度），输出是「要不要重入、为什么」。
 * 真正的重入/续播在 recover.mjs。
 */

/** 登录页 / 统一认证 / 被赶出会话的地址特征 */
const LOGIN_URL_RE = /passport|caslogin|fxlogin|sso\.|\/login|login\.jsp|authserver/i;

/** 正文里出现这些，基本就是会话被顶了（而不是视频播完） */
const KICK_TEXT_RE = /请先登录|重新登录|登录已失效|登录超时|其他设备|别处登录|已在其他|会话失效|身份认证/i;

/**
 * 当前页面是不是「登录/被踢」落点。
 * @param {{href?:string,title?:string,text?:string}|null} page
 */
export function isLoginLike(page) {
  if (!page) return false;
  const href = String(page.href || '');
  if (LOGIN_URL_RE.test(href)) return true;
  const blob = String(page.title || '') + ' ' + String(page.text || '');
  return KICK_TEXT_RE.test(blob);
}

/**
 * iframe 消失后判断：正常结束 / 被切断 / 直接消失。
 *
 * @param {{page?:object,playedSec?:number,durationSec?:number|null,lastKnown?:{currentTime?:number,duration?:number|null,ended?:boolean}|null}} p
 * @returns {{interrupted:boolean,reason:'login'|'cut'|'vanish'|null,missing?:number}}
 */
export function judgeGone({ page = null, playedSec = 0, durationSec = null, lastKnown = null } = {}) {
  if (isLoginLike(page)) return { interrupted: true, reason: 'login' };

  const played = Number(playedSec) || Number(lastKnown?.currentTime) || 0;
  const dur = Number(durationSec) || Number(lastKnown?.duration) || 0;

  // 明确播到结尾：不算中断
  if (lastKnown?.ended === true) return { interrupted: false, reason: null };
  if (dur > 0 && played >= dur - 1) return { interrupted: false, reason: null };

  // 差一截就没了 = 被切断（有明确缺口时报缺口，便于报给用户）
  if (dur > 0 && played < dur - 3) {
    return { interrupted: true, reason: 'cut', missing: Math.round(dur - played) };
  }
  // 一点都没播就消失
  if (played <= 0) return { interrupted: true, reason: 'vanish' };
  // 时长未知但播过一段就消失：宁可重入，不要默认成功
  return { interrupted: true, reason: 'cut' };
}

/**
 * 把 playKnowledge 的结果翻译成「要不要重入」。
 * @param {object} result playKnowledge 的返回值
 */
export function classifyOutcome(result) {
  const status = String(result?.status || '');
  if (status === 'stalled') return { interrupted: true, reason: 'stalled' };
  if (status === 'failed') return { interrupted: true, reason: 'failed' };
  if (status === 'played' && result?.gone === true) {
    return judgeGone({
      page: result.page,
      playedSec: result.evidence?.playedSec,
      durationSec: result.evidence?.durationSec,
      lastKnown: result.lastKnown,
    });
  }
  return { interrupted: false, reason: null };
}

/** 人读的一句话，给 CLI 日志用 */
export function kickReasonText(reason) {
  switch (String(reason)) {
    case 'login': return '被赶到登录页（会话失效/多端登录）';
    case 'cut': return '播到一半页面被切断';
    case 'vanish': return '页面还在但视频不见了';
    case 'stalled': return '进度长时间不动';
    case 'failed': return '启动失败';
    default: return String(reason || '未知原因');
  }
}
