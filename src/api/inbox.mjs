/**
 * 站内信 / 收件箱（只读）。
 *
 * 真实结构（2026-11-29 探针）：
 *   个人空间 i.mooc.chaoxing.com → 「收件箱」链接 →
 *   https://notice.chaoxing.com/pc/notice/myNotice?s=<会话签名>
 *   页面 bodyText 每条形如：
 *     「作业:《现代仪器分析》第五章 原子吸收法（2） 11-28(星期六) 21:24 发件人：学习通知」
 *     「《戏曲身段》 11-04(星期三) 17:34 发件人：李响 已读：39/40」
 *   「已读：a/b」是群发信的已读人数统计（a 人已读 / 共 b 人），不是「我是否已读」。
 *
 * 边界：只读列表，不代发、不标已读、不删信。
 */
import { ENDPOINTS } from './client.mjs';

/** 纯函数：收件箱正文 → 消息数组。 */
export function parseInbox(text) {
  const s = String(text == null ? '' : text)
    .replace(/\s+/g, ' ')
    .trim();
  const anchor = s.indexOf('我发出的');
  const body = anchor >= 0 ? s.slice(anchor + 4) : s;

  const out = [];
  const re =
    /(?:^|\s)(.+?)\s+(\d{2}-\d{2}\([^)]+\)\s+\d{2}:\d{2})\s+发件人：([^\s]+?)(?:\s+已读：(\d+)\/(\d+))?(?=\s|$)/g;
  let m;
  while ((m = re.exec(body)) !== null) {
    const title = m[1].replace(/\s+/g, ' ').trim();
    if (!title || /^(全部|收藏|已选|设置|清除红点|新建文件夹|写站内信函|我发出的)$/.test(title)) continue;
    out.push({
      title,
      time: m[2],
      from: m[3],
      readCount: m[4] != null ? Number(m[4]) : null,
      totalCount: m[5] != null ? Number(m[5]) : null,
    });
  }
  return out;
}

/**
 * 打开个人空间拿收件箱入口（href 带 s 签名），再打开读正文。
 * @returns {Promise<{ok:boolean, reason?:string, messages?:Array, title?:string}>}
 */
export async function fetchInbox(session, { waitMs = 9000, pages = 1 } = {}) {
  await session.goto(ENDPOINTS.space || 'https://i.mooc.chaoxing.com/', waitMs);

  // 收件箱入口的 href 是 `javascript:switchM('...','https://notice.chaoxing.com/...')`，
  // 不是纯 URL —— 要从里面把 http(s) 地址正则提取出来。
  const href = await session.evaluate(`(function () {
    var as = document.querySelectorAll('a[href*="myNotice"]');
    if (!as.length) return '';
    var raw = as[as.length - 1].getAttribute('href') || '';
    var m = raw.match(/https?:\\/\\/[^'")\\\\]+/);
    if (m) return m[0];
    return raw.startsWith('http') ? raw : '';
  })()`);
  if (!href) {
    return { ok: false, reason: '个人空间没有找到收件箱入口（href 不含可提取的 http 地址）' };
  }

  await session.goto(href, waitMs);

  const grab = () =>
    session.evaluateJson(`JSON.stringify({
      title: document.title,
      text: document.body ? document.body.innerText.replace(/\\s+/g, ' ') : ''
    })`);

  let data = await grab();
  if (!data || typeof data.text !== 'string') {
    return { ok: false, reason: '收件箱页没有读到正文（可能被登录墙拦截）' };
  }

  // 合并 + 去重：消息没有稳定 id，用「标题 + 时间」当键（同一封信这两个值不会变）
  const seen = new Set();
  const merged = [];
  const add = (msgs) => {
    for (const m of msgs) {
      const k = `${m.title}|${m.time}`;
      if (seen.has(k)) continue;
      seen.add(k);
      merged.push(m);
    }
  };
  add(parseInbox(data.text));

  // 翻页：收件箱是「点击加载更多」式的追加加载，不是页码。
  // 有界重试——最多 pages-1 次；**点了以后消息数没涨就停**，不无限点。
  let pagesRead = 1;
  let hasMore = /点击加载更多/.test(data.text);
  const want = Math.max(1, Number(pages) || 1);
  while (hasMore && pagesRead < want) {
    const before = merged.length;
    const clicked = await session.evaluate(`(function () {
      var els = document.querySelectorAll('a, span, div, button');
      for (var i = 0; i < els.length; i++) {
        var t = (els[i].innerText || '').trim();
        if (t === '点击加载更多' || t === '加载更多') { els[i].click(); return 'clicked'; }
      }
      return 'notfound';
    })()`);
    if (clicked !== 'clicked') break;
    await new Promise((r) => setTimeout(r, 1600));
    const next = await grab();
    if (!next || typeof next.text !== 'string') break;
    add(parseInbox(next.text));
    pagesRead += 1;
    hasMore = /点击加载更多/.test(next.text);
    // 点了但没新消息 → 说明到底了或按钮是假的，停（不拿「点了几次」冒充「读了几页」）
    if (merged.length === before) break;
  }

  if (!merged.length && !/收件箱|发件人/.test(data.text)) {
    return {
      ok: false,
      reason: '收件箱页结构可能变了（既没有消息也没有「收件箱」字样）',
      text: data.text.slice(0, 300),
    };
  }
  return { ok: true, messages: merged, title: data.title, hasMore, pagesRead };
}
