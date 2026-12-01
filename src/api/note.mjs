/**
 * 笔记动态页解析（只读）。
 *
 * 页面来源：个人空间点「笔记」后，主 iframe 指向
 *   https://groupyd2.chaoxing.com/pc/activity/activityList
 * 标题「动态」，含「写笔记 / 我的 / 笔记本 / 公开笔记」+ 条目流。
 *
 * 解析方式：按条目容器 `<li class="dataBody_td dataBodyItem"` 切块，再逐块取字段。
 * **不手写理想 HTML**：所有断言都跑在 test/fixtures/notes-feed.html（真实页面脱敏后）上。
 */

/** 条目容器的起始标记（真实页面里是两个 class 连写） */
const ITEM_START = /<li class="dataBody_td dataBody_item"[^>]*>/g;

/** 取块内第一个匹配的文本，去标签、压空白；取不到返回 '' */
function textOf(block, re) {
  const m = re.exec(block);
  if (!m) return '';
  return String(m[1])
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 取属性值 */
function attrOf(tagText, name) {
  const m = new RegExp(`${name}="([^"]*)"`).exec(tagText);
  return m ? m[1] : '';
}

/**
 * 解析笔记动态页 HTML。
 * 返回 { ok, total, notes:[{uuid,type,title,excerpt,author,notebook,createdAt,url}] }
 * 解析失败（空串 / 没有容器）返回 ok:false + reason，**不返回空数组冒充「没有笔记」**。
 */
export function parseNotesFeed(html) {
  if (typeof html !== 'string' || !html.trim()) {
    return { ok: false, reason: '空页面（可能没登录或页面没加载完）', notes: [] };
  }

  const starts = [...html.matchAll(ITEM_START)].map((m) => m.index);
  if (!starts.length) {
    return { ok: false, reason: '页面上没有笔记条目容器（选择器变了，或这一页确实没有笔记）', notes: [] };
  }

  const notes = [];
  for (let i = 0; i < starts.length; i += 1) {
    const from = starts[i];
    const to = i + 1 < starts.length ? starts[i + 1] : html.length;
    const block = html.slice(from, to);
    const openTag = block.slice(0, block.indexOf('>') + 1);

    const uuid = attrOf(openTag, 'uuid');
    const type = attrOf(openTag, 'type') || 'note';
    const createdMs = Number(attrOf(openTag, 'data-createtime')) || 0;

    const title = textOf(block, /class="li_title_text"[^>]*>([\s\S]*?)<\/span>/);
    const excerpt = textOf(block, /class="li_content"[^>]*>([\s\S]*?)<\/div>/);
    const author =
      textOf(block, /class="li_author"[^>]*>([\s\S]*?)<\/div>/) ||
      textOf(block, /class="copyNoteText"[^>]*>([\s\S]*?)<\/div>/);
    const notebook = textOf(block, /class="itemFolderName"[^>]*>([\s\S]*?)<\/a>/);
    // 条目链接在 .li_link 上；块里第一个 href 是「笔记本文件夹」，别取错
    const liLink = /class="li_link"[^>]*href="([^"]+)"/.exec(block);
    const href = liLink ? liLink[1] : '';

    // uuid 是去重键；没有 uuid 的块多半不是笔记（占位/广告），跳过
    if (!uuid) continue;
    // 页面里还塞了 <script type="text/template"> 的模板块，标题/摘要里带 {{data.x}}
    // 实测夹具里有两块，不过滤会把「模板」当成笔记报给用户
    if (/\{\{/.test(title + excerpt + author + notebook)) continue;

    notes.push({
      uuid,
      type,
      title,
      excerpt,
      author,
      notebook,
      createdAt: createdMs ? new Date(createdMs).toISOString() : '',
      url: href || `https://noteyd.chaoxing.com/pc/${uuid}`,
    });
  }

  if (!notes.length) {
    return { ok: false, reason: '找到条目容器但没有一条带 uuid（页面结构可能变了）', notes: [] };
  }
  return { ok: true, total: notes.length, notes };
}


/** 个人空间入口（点「笔记」后主 iframe 会切到动态页） */
export const SPACE_URL = 'https://i.chaoxing.com/base';

/**
 * 真去抓一次笔记动态页，返回 parseNotesFeed 的结果。
 *
 * 为什么要走浏览器：那个页面是 JS 渲染的，左侧导航点了只换 iframe，
 * 而且**只认真实鼠标事件**（DOM .click() 无效，实测过）。
 *
 * @param {object} session ChromeSession 实例（调用方负责 launch/close）
 */
export async function fetchNotesFeed(session, { waitMs = 12000, afterClickMs = 3500 } = {}) {
  await session.goto(SPACE_URL, waitMs);

  const pos = await session.evaluateJson(`JSON.stringify((function () {
    var lis = document.querySelectorAll('.menu-list-ul > li, .menu-list-ul > a');
    for (var i = 0; i < lis.length; i++) {
      if ((lis[i].innerText || '').trim() !== '笔记') continue;
      var r = lis[i].getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0 || lis[i].offsetParent === null) continue;
      return { ok: true, x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }
    return { ok: false };
  })())`);
  const p1 = typeof pos === 'string' ? JSON.parse(pos) : pos;
  if (!p1 || !p1.ok) {
    return { ok: false, reason: '个人空间里找不到「笔记」菜单（可能没登录，或导航结构变了）', notes: [] };
  }

  if (typeof session.clickAt !== 'function') {
    return { ok: false, reason: '当前 CDP 会话没有 clickAt（旧版本），无法点开笔记页', notes: [] };
  }
  await session.clickAt(p1.x, p1.y);
  await new Promise((r) => setTimeout(r, afterClickMs));

  const html = await session.evaluateJson(`JSON.stringify((function () {
    var best = null, w = -1;
    var fs = document.querySelectorAll('iframe');
    for (var i = 0; i < fs.length; i++) {
      var r = fs[i].getBoundingClientRect();
      if (r.width > w) { w = r.width; best = fs[i]; }
    }
    if (!best) return null;
    var d = null;
    try { d = best.contentDocument; } catch (e) { return null; }
    return d ? d.documentElement.outerHTML : null;
  })())`);

  let raw = html;
  if (typeof html === 'string' && /^\s*</.test(html)) raw = html;
  else if (typeof html === 'string') raw = JSON.parse(html);

  if (!raw || typeof raw !== 'string') {
    return { ok: false, reason: '读不到笔记页 iframe 的 HTML（跨域，或页面还没加载完）', notes: [] };
  }

  const parsed = parseNotesFeed(raw);
  parsed.sourceUrl = 'https://groupyd2.chaoxing.com/pc/activity/activityList';
  return parsed;
}
