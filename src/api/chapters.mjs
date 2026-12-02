/**
 * 章节与知识点（必须走浏览器：页面内容由 JS 渲染，纯 HTTP 拿到的是空壳）。
 */
import { ENDPOINTS } from './client.mjs';
import { parseCards } from './job.mjs';

/** 解析「已完成任务点: 26/84」中的数字 */
export function parseProgress(text) {
  const match = String(text || '').match(/已完成任务点[:：]\s*(\d+)\s*\/\s*(\d+)/);
  if (!match) return null;
  return { done: Number(match[1]), total: Number(match[2]) };
}

/**
 * 取章节列表 + 知识点。
 * @param {import('../browser/cdp.mjs').ChromeSession} session
 */
export async function listChapters(session, { courseId, classId, personId, waitMs = 7000 }) {
  const url =
    `${ENDPOINTS.chapterList}?courseid=${courseId}&clazzid=${classId}&cpi=${personId}&ut=s`;
  await session.goto(url, waitMs);

  const data = await session.evaluateJson(`JSON.stringify({
    title: document.title,
    bodyText: document.body ? document.body.innerText.slice(0, 4000) : '',
    chapterTitle: (() => {
      const el = document.querySelector('.chapter_title, .chapterTitle, h1');
      return el ? el.innerText.trim().slice(0, 120) : '';
    })(),
    items: [...document.querySelectorAll('[onclick*="toOld"]')].map(el => {
      const onclick = el.getAttribute('onclick') || '';
      const m = onclick.match(/toOld\\(\\s*'?\\d+'?\\s*,\\s*'?(\\d+)'?/);
      return m ? {
        knowledgeId: m[1],
        title: (el.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 80),
        classes: String(el.className || '')
      } : null;
    }).filter(Boolean)
  })`);

  // 解析失败必须带 reason：否则上层看到 chapters=[] 会以为「这门课没有知识点」
  if (!data) return { progress: null, chapters: [], rawText: '', reason: '页面解析失败（evaluateJson 返回 null，可能页面没加载出来）' };
  const chapters = data.items || [];
  return {
    progress: parseProgress(data.bodyText),
    chapterTitle: data.chapterTitle,
    chapters,
    rawText: data.bodyText,
    // 0 个知识点时**必须说清是哪一种 0**（2026-12-02 外部评审指出：
    // 此前「这门课确实没有任务点」与「页面结构变了、解析没命中」都返回 count:0 + ok:true，无法区分）
    ...(chapters.length === 0 ? { reason: diagnoseEmpty(data) } : {}),
  };
}

/**
 * 把 listChapters 的结果折成**对外可用的结论**（CLI 与 MCP 共用，别再各拼一份）。
 *
 * `ok` 的语义：这份数据能不能直接当结论用。
 *  - 有知识点 → ok:true
 *  - 0 个知识点但**能说清为什么**（例如这门课确实没任务点）→ ok:true, count:0, reason 附上
 *  - 0 个知识点且**说不清**（页面空/像登录页/正文里没有章节字样）→ **ok:false**
 *    —— AGENTS.md 的契约就是这么写的：解析失败返回 {ok:false, reason}，
 *    多给一个 suspicious 字段不算显形（2026-12-02 第二次评审点名 P1）。
 */
export function summarizeChapters(data = {}) {
  const chapters = Array.isArray(data.chapters) ? data.chapters : [];
  const reason = data.reason || '';
  // 「说不清」的三种措辞来自 diagnoseEmpty 的前三个分支；「可能确实没有任务点」那个分支算能说清。
  // 注意：正则要对着 diagnoseEmpty 的真实输出写（第一版漏了「像是登录页」的「是」，导致登录页被当成 ok:true）——
  // 这类「措辞对不上」在本项目已出现过三次，改完必须用 probe 把四种输入都打一遍。
  const unknowable = chapters.length === 0 && /正文是空的|登录页|没有任何章节/.test(reason);
  return {
    ok: chapters.length > 0 || !unknowable,
    count: chapters.length,
    progress: data.progress || null,
    chapters,
    ...(chapters.length === 0 && reason ? { suspicious: true, reason } : {}),
    ...(unknowable ? { hint: '用 `cxa chapters --headed` 复现一次，或先确认登录态（cxa auth status）' } : {}),
  };
}

/**
 * 纯函数：为什么这一页一个知识点都没解析出来？
 *
 * 三态，而不是「空数组」：
 *  - 连进度文本都没有、正文又很短  → 大概率页面没打开（登录失效/被重定向）
 *  - 有进度文本（如「0/0」）但没有任何 toOld 链接 → 这课可能真没有任务点，也可能选择器失效
 *  - 有 toOld 链接但没被解析出来…… 这条在调用方已排除（chapters.length===0 才进来）
 *
 * 返回一句人话，让上层**显形**而不是静默当成「没有」。
 */
