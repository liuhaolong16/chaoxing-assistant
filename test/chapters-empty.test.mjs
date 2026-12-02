import test from 'node:test';
import assert from 'node:assert/strict';
import { diagnoseEmpty } from '../src/api/chapters.mjs';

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
