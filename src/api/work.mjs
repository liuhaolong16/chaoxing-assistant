/**
 * 作业列表（只读，含分数 / 状态 / 截止时间）。
 *
 * 真实结构（2026-11-29 探针，现代仪器分析课）：
 *   课程首页「作业」按钮的 data 属性 →
 *   /work/getAllWork?classId=&courseId=&isdisplaytable=2&mooc=1&ut=s&enc=&cpi=&openc=
 *   页面正文每条形如：
 *   「第五章 原子吸收法（2) 开始时间： 2026-11-28 21:23 截止时间： 2026-12-02 22:23 作业状态： 待做 做作业」
 *   状态有：待做 / 待批阅 / 已完成（带分数，如 80分）/ 已过期。
 *
 * 边界：只读列表，不代做作业、不提交。
 */
import { ENDPOINTS } from './client.mjs';
import { icsEsc, icsLocal, simpleHash, icsStamp, icsHeader } from './ics.mjs';

/** 纯函数：把「2026-12-02 22:23」解析成本机时间戳；解析不出来返回 null（不猜）。 */
export function parseDeadline(s) {
  const m = String(s || '').match(/(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2})/);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5])).getTime();
}

/**
 * 纯函数：把截止时间算成「还剩多久」——给人看的那一列。
 *
 * 为什么要它：`cxa work` 原来只打印「截止 2026-12-02 22:23」，
 * 学生得自己心算差多少——而「不知道 DDL 还有多久」正是漏交作业的主因
 * （见 docs/STUDENT-VOICES.md）。
 *
 * 三态说清楚：
 *   - 有截止时间 → 「还剩 3 小时 / 还剩 2 天 / 已过期」
 *   - 解析不出   → 空串（**不猜**，也不写成「已过期」）
 */
export function formatDue(endAt, now = Date.now()) {
  const due = parseDeadline(endAt);
  if (due === null) return '';
  const ms = due - now;
  if (ms < 0) return '已过期';
  const hours = ms / 3600000;
  if (hours < 1) return `还剩 ${Math.max(1, Math.round(ms / 60000))} 分钟`;
  if (hours < 24) return `还剩 ${Math.round(hours)} 小时`;
  return `还剩 ${Math.round(hours / 24)} 天`;
}

/**
 * 纯函数：是否「窗口内到期且没过期」。
 *
 * @param {string} endAt 截止时间
 * @param {number} now 当前毫秒
 * @param {number} windowHours 窗口（小时，默认 24）
 *
 * 没有截止时间的返回 **false**（算不出来就说不是，不硬判「快到了」）。
 *
 * ⚠️ 窗口必须走参数，不要在调用侧「把 now 往前推」来假装放宽窗口——
 * 早先 `cxa work --due --hours 100` 就是这么写的，结果 now 被推早 76 小时，
 * 反而**更难**命中，`--hours` 完全失效（实测 100 小时也报「0 条」才发现）。
 */
export function isDueSoon(endAt, now = Date.now(), windowHours = 24) {
  const due = parseDeadline(endAt);
  if (due === null) return false;
  const ms = due - now;
  return ms >= 0 && ms <= Number(windowHours) * 3600000;
}

/**
 * 纯函数：作业列表 → 「快到期」清单（按剩余小时升序）。
 *
 * 只收 **待做 / 未交 / 进行中**：`待批阅` 是「已交、等老师批」，算进逾期提醒就是误报；
 * `已完成` / `已过期` 同理排除。没有截止时间的条目直接丢弃（算不出剩余时间，不猜）。
 */
export function rankUrgent(works, now = Date.now(), courseName = '') {
  const out = [];
  for (const w of works || []) {
    if (!/待做|未交|进行中/.test(String(w.status || ''))) continue;
    const due = parseDeadline(w.endAt);
    if (due === null) continue;
    out.push({
      course: courseName,
      title: w.title,
      endAt: w.endAt,
      status: w.status,
      hoursLeft: (due - now) / 3600000,
    });
  }
  out.sort((a, b) => a.hoursLeft - b.hoursLeft);
  return out;
}