export function diagnoseEmpty(data = {}) {
  const body = String(data.bodyText || '');
  const title = String(data.title || data.chapterTitle || '');
  const hasProgressText = /\d+\s*\/\s*\d+|任务点|章节/.test(body);
  if (!body.trim()) return '页面正文是空的：浏览器可能没打开这一页（先在 cxa chapters --headed 看一次）';
  if (/登录|login|passport/i.test(title + body.slice(0, 200))) {
    return '页面像是登录页：先跑 cxa auth status / cxa setup，再重试';
  }
  if (!hasProgressText) {
    return `正文有 ${body.length} 字但没有任何章节/任务点字样：可能课程页结构变了，先 cxa chapters --headed --json 留证`;
  }
  return '页面有进度信息但找不到任何章节链接：这门课可能确实没有任务点；若不是，多半是页面结构变了（用 --headed 复现）';
}

/**
 * 纯函数：跨课进度行 → 排序后的视图 + 汇总。
 *
 * 排序口径（按人的关注点，不是字母序）：**剩余任务点多的排前面** —— 那才是「最该去补的课」。
 * 读不到进度的课排在最后并单列；`total=0`（这门课没有任务点）与「读不到」是两件事，不能混。
 */
export function rankDash(rows) {
  const norm = (rows || []).map((r) => {
    const done = Number.isFinite(r.done) ? r.done : null;
    const total = Number.isFinite(r.total) ? r.total : null;
    const remaining = done === null || total === null ? null : Math.max(0, total - done);
    return { ...r, done, total, remaining };
  });

  const known = norm.filter((r) => r.remaining !== null);
  const unknown = norm.filter((r) => r.remaining === null);

  known.sort((a, b) => {
    if (b.remaining !== a.remaining) return b.remaining - a.remaining;
    if (b.total !== a.total) return b.total - a.total; // 剩余相同：总量大的在前
    return String(a.name || '').localeCompare(String(b.name || '')); // 再按名字，保证稳定
  });

  const summary = {
    courses: norm.length,
    scannedWithProgress: known.length,
    unknown: unknown.length,
    done: known.reduce((s, r) => s + r.done, 0),
    total: known.reduce((s, r) => s + r.total, 0),
    remaining: known.reduce((s, r) => s + r.remaining, 0),
    finished: known.filter((r) => r.total > 0 && r.remaining === 0).length,
    empty: known.filter((r) => r.total === 0).length,
  };
  summary.pct = summary.total ? Math.round((summary.done / summary.total) * 1000) / 10 : null;

  return { rows: [...known, ...unknown], summary };
}

/** 构造知识点内容页 URL（注意：这里**不需要** enc，enc 只在外层 studentstudy 链路里用） */
export function cardsUrl({ courseId, classId, personId, knowledgeId }) {
  return (
    `${ENDPOINTS.cards}?clazzid=${classId}&courseid=${courseId}` +
    `&knowledgeid=${knowledgeId}&num=0&ut=s&cpi=${personId}&mooc2=0`
  );
}

/**
 * 从当前已打开的 cards 页面读出任务点清单（含类型与 jtoken）。
 *
 * ## 为什么要这个
 *
 * `listChapters` 只给章节名，**不给任务点类型** —— 要分派「视频/文档/阅读/测验」，
 * 必须进 cards 页面读 `mArg`。而 `parseCards` 已经能把 `mArg` 解成结构化 jobs。
 *
 * ## 一次 goto，两条信息
 *
 * `play` 的循环里本来就要 `goto(cardsUrl)` 才能播视频；
 * 这里顺带把 HTML 取回来喂给 `parseCards`，**不额外增加一次页面访问**。
 *
 * @returns {Promise<{jobs:Array, meta:object|null, notOpen:boolean, reason?:string}>}
 */
export async function readJobs(session, { includePassed = false } = {}) {
  let html = '';
  try {
    html = await session.evaluate('document.documentElement.outerHTML');
  } catch (e) {
    return { jobs: [], meta: null, notOpen: false, reason: '取页面 HTML 失败: ' + e.message };
  }
  // 正常返回是字符串；防御一下万一 evaluate 返回了对象
  if (typeof html !== 'string') {
    return { jobs: [], meta: null, notOpen: false, reason: 'evaluate 未返回字符串' };
  }
  const parsed = parseCards(html, { includePassed });
  return { jobs: parsed.jobs || [], meta: parsed.meta || null, notOpen: !!parsed.notOpen, reason: parsed.reason };
}
