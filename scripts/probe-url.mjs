#!/usr/bin/env node
/**
 * 通用只读探针：打开一个 URL，抓 title / body 文本 / 表格 / 前 30 个链接。
 * 用途：探一个还没覆盖的页面（成绩 / 讨论 / 统计），先看真实结构再决定实现。
 *
 * 用法：node scripts/probe-url.mjs <url> [waitMs]
 */
import { ChromeSession } from '../src/browser/cdp.mjs';
import { loadCookies } from '../src/auth/cookies.mjs';

const url = process.argv[2];
if (!url) {
  console.error('USAGE: node scripts/probe-url.mjs <url> [waitMs]');
  process.exit(2);
}
const waitMs = Number(process.argv[3]) || 8000;
const wantHtml = process.argv.includes('--html');

const session = await ChromeSession.launch({ headless: true, cookies: loadCookies() });
try {
  console.error('OPEN ' + url);
  await session.goto(url, waitMs);

  if (wantHtml) {
    const html = await session.evaluate(`(function () {
      var nodes = document.querySelectorAll('*');
      for (var i = 0; i < nodes.length; i++) {
        var el = nodes[i];
        if (el.children.length === 0 && (el.textContent || '').indexOf('进行中') >= 0) {
          var p = el.parentElement;
          var root = p && p.parentElement ? p.parentElement : el;
          return root.outerHTML.slice(0, 12000);
        }
      }
      var w = document.querySelector('.wid1100') || document.querySelector('#content') || document.querySelector('.content');
      if (w) return w.outerHTML.slice(0, 15000);
      return (document.body ? document.body.outerHTML : '').slice(0, 15000);
    })()`);
    console.log(typeof html === 'string' ? html : JSON.stringify(html));
    process.exit(0);
  }

  const data = await session.evaluateJson(`JSON.stringify({
    title: document.title,
    href: location.href,
    readyState: document.readyState,
    bodyText: document.body ? document.body.innerText.replace(/\\s+/g, ' ').slice(0, 3000) : '(no body)',
    tables: [...document.querySelectorAll('table')].slice(0, 3).map(t => (t.innerText || '').replace(/\\s+/g, ' ').slice(0, 500)),
    links: [...document.querySelectorAll('a[href]')].slice(0, 30).map(e => ({
      text: (e.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 40),
      href: e.href
    }))
  })`);

  console.log(JSON.stringify(data, null, 2));
} finally {
  await session.close();
}
