/**
 * 今日聚合（**流程层**，CLI 与 MCP 共用）。
 *
 * 为什么在 `src/flows/` 而不在 `src/api/`：它需要开浏览器读章节进度（ChromeSession），
 * 而 `src/api/**` 的约定是**纯 HTTP、不依赖 CDP**（分层门 `api-no-browser` 会拦）。
 * 聚合天然是"流程"：组合 api + browser，所以放这一层。
 *
 * 组成：今天课表 + 最近考试 + 待办/作业 +（可选 courseId/classId 时）签到状态。
 * 三态纪律：每个来源失败只进 warnings，不让整个 today 失败；签到不给 id 就显形 null。
 */
import { request as clientRequest } from '../api/client.mjs';
import { fetchSchedule, expandOccurrences, lessonsOnDate } from '../api/schedule.mjs';
import { pendingExams } from '../api/exams.mjs';
import { fetchAllNotices, pickWorkItems } from '../api/notices.mjs';
import { fetchSignin } from '../api/signin.mjs';
import { fetchInbox } from '../api/inbox.mjs';
import { ChromeSession } from '../browser/cdp.mjs';
import { loadCookies } from '../auth/cookies.mjs';

const pad2 = (n) => String(n).padStart(2, '0');

/** 日期 → { date: 'YYYY-MM-DD', weekday: '周X' }（纯函数，便于测试）。 */
export function formatDay(date) {
  const d = date || new Date();
  const dayNames = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  return {
    date: `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`,
    weekday: dayNames[d.getDay()],
  };
}

/**
 * @param {object} opts
 * @param {number} [opts.courseId]
 * @param {number} [opts.classId]
 * @param {number} [opts.personId]
 * @param {Function} [opts.request]
 * @param {boolean} [opts.withSignin]
 * @returns {Promise<{date,weekday,lessons,exams,work,signin,warnings}>}
 */
export async function fetchToday({
  courseId,
  classId,
  personId,
  request = clientRequest,
  withSignin = true,
  withInbox = false,
} = {}) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const { date, weekday } = formatDay(today);
  const out = { date, weekday, lessons: [], exams: [], work: [], signin: null, warnings: [] };

  // 1) 今天课表
  try {
    const r = await fetchSchedule(request);
    if (r.ok) {
      const occ = expandOccurrences(r.meta, r.lessons);
      out.lessons = lessonsOnDate(occ, today)
        .filter((o) => o.startMin != null)
        .map((o) => ({
          name: o.lesson.name,
          start: o.lesson.startText,
          end: o.lesson.endText,
          location: o.lesson.location || '',
        }));
    } else {
      out.warnings.push('课表读取失败：' + r.reason);
      // 认证类失败时整个「今天」不可信：继续往下会显示「今天没课」，那是**假成功**
      // （2026-11-29 冷启动实测：未登录时 today 输出「今天没课」+ exit=-1）。
      if (/302|login|未登录|auth|会话/i.test(String(r.reason))) {
        return {
          ok: false,
          reason: `未登录或会话失效（课表返回 ${r.reason}）。先跑 cxa auth login`,
          warnings: out.warnings,
        };
      }
    }
  } catch (e) {
    out.warnings.push('课表异常：' + e.message);
  }

  // 2) 最近考试（保留全量计数 examTotal，截断要显形）
  try {
    const ex = await pendingExams();
    if (ex.ok) {
      const all = ex.exams.filter((e) => e.start);
      out.examTotal = all.length;
      out.exams = all
        .slice(0, 5)
        .map((e) => ({
          name: e.name,
          start: `${e.start.getFullYear()}-${pad2(e.start.getMonth() + 1)}-${pad2(e.start.getDate())} ${pad2(e.start.getHours())}:${pad2(e.start.getMinutes())}`,
          days: Math.ceil(
            (new Date(e.start.getFullYear(), e.start.getMonth(), e.start.getDate()) - today) / 86400000,
          ),
        }));
    } else {
      // 失败必须显形：否则调用方看到 exams=[] 会以为「今天没有考试」
      out.warnings.push('考试读取失败：' + (ex.reason || '未知原因'));
    }
  } catch (e) {
    out.warnings.push('考试读取异常：' + e.message);
  }

  // 3) 待办 / 作业（通知附件；courseName 可能缺失，补 courseId 供调用方反查；
  //    保留全量计数 workTotal，截断要显形）
  try {
    const n = await fetchAllNotices(request, { maxPages: 2 });
    if (n.ok) {
      const all = pickWorkItems(n.notices);
      out.workTotal = all.length;
      out.work = all
        .slice(0, 8)
        .map((w) => {
          const m = String(w.url || '').match(/courseId=(\d+)/);
          return {
            kind: w.kind,
            course: w.courseName || null,
            courseId: m ? Number(m[1]) : null,
            title: w.title,
            url: w.url || '',
          };
        });
    } else {
      // 同样：失败不能变成「没有作业」
      out.warnings.push('通知读取失败：' + (n.reason || '未知原因'));
    }
  } catch (e) {
    out.warnings.push('通知读取异常：' + e.message);
  }

  // 4) 签到（只在给了 courseId/classId 时查，避免为一条入口开 54 次浏览器）
  if (withSignin && courseId && classId) {
    try {
      const session = await ChromeSession.launch({ headless: true, cookies: loadCookies() });
      try {
        const s = await fetchSignin(session, { courseId, classId, personId });
        if (s.ok) {
          out.signin = { ongoing: s.ongoing.length, finished: s.finished.length, items: s.ongoing };
        } else {
          out.warnings.push('签到查询失败：' + (s.reason || '未知原因'));
        }
      } finally {
        await session.close();
      }
    } catch (e) {
      out.warnings.push('签到查询异常：' + e.message);
    }
  }

  // 5) 站内信（可选：要开浏览器，所以默认不做；--inbox 才拉）
  if (withInbox) {
    try {
      const session = await ChromeSession.launch({ headless: true, cookies: loadCookies() });
      try {
        const r = await fetchInbox(session);
        if (r.ok) {
          out.inbox = {
            total: r.messages.length,
            hasMore: !!r.hasMore,
            items: r.messages.slice(0, 3),
          };
        } else {
          out.warnings.push('收件箱读取失败：' + (r.reason || '未知原因'));
        }
      } finally {
        await session.close();
      }
    } catch (e) {
      out.warnings.push('收件箱异常：' + e.message);
    }
  }

  return out;
}
