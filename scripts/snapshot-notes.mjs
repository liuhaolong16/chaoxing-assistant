#!/usr/bin/env node
/**
 * 抓一份「笔记动态页」的真实 HTML 当夹具（脱敏后落盘）。
 *
 * 页面：点个人空间「笔记」后主 iframe 指向 groupyd2.chaoxing.com/pc/activity/activityList，
 * 标题「动态」，里面是「写笔记 / 我的 / 笔记本 / 公开笔记」+ 条目流。
 *
 * 用法：node scripts/snapshot-notes.mjs
 * 产物：test/fixtures/notes-feed.html（已把真实姓名替换成 张三/李四）
 */
import fs from 'node:fs';
import path from 'node:path';
import { ChromeSession } from '../src/browser/cdp.mjs';
import { loadCookies } from '../src/auth/cookies.mjs';

const session = await ChromeSession.launch({ headless: true, cookies: loadCookies() });
try {
  await session.goto('https://i.chaoxing.com/base', 12000);
  const menu = await session.evaluateJson(`JSON.stringify((function () {
    var lis = document.querySelectorAll('.menu-list-ul > li, .menu-list-ul > a');
    for (var i = 0; i < lis.length; i++) {
      if ((lis[i].innerText || '').trim() !== '笔记') continue;
      var r = lis[i].getBoundingClientRect();
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
    }
    return null;
  })())`);
  const pos = typeof menu === 'string' ? JSON.parse(menu) : menu;
  if (!pos) throw new Error('找不到「笔记」菜单项');
  await session.clickAt(pos.x, pos.y);
  await new Promise((r) => setTimeout(r, 4000));

  const html = await session.evaluateJson(`JSON.stringify((function () {
    var f = null, w = -1;
    var fs = document.querySelectorAll('iframe');
    for (var i = 0; i < fs.length; i++) {
      var r = fs[i].getBoundingClientRect();
      if (r.width > w) { w = r.width; f = fs[i]; }
    }
    if (!f) return null;
    var d = null;
    try { d = f.contentDocument; } catch (e) { return null; }
    return d ? d.documentElement.outerHTML : null;
  })())`);
  // 三种可能：已解析对象 / JSON 字符串 / 直接就是 HTML 文本
  const looksLikeHtml = (x) => typeof x === 'string' && /^\s*</.test(x);
  let raw = html;
  if (looksLikeHtml(html)) raw = html;
  else if (typeof html === 'string') raw = JSON.parse(html);
  if (!raw) throw new Error('读不到 iframe HTML（可能跨域）');

  // 脱敏：把页面里出现的真实姓名换成占位（夹具要证明脱干净）
  let out = raw;
  const nameHits = [];
  // 要脱敏的人名由调用方给（--names a,b），不在脚本里写死任何真名
  const NAMES = (process.env.CXA_REDACT_NAMES || process.argv[3] || '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
  for (const n of NAMES) {
    if (out.includes(n)) {
      nameHits.push(n);
      out = out.split(n).join('某同学');
    }
  }

  const dir = path.join(process.cwd(), 'test', 'fixtures');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'notes-feed.html');
  fs.writeFileSync(file, out, 'utf8');

  // 脱敏断言：替换过的名字一个都不许再出现
  const leaked = NAMES.filter((n) => fs.readFileSync(file, 'utf8').includes(n));
  console.log(`已写 ${file}（${(out.length / 1024).toFixed(1)} KB）`);
  console.log(`脱敏替换：${nameHits.join(' / ') || '（页面里没有已知姓名）'}`);
  console.log(leaked.length ? `✗ 仍有未脱敏姓名：${leaked.join(',')}` : '✓ 脱敏断言通过：已知姓名 0 处');
  if (leaked.length) process.exitCode = 1;
} finally {
  await session.close();
}
