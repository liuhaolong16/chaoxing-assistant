/**
 * 一次性探针（**只读**）：找出哪门课有讨论，并把真实渲染后的 DOM 抓下来做夹具。
 *
 * 为什么不猜 URL：本轮实测 `/mooc-ans/bbscircle/*` 与 `grouptopic/list` 全 404，
 * `/mooc-ans/visit/interaction` 是 JS 壳（11131 B，无 .listText）。
 * 所以**从课程首页 DOM 里找讨论入口**——这条路 `src/api/stats.mjs:41` 已经验证过。
 *
 * 用法：
 *   node scripts/find-discuss.mjs [--limit=5] [--headed]
 * 产物（都在 D:\DeepSeek\_tmp 下，不进仓库）：
 *   discuss-probe/<courseId>/list.html     渲染后的 .listText 外层 HTML
 *   discuss-probe/<courseId>/meta.json     标题/URL/条目数/正文前 800 字
 *   discuss-probe/report.json              每门课的结果汇总
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { listCourses } from '../src/api/courses.mjs';
import { loadCookies } from '../src/auth/cookies.mjs';
import { ChromeSession } from '../src/browser/cdp.mjs';
import { ENDPOINTS } from '../src/api/client.mjs';

const args = process.argv.slice(2);
const has = (f) => args.includes(`--${f}`);
const limitArg = args.find((a) => a.startsWith('--limit'));
const LIMIT = limitArg ? Number(limitArg.split('=')[1] || 5) : 5;
// 产物目录：不再写死某台机器的路径。优先 CXA_PROBE_DIR，其次系统临时目录下的子目录。
const OUT =
  process.env.CXA_PROBE_DIR || path.join(os.tmpdir(), 'cxstudy-discuss-probe');
fs.mkdirSync(OUT, { recursive: true });

const FIND_ENTRY = `(function () {
  var sels = ['a[href*="bbscircle"]', 'a[href*="discussion"]', 'a[href*="grouptopic"]'];
  for (var i = 0; i < sels.length; i++) {
    var a = document.querySelector(sels[i]);
    if (a && a.href) return a.href;
  }
  var links = [].slice.call(document.querySelectorAll('a'));
  for (var j = 0; j < links.length; j++) {
    if ((links[j].textContent || '').indexOf('讨论') >= 0 && links[j].href) return links[j].href;
  }
  // 兜底：把可能是「互动区」的链接都报出来，方便人工看路径
  return '';
})()`;

const GRAB = `JSON.stringify({
  title: document.title,
  url: location.href,
  hasListText: !!document.querySelector('.listText'),
  listHtml: (document.querySelector('.listText') || {}).outerHTML || '',
  itemCount: document.querySelectorAll('.listText li, .listText > div').length,
  // 诊断：哪些容器可能是讨论列表？把 class 含 list/topic/bbs 的元素都报出来（带子元素数）
  containers: [].slice.call(document.querySelectorAll('[class*=list], [class*=topic], [class*=bbs], [class*=discuss]'))
    .map(function (e) { return e.tagName.toLowerCase() + '.' + (e.className || '').toString().slice(0, 40) + '#' + (e.children ? e.children.length : 0); })
    .slice(0, 25),
  // 诊断：页面上有没有「还没有讨论 / 暂无」这类空态文案
  // 诊断：讨论内容常在**同源 iframe** 里（项目里 quiz-flow.mjs 就是这么进的）
  frames: [].slice.call(document.querySelectorAll('iframe')).map(function (f) {
    var d = null;
    try { d = f.contentDocument; } catch (e) {}
    var txt = d && d.body ? d.body.innerText.replace(/\s+/g, ' ') : '';
    return {
      src: (f.src || '').slice(0, 140),
      readable: !!d,
      len: txt.length,
      hasBbs: !!(d && d.querySelector('[class*=bbs], [class*=topic], [class*=list]')),
      text: txt.slice(0, 400)
    };
  }),
  emptyHint: (function () {
    var t = document.body ? document.body.innerText : '';
    var hits = ['还没有', '暂无', '没有更多', '空空如也', '快来发表', '第一个'];
    return hits.filter(function (k) { return t.indexOf(k) >= 0; });
  })(),
  bodyText: document.body ? document.body.innerText.replace(/\\s+/g, ' ').slice(0, 2000) : ''
})`;

fs.mkdirSync(OUT, { recursive: true });

const { authenticated, courses } = await listCourses();
if (!authenticated) {
  console.error('✖ 未登录（先跑 cxa auth login）');
  process.exit(2);
}
console.log(`课程总数 ${courses.length}，本次探前 ${Math.min(LIMIT, courses.length)} 门`);

const session = await ChromeSession.launch({ headless: !has('headed'), cookies: loadCookies() });
const report = [];
let hit = null;
try {
  for (const c of courses.slice(0, LIMIT)) {
    const home = `${ENDPOINTS.courseHome}?courseid=${c.courseId}&clazzid=${c.classId}&cpi=${c.personId || ''}&ut=s`;
    const row = { courseId: c.courseId, classId: c.classId, name: c.name, entry: '', itemCount: 0, note: '' };
    try {
      await session.goto(home, 9000);
      const entry = await session.evaluate(FIND_ENTRY);
      if (!entry) {
        row.note = '课程首页没找到讨论入口';
      } else {
        row.entry = entry;
        await session.goto(entry, 9000);
        const data = await session.evaluateJson(GRAB);
        row.itemCount = data?.itemCount || 0;
        row.hasListText = !!data?.hasListText;
        row.title = data?.title;
        row.listLen = (data?.listHtml || '').length;
        // **无条件存 HTML**：itemCount=0 可能是真空，也可能是选择器没匹配上。
        // 只有看见真实结构才知道是哪种——「假空」比「真空」危险得多。
        if (data?.listHtml) {
          const dir = path.join(OUT, String(c.courseId));
          fs.mkdirSync(dir, { recursive: true });
          fs.writeFileSync(path.join(dir, 'list.html'), data.listHtml, 'utf8');
          fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({ ...row, bodyText: data.bodyText, frames: data.frames, containers: data.containers, emptyHint: data.emptyHint }, null, 2), 'utf8');
        }
        if (row.itemCount > 0 && !hit) {
          hit = { ...row, dir: path.join(OUT, String(c.courseId)) };
          row.note = '★ 命中：条目已存 fixture';
        } else if (row.hasListText) {
          row.note = `有 .listText（${row.listLen} 字节）但 0 条目`;
        } else {
          row.note = '页面无 .listText';
        }
      }
    } catch (e) {
      row.note = `ERR ${String(e.message).slice(0, 60)}`;
    }
    report.push(row);
    console.log(`${row.itemCount > 0 ? '★' : '·'} ${String(c.name).slice(0, 18).padEnd(20)} 条目=${row.itemCount}  ${row.note}`);
    if (hit) break;
  }
} finally {
  await session.close();
}

fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify({ limit: LIMIT, hit, report }, null, 2), 'utf8');
console.log('');
if (hit) {
  console.log(`✓ 找到有讨论的课：${hit.name}（courseId=${hit.courseId} classId=${hit.classId}）`);
  console.log(`  HTML 已存：${hit.dir}\\list.html`);
  console.log(`  下一步：cxa discuss --cid ${hit.courseId} --clz ${hit.classId}`);
} else {
  console.log('✖ 这 ' + Math.min(LIMIT, courses.length) + ' 门课都没有讨论条目。');
  console.log('  按计划：命令照发（解析器 + 空态），并在 docs 里显形写「本机样本均无讨论，条目解析待真实数据」。');
}