/** 纯函数：作业页正文 → 条目数组。 */
export function parseWorkList(text) {
  const s = String(text || '');
  const start = s.indexOf('我的作业');
  const body = start >= 0 ? s.slice(start + 4) : s;
  const out = [];
  const re =
    /([\s\S]+?)\s*开始时间[：:]\s*(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2})\s*截止时间[：:]\s*(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2})\s*作业状态[：:]\s*([^\s]{1,8})(?:\s*(\d+(?:\.\d+)?)\s*分)?/g;
  let m;
  while ((m = re.exec(body)) !== null) {
    let title = m[1].replace(/\s+/g, ' ').trim();
    // 去掉页头与按钮词：正文里每条前后会粘上「| 待批作业」「做作业」「查看」这类词
    title = title
      .replace(/^\|\s*待批作业\s*/, '')
      .replace(/^(做作业|查看|重做|继续做)\s*/, '')
      .replace(/\s*(做作业|查看|重做|继续做)$/, '');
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
 * 打开课程首页拿作业入口（data 属性带 enc/openc），再打开作业页解析。
 * @returns {Promise<{ok:boolean, reason?:string, works?:Array, title?:string}>}
 */
export async function fetchWorkList(session, { courseId, classId, personId, waitMs = 9000, href }) {
  let dataHref = href || '';
  if (!dataHref) {
    const home = `${ENDPOINTS.courseHome}?courseid=${courseId}&clazzid=${classId}&cpi=${personId || ''}&ut=s`;
    await session.goto(home, waitMs);
    dataHref = await session.evaluate(`(function () {
      var as = document.querySelectorAll('a[data*="getAllWork"]');
      if (!as.length) return '';
      var raw = as[as.length - 1].getAttribute('data') || '';
      return raw.replace(/&amp;/g, '&');
    })()`);
    if (!dataHref) {
      return { ok: false, reason: '课程首页没有找到作业入口（data 不含 getAllWork）' };
    }
  }

  const url = 'https://mooc1.chaoxing.com' + dataHref;
  await session.goto(url, waitMs);
  const data = await session.evaluateJson(`JSON.stringify({
    title: document.title,
    text: document.body ? document.body.innerText.replace(/\\s+/g, ' ') : ''
  })`);
  if (!data || typeof data.text !== 'string') {
    return { ok: false, reason: '作业页没有读到正文（可能被登录墙拦截）' };
  }

  const works = parseWorkList(data.text);
  if (!works.length && !/我的作业|暂无内容/.test(data.text)) {
    return {
      ok: false,
      reason: '作业页结构可能变了（既没有条目也没有「暂无内容」）',
      text: data.text.slice(0, 300),
    };
  }
  return { ok: true, works, title: data.title };
}

/**
 * 把作业截止写进 ICS（手机日历导入后按时提醒）。
 * @param {Array} works  parseWorkList 的结果
 * @param {{name?:string, alarmHours?:number}} [opts] alarmHours 默认 24；传 0 不加提醒
 * @returns {string}
 */
export function workToICS(works, opts = {}) {
  const alarmHours = opts.alarmHours == null ? 24 : Number(opts.alarmHours);
  const stamp = icsStamp();
  const lines = icsHeader({
    name: opts.name || '作业截止',
    prodId: 'work deadlines',
    stamp,
  });

  for (const w of works || []) {
    const dt = icsLocal(w.endAt);
    if (!dt) continue; // 没有截止时间的不进日历（不编时刻）
    lines.push(
      'BEGIN:VEVENT',
      `UID:${icsEsc(`cx-work-${simpleHash(w.title)}-${dt}`)}@chaoxing-assistant`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${dt}`,
      `SUMMARY:${icsEsc('作业截止：' + (w.course ? w.course + ' · ' : '') + w.title)}`,
      `DESCRIPTION:${icsEsc(
        [w.status, w.score != null ? w.score + '分' : '', '开始 ' + (w.startAt || '')].filter(Boolean).join(' / '),
      )}`,
    );
    if (alarmHours > 0) {
      lines.push(
        'BEGIN:VALARM',
        'ACTION:DISPLAY',
        `DESCRIPTION:${icsEsc('作业快到截止：' + w.title)}`,
        `TRIGGER:-PT${alarmHours}H`,
        'END:VALARM',
      );
    }
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}
