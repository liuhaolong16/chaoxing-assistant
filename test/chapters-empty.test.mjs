import test from 'node:test';
import assert from 'node:assert/strict';
import { diagnoseEmpty, summarizeChapters } from '../src/api/chapters.mjs';

/**
 * 「0 个知识点」有两种，必须能区分：
 *   A. 这门课确实没有任务点
 *   B. 页面没打开 / 登录失效 / 结构变了，解析没命中
 *
 * 2026-12-02 外部评审实测：`cxa chapters` 对「专业外语」返回 count:0 且 ok:true，
 * 两种情况长得一模一样，AI 会把 0 当结论。diagnoseEmpty 就是那个「说清楚是哪一种」的地方。
 */
test('正文是空的 → 页面大概没打开', () => {
  const r = diagnoseEmpty({ bodyText: '   ', chapterTitle: '', title: '' });
  assert.match(r, /正文是空的|没打开/);
});

test('页面像登录页 → 指向 auth，而不是「这门课没内容」', () => {
  const r = diagnoseEmpty({ bodyText: '请登录后继续 学习通 passport 登录', title: '登录' });
  assert.match(r, /登录/);
  assert.match(r, /auth status|cxa setup/);
});

test('正文有内容但没有任何章节/任务点字样 → 疑似结构变了（要 --headed 留证）', () => {
  const r = diagnoseEmpty({ bodyText: '这是一段完全无关的公告正文，长度足够但没有任何关键标记'.repeat(3) });
  assert.match(r, /结构/);
  assert.match(r, /--headed/);
});

test('有进度信息但找不到章节链接 → 两种可能都要说（可能真没有，也可能结构变了）', () => {
  const r = diagnoseEmpty({ bodyText: '课程进度 已完成任务点 0/0 章节 任务点' });
  assert.match(r, /确实没有|没有任务点/);
  assert.match(r, /结构/);
});

test('返回的永远是非空人话（不能返回空串让上层当成「没问题」）', () => {
  for (const input of [{}, { bodyText: '' }, { bodyText: 'x' }, { bodyText: '1/2 任务点' }]) {
    const r = diagnoseEmpty(input);
    assert.equal(typeof r, 'string');
    assert.ok(r.trim().length > 8, `对 ${JSON.stringify(input)} 返回了过短的说明：${JSON.stringify(r)}`);
  }
});

/**
 * ok 的语义：这份数据能不能直接当结论用。
 * AGENTS.md 的契约是「解析失败返回 {ok:false, reason}」——
 * 多给一个 suspicious 字段**不算**显形（2026-12-02 第二次评审 P1 #2 点名）。
 */
test('summarizeChapters：有知识点 → ok:true', () => {
  const r = summarizeChapters({ chapters: [{ knowledgeId: '1', title: 'a' }], progress: { done: 1, total: 2 } });
  assert.equal(r.ok, true);
  assert.equal(r.count, 1);
  assert.equal(r.suspicious, undefined);
});

test('summarizeChapters：0 个但能说清为什么 → ok:true（真没任务点也算可用结论）', () => {
  const r = summarizeChapters({
    chapters: [],
    progress: { done: 0, total: 0 },
    reason: '页面有进度信息但找不到任何章节链接：这门课可能确实没有任务点；若不是，多半是页面结构变了',
  });
  assert.equal(r.ok, true);
  assert.equal(r.suspicious, true);
  assert.equal(r.reason.includes('没有任务点'), true);
});

test('summarizeChapters：0 个且说不清（正文空 / 登录页）→ ok:false + hint', () => {
  for (const reason of [
    '页面正文是空的：浏览器可能没打开这一页（先在 cxa chapters --headed 看一次）',
    '页面像是登录页：先跑 cxa auth status / cxa setup，再重试',
    '正文有 300 字但没有任何章节/任务点字样：可能课程页结构变了',
  ]) {
    const r = summarizeChapters({ chapters: [], reason });
    assert.equal(r.ok, false, `「${reason.slice(0, 12)}…」应判 ok:false`);
    assert.equal(r.suspicious, true);
    assert.ok(r.hint && r.hint.length > 5, 'ok:false 必须给下一步怎么查');
  }
});

