#!/usr/bin/env node
/**
 * 探针（只读）：课程页有哪些 tab / 入口。
 *
 * 目的：找「成绩 / 统计 / 考试 / 讨论 / 作业 / 证书」这些还没覆盖能力的真实入口。
 * 只打开 studentcourse 页、抓 DOM 里的链接与 tab 文本，**不点击、不额外发业务请求**。
 *
 * 用法：
 *   node scripts/probe-course-tabs.mjs <courseId> <classId> <personId>
 * 输出：stdout 打印 JSON（tabs / links / title），同时写
 *   .probe/course-tabs-<courseId>.json
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { ChromeSession } from '../src/browser/cdp.mjs';
import { loadCookies } from '../src/auth/cookies.mjs';
import { ENDPOINTS } from '../src/api/client.mjs';

const [courseId, classId, personId] = process.argv.slice(2);
if (!courseId || !classId) {
  console.error('USAGE: node scripts/probe-course-tabs.mjs <courseId> <classId> <personId>');
  process.exit(2);
}

const session = await ChromeSession.launch({ headless: true, cookies: loadCookies() });
try {
  const home = process.argv.includes('--home');
  const url = home
    ? `${ENDPOINTS.courseHome}?courseid=${courseId}&clazzid=${classId}&cpi=${personId || ''}&ut=s`
    : `${ENDPOINTS.chapterList}?courseid=${courseId}&clazzid=${classId}&cpi=${personId || ''}&ut=s`;
  console.error('OPEN(' + (home ? 'home' : 'chapters') + ') ' + url);
  await session.goto(url, home ? 9000 : 7000);

  const data = await session.evaluateJson(`JSON.stringify({
    title: document.title,
    href: location.href,
    readyState: document.readyState,
    bodyText: document.body ? document.body.innerText.replace(/\\s+/g, ' ').slice(0, 400) : '(no body)',
    tabs: [...document.querySelectorAll('.nav-tabs li, .tab-item, [role=tab], .course-tab')].map(e => (e.innerText || '').replace(/\\s+/g, ' ').trim()).filter(Boolean).slice(0, 40),
    links: [...document.querySelectorAll('a[href]')].map(e => ({
      text: (e.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 40),
      href: e.href
    })).filter(x => /成绩|统计|考试|讨论|作业|排行|证书|进度|资料|评分/.test(x.text) ||
      /statistic|score|grade|exam|discuss|work|rank|certificate/i.test(x.href)).slice(0, 100)
  })`);

  const outDir = path.join(process.cwd(), '.probe');
  mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, 'course-tabs-' + courseId + '.json');
  writeFileSync(outPath, JSON.stringify(data, null, 2) + '\n', 'utf8');
  console.error('SAVED ' + outPath);
  console.log(JSON.stringify(data, null, 2));
} finally {
  await session.close();
}
