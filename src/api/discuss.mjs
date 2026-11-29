/**
 * 课程讨论区（**只读**）。
 *
 * ## 2026-11-30 实测结论（推翻了旧判断）
 *   - `/mooc-ans/bbscircle/*`、`grouptopic/list` 全 404
 *   - `/mooc-ans/visit/interaction` 返回 200 但只是 **JS 壳**（11131 B，无条目）
 *   - 页面里的 `.listText` **不是讨论列表**，是一个 `<textarea name="content">` 发帖框（67 B 空）
 *   - 讨论内容在 **同源 iframe** 里（`iframe` 可直接 `contentDocument`，项目里 quiz-flow.mjs 也是这么进的）
 *   - **本机 4 门课实跑：讨论页能正常打开（有「回复我的 / 我的话题 / 全部话题 / 添加图片」工具栏），
 *     但列表区为空 —— 是**真·没有帖子**，不是解析失败。
 *
 * ## 所以这个模块负责什么
 *   1. 从课程首页找到讨论入口（不猜路径 —— 与 `stats.mjs:41` 同一套路）
 *   2. 判断讨论页**是否真的加载成功**
 *   3. 区分三种结果：
 *      - `ok:true, empty:true`  —— 加载正常、确实 0 条
 *      - `ok:true, empty:false, unparsed` —— 有内容但结构未验证（缺真实样本时**不猜字段**）
 *      - `ok:false` —— 没进去 / 页面结构变了
 *
 * ## 为什么不解析条目字段
 *   手头**没有一条真实的讨论条目样本**。在这种前提下写 `author/replyCount/time` 正则，
 *   等价于「照着我编的结构匹配」——AGENTS.md 明确禁止（夹具必须来自真实响应）。
 *   等拿到真实条目再补字段；现在只保证「不崩、不假空、不说假话」。
 */

/** 讨论页「加载成功」的标志：工具栏出现 */
const READY_MARKERS = ['全部话题', '回复我的', '我的话题'];
/** 条目区的收尾标志（工具栏尾部的发帖控件） */
const TAIL_MARKERS = ['添加图片', '添加附件', '添加录音'];

/**
 * 解析讨论页**正文文本**（`document.body.innerText`）。
 * @param {string} rawText
 * @returns {{ok:boolean, empty?:boolean, items?:Array, unparsed?:string, reason?:string, sample?:string, note?:string}}
 */
export function parseDiscussText(rawText) {
  const text = String(rawText || '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!text) {
    return { ok: false, reason: '讨论页正文为空（可能没进去，或被登录墙拦了）' };
  }

  if (!READY_MARKERS.some((m) => text.includes(m))) {
    return {
      ok: false,
      reason: '讨论页没出现「全部话题/我的话题」——页面结构可能变了',
      sample: text.slice(0, 200),
    };
  }

  // 条目区 = 「全部话题」之后、「添加图片」之前
  const startIdx = text.indexOf('全部话题');
  let body = startIdx >= 0 ? text.slice(startIdx + '全部话题'.length) : '';
  for (const t of TAIL_MARKERS) {
    const i = body.indexOf(t);
    if (i >= 0) {
      body = body.slice(0, i);
      break;
    }
  }
  body = body.replace(/^(取消|确定|\s)+/, '').trim();

  if (!body) {
    return {
      ok: true,
      empty: true,
      items: [],
      note: '这门课还没有讨论（讨论页加载正常，条目区为空）',
    };
  }

  // 有内容但结构未验证：**不猜字段**，把原文交出去
  return {
    ok: true,
    empty: false,
    items: [],
    unparsed: body.slice(0, 800),
    note: '条目区有内容，但条目结构还没有真实样本可对照——已把原文返回，未猜解字段',
  };
}

/** 在课程首页里找讨论入口（不猜 URL） */
const FIND_ENTRY = `(function () {
  var sels = ['a[href*="bbscircle"]', 'a[href*="discussion"]', 'a[href*="grouptopic"]'];
  for (var i = 0; i < sels.length; i++) {
    var a = document.querySelector(sels[i]);
    if (a && a.href) return a.href;
  }
  var links = [].slice.call(document.querySelectorAll('a'));
  for (var j = 0; j < links.length; j++) {
    if ((links[j].textContent || '').indexOf('讨论') >= 0 && links[j].href) return links[j].href;
  }
  return '';
})()`;

/**
 * 打开课程 → 找讨论入口 → 读讨论页正文 → 解析。
 * @returns {Promise<{ok:boolean, reason?:string, entry?:string, title?:string, ...}>}
 */
export async function fetchDiscuss(session, { courseId, classId, personId, waitMs = 9000, courseHome }) {
  const home = `${courseHome}?courseid=${courseId}&clazzid=${classId}&cpi=${personId || ''}&ut=s`;
  await session.goto(home, waitMs);

  const entry = await session.evaluate(FIND_ENTRY);
  if (!entry) {
    return {
      ok: false,
      reason: '课程首页没有找到讨论入口（链接不含 bbscircle/discussion，也没有「讨论」链接）',
    };
  }

  await session.goto(entry, waitMs);
  const data = await session.evaluateJson(
    `JSON.stringify({
      title: document.title,
      text: document.body ? document.body.innerText : ''
    })`,
  );

  if (!data || typeof data.text !== 'string') {
    return { ok: false, entry, reason: '讨论页没有读到正文' };
  }

  const parsed = parseDiscussText(data.text);
  return { ...parsed, entry, title: data.title };
}
