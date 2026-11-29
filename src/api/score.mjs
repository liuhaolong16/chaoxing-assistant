/**
 * 成绩汇总（只读）：把作业列表 + 考试列表里的分数汇总为「这门课目前能看到的分数」。
 *
 * 边界：
 * - 只汇总**已发布到学生会话的分数**（作业批阅分 / 考试成绩），不是教务系统成绩；
 * - 加权/绩点在页面上不存在，**不编**；
 * - 某一侧失败只降级该侧（不整条失败），两侧都失败才 ok:false。
 */
import { fetchWorkList } from './work.mjs';
import { fetchExamList } from './examlist.mjs';
import { ENDPOINTS } from './client.mjs';

/**
 * 一次首页导航，同时抓「作业」与「考试」两个 data 入口（省一次首页加载）。
 * @returns {Promise<{workHref:string, examHref:string}>}
 */
export async function findCourseTabs(session, { courseId, classId, personId, waitMs = 9000 }) {
  const home = `${ENDPOINTS.courseHome}?courseid=${courseId}&clazzid=${classId}&cpi=${personId || ''}&ut=s`;
  await session.goto(home, waitMs);
  const tabs = await session.evaluateJson(`JSON.stringify((function () {
    var out = { workHref: '', examHref: '' };
    var as = document.querySelectorAll('a[data]');
    for (var i = 0; i < as.length; i++) {
      var d = (as[i].getAttribute('data') || '').replace(/&amp;/g, '&');
      if (!out.workHref && d.indexOf('getAllWork') >= 0) out.workHref = d;
      if (!out.examHref && d.indexOf('exam-ans/exam/test') >= 0) out.examHref = d;
    }
    return out;
  })())`);
  return tabs || { workHref: '', examHref: '' };
}

/** 纯函数：works + exams → 分数汇总。 */
export function summarizeScores({ works = [], exams = [] } = {}) {
  const scored = (arr) => arr.filter((x) => x.score != null);
  const nums = (arr) => scored(arr).map((x) => x.score);
  const avg = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null);

  const w = scored(works);
  const e = scored(exams);
  return {
    work: {
      total: works.length,
      scored: w.length,
      scores: nums(works),
      avg: avg(nums(works)),
      max: w.length ? Math.max(...nums(works)) : null,
      min: w.length ? Math.min(...nums(works)) : null,
      todo: works.filter((x) => x.status === '待做').length,
      pending: works.filter((x) => x.status === '待批阅').length,
      expired: works.filter((x) => x.status === '已过期').length,
    },
    exam: {
      total: exams.length,
      scored: e.length,
      scores: nums(exams),
      avg: avg(nums(exams)),
      max: e.length ? Math.max(...nums(exams)) : null,
      min: e.length ? Math.min(...nums(exams)) : null,
    },
  };
}

/**
 * 打开作业页 + 考试页并汇总。
 * @returns {Promise<{ok:boolean, reason?:string, work?, exam?, workError?, examError?}>}
 */
export async function fetchScoreSummary(session, { courseId, classId, personId }) {
  // 一次首页导航同时抓两个入口；某一侧抓不到时 fetch* 会自动回退到自己的首页导航
  const tabs = await findCourseTabs(session, { courseId, classId, personId });
  const wr = await fetchWorkList(session, {
    courseId,
    classId,
    personId,
    href: tabs.workHref || undefined,
  });
  const er = await fetchExamList(session, {
    courseId,
    classId,
    personId,
    href: tabs.examHref || undefined,
  });

  if (!wr.ok && !er.ok) {
    return { ok: false, reason: ['作业：' + wr.reason, '考试：' + er.reason].join('；') };
  }
  const summary = summarizeScores({
    works: wr.ok ? wr.works : [],
    exams: er.ok ? er.exams : [],
  });
  return {
    ok: true,
    ...summary,
    workError: wr.ok ? null : wr.reason,
    examError: er.ok ? null : er.reason,
  };
}
