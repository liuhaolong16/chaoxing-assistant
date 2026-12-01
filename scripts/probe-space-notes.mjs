#!/usr/bin/env node
/**
 * 探针（只读）：个人空间点「笔记」后，内容在哪（URL / iframe / 列表选择器）。
 *
 * 为什么：上一版探针发现「课程/笔记/云盘/小组/通讯录」这些 tab 都是 JS 驱动的，
 * 没有 href 也没有 onclick —— 必须真点一下才知道内容从哪儿来。
 *
 * 用法：node scripts/probe-space-notes.mjs [笔记|通讯录|小组]
 */
import { ChromeSession } from '../src/browser/cdp.mjs';
import { loadCookies } from '../src/auth/cookies.mjs';

const tabText = process.argv[2] || '笔记';

const session = await ChromeSession.launch({ headless: true, cookies: loadCookies() });
try {
  await session.goto('https://i.chaoxing.com/base', 12000);

  // 点那个 tab（按 innerText 精确匹配，找不到就按包含匹配）
  const clicked = await session.evaluateJson(`JSON.stringify((function () {
    var want = ${JSON.stringify(tabText)};
    var nodes = document.querySelectorAll('a, li, span, div');
    var exact = null, loose = null;
    for (var i = 0; i < nodes.length; i++) {
      var t = (nodes[i].innerText || '').trim();
      if (t === want && !exact) exact = nodes[i];
      else if (!loose && t.indexOf(want) >= 0 && t.length <= want.length + 4) loose = nodes[i];
    }
    var el = exact || loose;
    // <li> 只是外壳，真实的 click 处理常挂在里层 <a>/<span>；往内找一层更深的可点元素
    var innerMost = el;
    for (var d = 0; d < 3 && innerMost; d++) {
      var c = innerMost.querySelector("a, span, i");
      if (!c) break;
      innerMost = c;
    }
    if (innerMost) el = innerMost;
    if (!el) return { ok: false };
    el.click();
    return { ok: true, tag: el.tagName, text: (el.innerText || '').trim() };
  })())`);
  const c = typeof clicked === 'string' ? JSON.parse(clicked) : clicked;
  if (!c.ok) {
    console.log(`没找到「${tabText}」这个 tab`);
    process.exit(1);
  }
  console.log(`已点「${c.text}」（${c.tag}）`);
  await new Promise((r) => setTimeout(r, 4000));

  const info = await session.evaluateJson(`JSON.stringify((function () {
    var out = { url: location.href, iframes: [], lists: [], sample: '' };
    var fs = document.querySelectorAll('iframe');
    for (var i = 0; i < fs.length; i++) out.iframes.push((fs[i].src || '').slice(0, 200));
    // 猜列表容器：出现 >=2 个同结构子节点的容器
    var cands = document.querySelectorAll('ul, .note-list, .list, .content, .item-list');
    for (var j = 0; j < cands.length && out.lists.length < 6; j++) {
      var n = cands[j].children.length;
      if (n >= 2) out.lists.push({
        tag: cands[j].tagName,
        cls: (cands[j].className || '').toString().slice(0, 80),
        children: n,
        head: (cands[j].children[0].innerText || '').replace(/\\s+/g, ' ').slice(0, 120)
      });
    }
    out.sample = (document.body.innerText || '').replace(/\\s+/g, ' ').slice(0, 800);
    return out;
  })())`);
  const d = typeof info === 'string' ? JSON.parse(info) : info;
  console.log('URL:', d.url);
  console.log('\n--- iframe ---');
  d.iframes.forEach((x) => console.log('  ' + x));
  console.log('\n--- 候选列表容器 ---');
  d.lists.forEach((l) => console.log(`  ${l.tag}.${l.cls} children=${l.children} head=${l.head}`));
  console.log('\n--- 正文前 800 字 ---');
  console.log('  ' + d.sample);
} finally {
  await session.close();
}
