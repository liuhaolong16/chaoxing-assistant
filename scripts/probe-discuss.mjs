/**
 * 探针：课程首页里「讨论 / 分组任务 / 课程评价」等入口的 URL 形态。
 *
 * 用法：node scripts/probe-discuss.mjs <courseId> <classId> <personId>
 *
 * 为什么保留：讨论区长期是 P2（列表 JS 异步渲染，bodyText 抓不到）。
 * 这个脚本先把入口 URL 抓出来，后续才能判断能不能绕开列表页直接打接口。
 */
import { ChromeSession } from '../src/browser/cdp.mjs';
import { loadCookies } from '../src/auth/cookies.mjs';

const [courseId, classId, personId] = process.argv.slice(2);
if (!courseId || !classId) {
  console.error('用法: node scripts/probe-discuss.mjs <courseId> <classId> <personId>');
  process.exit(1);
}

const session = await ChromeSession.launch({ headless: true, cookies: loadCookies() });
try {
  const home = `https://mooc1.chaoxing.com/visit/stucoursemiddle?courseid=${courseId}&clazzid=${classId}&cpi=${personId || ''}&ut=s`;
  await session.goto(home, 9000);
  const out = await session.evaluateJson(`JSON.stringify((function () {
    var arr = [];
    var as = document.querySelectorAll('a, button, li[onclick]');
    var seen = {};
    for (var i = 0; i < as.length; i++) {
      var el = as[i];
      var t = (el.innerText || '').trim().replace(/\\s+/g, ' ').slice(0, 20);
      var d = el.getAttribute('data') || '';
      var h = el.getAttribute('href') || '';
      var oc = el.getAttribute('onclick') || '';
      var key = t + '|' + d.slice(0, 60) + '|' + h.slice(0, 60);
      if (!t || seen[key]) continue;
      seen[key] = 1;
      if (d || h.indexOf('bbs') >= 0 || h.indexOf('discussion') >= 0 ||
          oc.indexOf('bbs') >= 0 || t.indexOf('讨论') >= 0 || t.indexOf('分组') >= 0 || t.indexOf('评价') >= 0) {
        arr.push({ t: t, data: d.slice(0, 200), href: h.slice(0, 160), onclick: oc.slice(0, 120) });
      }
    }
    return arr;
  })())`);
  console.log(out);
} finally {
  await session.close();
}
