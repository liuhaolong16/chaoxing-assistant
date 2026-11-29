/**
 * 分组任务（PBL）列表 —— 只读，最小形态。
 *
 * 真实结构（2026-11-29 探针）：
 *   课程首页「分组任务(PBL)」→
 *   //mobilelearn.chaoxing.com/page/renwuNew/stuRenwuList?courseid=&clazzid=&fid=&cpi=
 *   页面 bodyText 形如：「氢能与燃料电池(专业课)-理论002 打开旧版 暂无任务」
 *
 * 边界：当前两门课都是「暂无任务」，**任务条目的行结构未验证**。
 * 所以 hasTasks=true 时只返回页面原文（text），不做假解析——等有任务数据再写解析。
 */
import { ENDPOINTS } from './client.mjs';

/** 纯函数：页面正文 → { hasTasks, text }。 */
export function parsePblText(text) {
  const t = String(text == null ? '' : text)
    .replace(/\s+/g, ' ')
    .trim();
  return { hasTasks: !/暂无任务/.test(t), text: t };
}

/**
 * 打开课程首页拿 PBL 入口（href 带 fid），再打开并读正文。
 * @returns {Promise<{ok:boolean, reason?:string, hasTasks?:boolean, text?:string, title?:string}>}
 */
export async function fetchPbl(session, { courseId, classId, personId, waitMs = 9000 }) {
  const home = `${ENDPOINTS.courseHome}?courseid=${courseId}&clazzid=${classId}&cpi=${personId || ''}&ut=s`;
  await session.goto(home, waitMs);

  const href = await session.evaluate(`(function () {
    var as = document.querySelectorAll('a[href*="stuRenwuList"]');
    if (!as.length) return '';
    return as[as.length - 1].getAttribute('href') || '';
  })()`);
  if (!href) {
    return { ok: false, reason: '课程首页没有找到分组任务入口（href 不含 stuRenwuList）' };
  }

  const url = href.startsWith('//') ? 'https:' + href : href;
  await session.goto(url, waitMs);
  const data = await session.evaluateJson(`JSON.stringify({
    title: document.title,
    text: document.body ? document.body.innerText.replace(/\\s+/g, ' ') : ''
  })`);
  if (!data || typeof data.text !== 'string') {
    return { ok: false, reason: '分组任务页没有读到正文（可能被登录墙拦截）' };
  }
  const parsed = parsePblText(data.text);
  return { ok: true, ...parsed, title: data.title };
}
