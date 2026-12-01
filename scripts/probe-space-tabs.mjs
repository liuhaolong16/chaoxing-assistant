#!/usr/bin/env node
/**
 * 探针（只读）：个人空间每个 tab 点开之后，内容 iframe 指向哪个 URL。
 *
 * 背景：`i.chaoxing.com/base` 的左侧导航（我的课表 / 课程 / 笔记 / 云盘 / 小组 / 通讯录 / 收件箱 …）
 * 都是 JS 驱动，点一下只是**换主区域 iframe 的 src**，页面 URL 不变。
 * 所以「笔记 / 通讯录 / 小组」要读，就得先知道各自 iframe 的地址。
 *
 * 用法：node scripts/probe-space-tabs.mjs
 */
import { ChromeSession } from '../src/browser/cdp.mjs';
import { loadCookies } from '../src/auth/cookies.mjs';

const TABS = ['我的课表', '课程', '评价问卷', '笔记', '云盘', '消息', '小组', '常用', '通讯录', '收件箱'];

const session = await ChromeSession.launch({ headless: true, cookies: loadCookies() });

/** 读出主区域 iframe 的 src（取最宽的那个，避开小挂件） */
async function mainIframe() {
  const raw = await session.evaluateJson(`JSON.stringify((function () {
    var best = '', bestW = -1;
    var fs = document.querySelectorAll('iframe');
    for (var i = 0; i < fs.length; i++) {
      var r = fs[i].getBoundingClientRect();
      if (r.width > bestW) { bestW = r.width; best = fs[i].src || ''; }
    }
    return { src: best, width: Math.round(bestW) };
  })())`);
  return typeof raw === 'string' ? JSON.parse(raw) : raw;
}

try {
  await session.goto('https://i.chaoxing.com/base', 12000);
  const rows = [];
  for (const label of TABS) {
    const clicked = await session.evaluateJson(`JSON.stringify((function () {
      var want = ${JSON.stringify(label)};
      var nodes = document.querySelectorAll('.menu-list-ul li, .menu-list-ul a, li, a');
      for (var i = 0; i < nodes.length; i++) {
        if ((nodes[i].innerText || '').trim() === want) {
          var target = nodes[i].tagName === 'LI' ? (nodes[i].querySelector('a') || nodes[i]) : nodes[i];
          target.click();
          return { ok: true, tag: target.tagName };
        }
      }
      return { ok: false };
    })())`);
    const c = typeof clicked === 'string' ? JSON.parse(clicked) : clicked;
    if (!c.ok) {
      rows.push({ label, ok: false });
      continue;
    }
    await new Promise((r) => setTimeout(r, 2500));
    const f = await mainIframe();
    rows.push({ label, ok: true, src: f.src, width: f.width });
  }

  console.log('tab  →  iframe 地址');
  console.log('-'.repeat(70));
  for (const r of rows) {
    if (!r.ok) {
      console.log(`${r.label.padEnd(6)}  （页面上找不到这个 tab）`);
      continue;
    }
    const src = r.src ? r.src.split('?')[0] : '（没有 iframe）';
    console.log(`${r.label.padEnd(6)}  ${src}`);
  }
} finally {
  await session.close();
}
