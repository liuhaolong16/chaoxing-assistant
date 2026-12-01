#!/usr/bin/env node
/**
 * 一次性验证：点「笔记」之后，主 iframe 里到底是什么内容。
 * 目的：判断「笔记 → activityList」是映射错了，还是这个页面真就复用小组活动列表。
 */
import { ChromeSession } from '../src/browser/cdp.mjs';
import { loadCookies } from '../src/auth/cookies.mjs';

const session = await ChromeSession.launch({ headless: true, cookies: loadCookies() });
try {
  await session.goto('https://i.chaoxing.com/base', 12000);

  // 记下点击前后每个菜单项的坐标，看看是不是有几项坐标相同（同坐标就会点进同一个东西）
  const menu = await session.evaluateJson(`JSON.stringify((function () {
    var out = [];
    var lis = document.querySelectorAll('.menu-list-ul > li, .menu-list-ul > a');
    for (var i = 0; i < lis.length; i++) {
      var r = lis[i].getBoundingClientRect();
      out.push({
        text: (lis[i].innerText || '').trim().slice(0, 10),
        x: Math.round(r.left + r.width / 2),
        y: Math.round(r.top + r.height / 2),
        w: Math.round(r.width),
        h: Math.round(r.height),
        visible: lis[i].offsetParent !== null
      });
    }
    return out;
  })())`);
  const rows = typeof menu === 'string' ? JSON.parse(menu) : menu;
  console.log('左侧菜单（坐标）');
  for (const r of rows) {
    console.log(`  ${String(r.text).padEnd(6)} x=${r.x} y=${r.y} ${r.w}x${r.h} visible=${r.visible}`);
  }

  // 找「笔记」点它
  const target = rows.find((r) => r.text === '笔记' && r.visible) || rows.find((r) => r.text.indexOf('笔记') >= 0);
  if (!target) {
    console.log('找不到「笔记」');
  } else {
    await session.clickAt(target.x, target.y);
    await new Promise((r) => setTimeout(r, 3000));
    const info = await session.evaluateJson(`JSON.stringify((function () {
      var f = null, w = -1;
      var fs = document.querySelectorAll('iframe');
      for (var i = 0; i < fs.length; i++) {
        var r = fs[i].getBoundingClientRect();
        if (r.width > w) { w = r.width; f = fs[i]; }
      }
      var d = null;
      try { d = f.contentDocument; } catch (e) {}
      return {
        src: f ? (f.src || '').split('?')[0] : '',
        title: d ? (d.title || '') : '（跨域读不到）',
        text: d ? (d.body.innerText || '').replace(/\\s+/g, ' ').slice(0, 300) : ''
      };
    })())`);
    const d = typeof info === 'string' ? JSON.parse(info) : info;
    console.log('\n点「笔记」后：');
    console.log('  iframe:', d.src);
    console.log('  标题  :', d.title);
    console.log('  正文  :', d.text);
  }
} finally {
  await session.close();
}
