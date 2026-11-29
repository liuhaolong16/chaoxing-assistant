#!/usr/bin/env node
/**
 * 探针（只读）：课程首页里「作业/考试/分组任务/讨论/体验新版」按钮的 onclick 与 href。
 *
 * 用途：这些 tab 是 `javascript:;`，真入口藏在 onclick 里（跳 iframe/弹层/新页面）。
 * 找出来才能继续探「作业列表 / 考试成绩」。
 *
 * 用法：node scripts/probe-home-tabs.mjs <courseId> <classId> <personId>
 */
import { ChromeSession } from '../src/browser/cdp.mjs';
import { loadCookies } from '../src/auth/cookies.mjs';
import { ENDPOINTS } from '../src/api/client.mjs';

const [courseId, classId, personId] = process.argv.slice(2);
if (!courseId || !classId) {
  console.error('USAGE: node scripts/probe-home-tabs.mjs <courseId> <classId> <personId>');
  process.exit(2);
}

const session = await ChromeSession.launch({ headless: true, cookies: loadCookies() });
try {
  await session.goto(
    `${ENDPOINTS.courseHome}?courseid=${courseId}&clazzid=${classId}&cpi=${personId || ''}&ut=s`,
    9000,
  );
  const r = await session.evaluateJson(`JSON.stringify((function () {
    var want = ['作业', '考试', '分组任务(PBL)', '讨论', '体验新版'];
    var out = [];
    var nodes = document.querySelectorAll('[onclick]');
    for (var i = 0; i < nodes.length; i++) {
      var t = (nodes[i].innerText || '').replace(/\\s+/g, ' ').trim();
      if (want.indexOf(t) >= 0) {
        var p = nodes[i].parentElement;
        out.push({
          t: t,
          onclick: nodes[i].getAttribute('onclick') || '',
          href: nodes[i].href || '',
          parentHtml: p ? p.outerHTML.slice(0, 700) : '',
        });
      }
    }
    return out;
  })())`);
  console.log(JSON.stringify(r, null, 2));
} finally {
  await session.close();
}
