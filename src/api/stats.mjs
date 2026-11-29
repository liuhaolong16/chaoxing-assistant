/**
 * 课程进度统计（只读）。
 *
 * 真实结构（2026-11-29 探针）：
 *   课程首页 visit/stucoursemiddle → 顶部「统计」链接 →
 *   mooc1.chaoxing.com/mooc-ans/moocAnalysis/statistics-std?courseId=&classId=&enc=&openc=&cpi=
 * 正文含：学生总人数(N)、我的排名：N名、任务完成数：D/T、讨论数、章节学习次数、学习天数，以及全班排行表。
 *
 * 注意：这是**进度统计**，不是成绩/分数；分数看教师是否发布成绩（学生端入口可能没有）。
 * 拿不到统计链接或正文时不返回空对象，而是 ok:false + reason。
 */
import { ENDPOINTS } from './client.mjs';

/** 从统计页正文解析指标。缺字段一律 null，不猜 0。 */
export function parseStatsText(text) {
  const s = String(text || '');
  const one = (re) => {
    const m = s.match(re);
    return m ? Number(m[1]) : null;
  };
  const doneTotal = s.match(/任务完成数[：:]\s*(\d+)\s*\/\s*(\d+)/);
  return {
    totalStudents: one(/学生总人数\s*\((\d+)\)/),
    myRank: one(/我的排名[：:]\s*(\d+)\s*名?/),
    done: doneTotal ? Number(doneTotal[1]) : null,
    total: doneTotal ? Number(doneTotal[2]) : null,
    discussions: one(/讨论数[：:]\s*(\d+)/),
    studyTimes: one(/章节学习次数[：:]\s*(\d+)/),
    studyDays: one(/学习天数[：:]\s*(\d+)/),
  };
}

/**
 * 打开课程首页 → 找统计链接 → 打开统计页 → 解析。
 * @returns {Promise<{ok:boolean, reason?:string, totalStudents?, myRank?, done?, total?, discussions?, studyTimes?, studyDays?, title?}>}
 */
export async function fetchCourseStats(session, { courseId, classId, personId, waitMs = 9000 }) {
  const home = `${ENDPOINTS.courseHome}?courseid=${courseId}&clazzid=${classId}&cpi=${personId || ''}&ut=s`;
  await session.goto(home, waitMs);

  const statUrl = await session.evaluate(`(function () {
    var a = document.querySelector('a[href*="statistics-std"]');
    return a ? a.href : '';
  })()`);
  if (!statUrl) {
    return {
      ok: false,
      reason: '课程首页没有找到统计入口（链接不含 statistics-std）——可能该账号/课程没有统计权限',
    };
  }

  await session.goto(statUrl, waitMs);
  const data = await session.evaluateJson(`JSON.stringify({
    title: document.title,
    text: document.body ? document.body.innerText.replace(/\\s+/g, ' ').slice(0, 6000) : ''
  })`);
  if (!data || typeof data.text !== 'string') {
    return { ok: false, reason: '统计页没有读到正文（可能被登录墙/错误页拦截）' };
  }

  const stats = parseStatsText(data.text);
  if (stats.myRank == null && stats.done == null) {
    return {
      ok: false,
      reason: '统计页正文里没有找到「我的排名/任务完成数」——页面结构可能变了',
      title: data.title,
      text: data.text.slice(0, 500),
    };
  }
  return { ok: true, ...stats, title: data.title };
}
