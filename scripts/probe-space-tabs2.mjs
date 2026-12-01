#!/usr/bin/env node
/**
 * 探针（只读）：个人空间每个 tab 用**真实鼠标点击**之后，主区域 iframe 指向哪个 URL。
 *
 * 与 probe-space-tabs.mjs 的区别：那个用 DOM .click()，对这套 JS 导航无效（实测 10 个 tab 全同）。
 * 这个走 CDP Input.dispatchMouseEvent（clickAt），拿到元素中心坐标再点。
 *
 * 用法：node scripts/probe-space-tabs2.mjs
 */
import { ChromeSession } from '../src/browser/cdp.mjs';
import { loadCookies } from '../src/auth/cookies.mjs';

const TABS = ['我的课表', '课程', '评价问卷', '笔记', '云盘', '消息', '小组', '常用', '通讯录', '收件箱'];

const session = await ChromeSession.launch({ headless: true, cookies: loadCookies() });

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

/** 找到某个 tab 的中心坐标（不点，只定位） */
async function locateTab(label) {
  const raw = await session.evaluateJson(`JSON.stringify((function () {
    var want = ${JSON.stringify(label)};
    // 只认左侧菜单里**可见**的 li：页面里还有隐藏的同名节点，
    // 之前「笔记」就匹配到了小组的活动列表，导致整条映射串位。
    var menus = document.querySelectorAll('.menu-list-ul > li, .menu-list-ul > a');
    for (var i = 0; i < menus.length; i++) {
      if ((menus[i].innerText || '').trim() !== want) continue;
      var r = menus[i].getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      if (menus[i].offsetParent === null) continue;
      return { ok: true, x: r.left + r.width / 2, y: r.top + r.height / 2, tag: menus[i].tagName };
    }
    return { ok: false };
  })())`);
  return typeof raw === 'string' ? JSON.parse(raw) : raw;
}

try {
  await session.goto('https://i.chaoxing.com/base', 14000);
  const rows = [];
  for (const label of TABS) {
    // 每次点击前回到 /base 重新定位：连续点击后页面可能弹遮罩/焦点被抢，
    // 上一版就是因此让后 4 个 tab 全落到同一个 iframe。
    await session.goto('https://i.chaoxing.com/base', 9000);
    const pos = await locateTab(label);
    if (!pos.ok) {
      rows.push({ label, ok: false });
      continue;
    }
    await session.clickAt(pos.x, pos.y);
    await new Promise((r) => setTimeout(r, 2500));
    const f = await mainIframe();
    rows.push({ label, ok: true, src: (f.src || '').split('?')[0] });
  }

  console.log('tab  →  点击后主 iframe');
  console.log('-'.repeat(78));
  const seen = new Set();
  for (const r of rows) {
    if (!r.ok) {
      console.log(`${r.label.padEnd(6)}  （定位不到）`);
      continue;
    }
    console.log(`${r.label.padEnd(6)}  ${r.src || '（没有 iframe）'}`);
    seen.add(r.src);
  }
  console.log('');
  console.log(`不同的 iframe 地址数：${seen.size} / ${rows.filter((r) => r.ok).length}`);
  if (seen.size <= 1) {
    console.log('✗ 仍然全都一样 —— 真实鼠标点击也没能切换，需要抓 XHR。');
    process.exitCode = 1;
  } else {
    console.log('✓ 各 tab 指向不同地址，这张映射表可以用于实现读取。');
  }
} finally {
  await session.close();
}
