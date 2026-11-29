/**
 * 课程考试列表（只读，含状态 / 时间 / 分数）。
 *
 * 真实结构（2026-11-29 探针，戏曲身段课）：
 *   课程首页「考试」按钮的 data 属性 →
 *   /exam-ans/exam/test?classId=&courseId=&ut=s&enc=&cpi=&openc=   （**无** /mooc-ans 前缀）
 *   页面正文每条形如：
 *   「新建试卷20261102215416 考试时间： 2026-11-03 18:00 至 2026-11-10 18:00 考试状态： 待批阅 查看」
 *   状态有：待考试 / 待批阅 / 已完成（带分数）/ 已过期。
 *
 * 边界：只读列表，不代考、不提交答卷。
 */
import { ENDPOINTS } from './client.mjs';
import { icsEsc, icsLocal, simpleHash, icsStamp, icsHeader } from './ics.mjs';

/** 纯函数：考试页正文 → 条目数组。 */
export function parseExamList(text) {
  const s = String(text || '');
  const start = s.indexOf('我的考试');
  const body = start >= 0 ? s.slice(start + 4) : s;
  const out = [];
  const re =
    /([\s\S]+?)\s*考试时间[：:]\s*(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2})\s*至\s*(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2})\s*考试状态[：:]\s*([^\s]{1,8})(?:\s*(\d+(?:\.\d+)?)\s*分)?/g;
  let m;
  while ((m = re.exec(body)) !== null) {
    let title = m[1].replace(/\s+/g, ' ').trim();
    // 去掉页头与按钮词
    title = title
      .replace(/^\|\s*待批考试\s*/, '')
      .replace(/^(查看|开始考试|继续考试|重考)\s*/, '')
      .replace(/\s*(查看|开始考试|继续考试|重考)$/, '');
    out.push({
      title: title.slice(-60),
      startAt: m[2].trim(),
      endAt: m[3].trim(),
      status: m[4],
      score: m[5] != null ? Number(m[5]) : null,
    });
  }
  return out;
}

/**
 * 打开课程首页拿考试入口（data 属性带 enc/openc），再打开考试页解析。
 * @returns {Promise<{ok:boolean, reason?:string, exams?:Array, title?:string}>}
 */
export async function fetchExamList(session, { courseId, classId, personId, waitMs = 9000, href }) {
  let dataHref = href || '';
  if (!dataHref) {
    const home = `${ENDPOINTS.courseHome}?courseid=${courseId}&clazzid=${classId}&cpi=${personId || ''}&ut=s`;
    await session.goto(home, waitMs);
    dataHref = await session.evaluate(`(function () {
      var as = document.querySelectorAll('a[data*="exam-ans/exam/test"]');
      if (!as.length) return '';
      return (as[as.length - 1].getAttribute('data') || '').replace(/&amp;/g, '&');
    })()`);
    if (!dataHref) {
      return { ok: false, reason: '课程首页没有找到考试入口（data 不含 exam-ans/exam/test）' };
    }
  }

  const url = 'https://mooc1.chaoxing.com' + dataHref;
  await session.goto(url, waitMs);
  const data = await session.evaluateJson(`JSON.stringify({
    title: document.title,
    text: document.body ? document.body.innerText.replace(/\\s+/g, ' ') : ''
  })`);
  if (!data || typeof data.text !== 'string') {
    return { ok: false, reason: '考试页没有读到正文（可能被登录墙拦截）' };
  }

  const exams = parseExamList(data.text);
  if (!exams.length && !/我的考试|暂无内容/.test(data.text)) {
    return {
      ok: false,
      reason: '考试页结构可能变了（既没有条目也没有「暂无内容」）',
      text: data.text.slice(0, 300),
    };
  }
  return { ok: true, exams, title: data.title };
}

/**
 * 把考试时间写进 ICS（考试开始前提醒）。
 * @param {Array} exams  parseExamList 的结果
 * @param {{name?:string, alarmHours?:number}} [opts] alarmHours 默认 1；传 0 不加提醒
 * @returns {string}
 */
export function examToICS(exams, opts = {}) {
  const alarmHours = opts.alarmHours == null ? 1 : Number(opts.alarmHours);
  const lines = icsHeader({
    name: opts.name || '考试',
    prodId: 'exam schedule',
    stamp: icsStamp(),
  });

  for (const e of exams || []) {
    const start = icsLocal(e.startAt);
    if (!start) continue; // 没有开始时间的不进日历（不编时刻）
    const end = icsLocal(e.endAt);
    lines.push(
      'BEGIN:VEVENT',
      `UID:${icsEsc(`cx-exam-${simpleHash(e.title)}-${start}`)}@chaoxing-assistant`,
      `DTSTAMP:${icsStamp()}`,
      `DTSTART:${start}`,
      ...(end ? [`DTEND:${end}`] : []),
      `SUMMARY:${icsEsc('考试：' + (e.course ? e.course + ' · ' : '') + e.title)}`,
      `DESCRIPTION:${icsEsc(
        [e.status, e.score != null ? e.score + '分' : ''].filter(Boolean).join(' / '),
      )}`,
    );
    if (alarmHours > 0) {
      lines.push(
        'BEGIN:VALARM',
        'ACTION:DISPLAY',
        `DESCRIPTION:${icsEsc('考试即将开始：' + e.title)}`,
        `TRIGGER:-PT${alarmHours}H`,
        'END:VALARM',
      );
    }
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}
