/**
 * 提醒引擎（纯函数，不联网）
 *
 * 输入是三条已有的只读数据源，输出是统一的事件列表：
 *   课表 occurrences  → kind=class  （时间 + 地点 + 老师）
 *   通知里的作业      → kind=work   （截止时间，从正文里解析）
 *   考试 exams        → kind=exam   （开始/结束）
 *   纯消息通知        → kind=message（老师发的、没有截止时间的）
 *
 * 设计上的三条硬规矩（都是踩过的坑）：
 *   1. **三态**：解析不到 / 只有开始 / 两者都有，是三种不同的结果。
 *      「没有截止时间」不能当成「今天截止」，也不能静默丢掉——要进 undated 计数报出来。
 *   2. **时间按本地时区解析**。学习通正文写的是「2026-12-02 22:23」，那是学生所在时区。
 *      用 `new Date('2026-12-02 22:23')` 在部分运行时会按 UTC 解释，所以这里手工拆分字段。
 *   3. **事件 id 必须确定**：同一条作业每次运行都要算出同一个 id，否则去重和 .ics 的
 *      UID 都会漂移（日历客户端会把同一条提醒反复新建）。
 */

/** 本地时间拼成 Date（不用 Date.parse 的字符串重载，避免时区解释漂移） */
export function localDate(y, m, d, hh = 0, mm = 0) {
  return new Date(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm), 0, 0);
}

const pad = (n) => String(n).padStart(2, '0');

/** YYYY-MM-DD HH:mm（本地） */
export function fmt(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** ICS 用 UTC 时刻（带 Z）。不用 TZID —— 缺 VTIMEZONE 时客户端会按本地时间解析，整表偏 8 小时 */
export function icsStamp(ms) {
  const d = new Date(ms);
  return (
    `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}` +
    `T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`
  );
}

/**
 * 从通知正文里解析作业的「开始时间 / 结束时间」。
 *
 * 真实样本（2026-11-28 抓自现代仪器分析）：
 *   课程名称：现代仪器分析
 *   作业名称：第五章   原子吸收法（2）
 *   开始时间：2026-11-28 21:23
 *   结束时间：2026-12-02 22:23
 *
 * @returns {{start:number|null, end:number|null, startRaw:string|null, endRaw:string|null}}
 *   三态：两个都 null = 正文里没有时间信息（纯消息）；
 *        只有 end = 平台只给截止（合法，不要当解析失败）。
 */
export function parseNoticeTimes(content) {
  const text = String(content || '');
  const grab = (label) => {
    const re = new RegExp(`${label}[：:]\\s*(\\d{4})[-/](\\d{1,2})[-/](\\d{1,2})[ T](\\d{1,2}):(\\d{2})`);
    const m = text.match(re);
    if (!m) return { ms: null, raw: null };
    return { ms: localDate(m[1], m[2], m[3], m[4], m[5]).getTime(), raw: m[0].replace(/^[^：:]*[：:]\s*/, '') };
  };
  const s = grab('开始时间');
  const e = grab('结束时间');
  return { start: s.ms, end: e.ms, startRaw: s.raw, endRaw: e.raw };
}

/** 稳定的短 id：FNV-1a。同一输入永远同一输出（排序/去重都靠它） */
export function stableId(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/** 只认「学生还要动手」的状态。`待批阅`是已交等批、`已完成`/`已过期`都不用动。 */
export const WORK_TODO_RE = /待做|未交|进行中/;

/**
 * 把通知里的作业标题与作业页标题归一化到可比较的形式。
 *
 * 实测两边的写法不一样（2026-12-01，四处差别，少处理一处就一条都匹配不上）：
 *   通知：`作业:《现代仪器分析》第五章 原子吸收法（2）`
 *   作业页：`第五章 原子吸收法（2)`            ← 全角/半角括号混用
 *   通知：`作业:《高分子化学》新建作业20261110093304`
 *   作业页：`新建作业2026111009 ...`            ← 页面把长标题**截断并加省略号**
 *   通知：`作业:《高分子化学》第二章 课后题`
 *   作业页：`重新编辑 第二章 课后题`            ← 重发过的作业带「重新编辑」前缀
 * 不归一化就一条都匹配不上，然后全被判「状态未核实」——那等于没修。
 */
export function normWorkTitle(s) {
  return String(s || '')
    .replace(/^作业\s*[:：]\s*/, '')
    .replace(/《[^》]*》/g, '')
    .replace(/[.．]{2,}\s*$/, '') // 去掉页面截断的尾巴「...」
    .replace(/…+\s*$/, '')
    .replace(/^重新编辑\s*/, '')
    .replace(/[（(]/g, '(')
    .replace(/[）)]/g, ')')
    .replace(/\s+/g, '')
    .trim();
}

/**
 * 在作业页数据里找这条通知对应哪条作业，返回它的状态。
 *
 * 三态，**不许猜**：
 *   命中 → `{ status: '待做' | '待批阅' | ..., how: 'exact' | 'contains' }`
 *   没命中 → `{ status: null, how: 'no-match' }`（调用方要标「状态未核实」，不能当未交、也不能丢）
 *
 * 包含匹配限制长度差 ≤6：否则「第五章」会匹配到「第五章 原子吸收法（1）」，
 * 把另一条作业的状态张冠李戴。
 */
export function matchWorkStatus(title, works = []) {
  const key = normWorkTitle(title);
  if (!key) return { status: null, how: 'empty-title' };
  for (const w of works) {
    if (w && normWorkTitle(w.title) === key) return { status: w.status || null, how: 'exact', hit: w };
  }
  for (const w of works) {
    const k = normWorkTitle(w && w.title);
    if (!k) continue;
    const shorter = k.length <= key.length ? k : key;
    const longer = k.length <= key.length ? key : k;
    if (longer.includes(shorter) && longer.length - shorter.length <= 6) {
      return { status: w.status || null, how: 'contains', hit: w };
    }
  }
  return { status: null, how: 'no-match' };
}

/**
 * 把三条数据源合成事件列表。
 *
 * @param {object} p
 * @param {Array}  p.occurrences  expandOccurrences() 的结果
 * @param {Array}  p.exams        考试数组（start/end 为 ISO 字符串或 Date）
 * @param {Array}  p.notices      通知数组（content / attachments / insertTime）
 * @param {number} p.now          当前时刻（可注入，便于测试）
 * @param {number} p.days         向后看几天，默认 7
 * @returns {{events:Array, undated:Array, stats:object}}
 *   undated：读到了、但没有可用时间的条目——**要报出来，不能静默丢**。
 */
export function buildEvents({ occurrences = [], exams = [], notices = [], works = [], now = Date.now(), days = 7 } = {}) {
  const from = now;
  const to = now + days * 86400000;
  const inWindow = (ms) => Number.isFinite(ms) && ms >= from && ms <= to;
  const events = [];
  const undated = [];
  // 状态不是「待做」而被提醒侧滤掉的作业：留着让人核对「过滤了什么」，不静默吞
  const skippedWork = [];

  // ---- 1. 上课 ----
  for (const o of occurrences) {
    if (o.startMin == null || o.endMin == null) continue;
    const start = new Date(o.date);
    start.setHours(0, 0, 0, 0);
    start.setMinutes(o.startMin);
    const end = new Date(start.getTime() + (o.endMin - o.startMin) * 60000);
    const ms = start.getTime();
    if (!inWindow(ms)) continue;
    events.push({
      id: `class-${o.lesson.courseId || stableId(o.lesson.name)}-${icsStamp(ms)}-${o.startMin}`,
      kind: 'class',
      title: o.lesson.name,
      course: o.lesson.name,
      start: ms,
      end: end.getTime(),
      location: o.lesson.location || '',
      who: o.lesson.teacher || '',
      url: '',
      alarmMin: 10,
      note: `第${o.lesson.beginNumber}-${o.lesson.beginNumber + o.lesson.length - 1}节`,
    });
  }

  // ---- 2. 作业（通知正文里的截止时间）----
  for (const n of notices) {
    const t = parseNoticeTimes(n.content);
    const isWork = (n.attachments || []).some((a) => a && a.kind === 'work') || /作业名称/.test(String(n.content || ''));
    if (!isWork) continue;
    const url = (n.attachments || []).find((a) => a && a.url)?.url || '';
    const due = t.end;

    // 状态过滤（2026-12-01 修）：通知只带「入口 + 截止时间」，不带提交状态。
    // 不接状态就会把「待批阅」（已交、等老师批）当成「未交」推给学生
    // —— 实测高分子化学《新建作业20261110093304》与《第五章 原子吸收法（2）》两条都被误报。
    // 判据：**只有「待做/未交/进行中」进提醒**；其余状态不进，但记进 skippedWork 供核对
    // （证明只是提醒侧过滤，不是采集丢数据）。
    const st = matchWorkStatus(n.title, works);
    if (st.status && !WORK_TODO_RE.test(st.status)) {
      skippedWork.push({
        title: n.title,
        course: n.courseName || '',
        status: st.status,
        how: st.how,
        why: '状态不是「待做」（已交 / 已完成 / 已过期），不该提醒',
      });
      continue;
    }
    // 没查到状态（标题对不上、或那门课没取到）→ **不猜**：仍然提醒，但标「状态未核实」。
    // 反过来（默认当未交）就是这次要修的 bug；而当已完成吞掉就更糟（真待办会漏）。
    const stateNote = st.status ? '' : '状态未核实';

    // 三态。平台确实会只给「开始时间」或两个都不给（实测 2026-11-29：20 条通知里
    // 「新建作业20261126131843」只有开始时间，「第五章 原子吸收法（1）」有一条两个都没有）。
    // 只有开始时间的，仍然要提醒——学生对"老师布置了新作业"的需求与截止同样真实。
    if (due == null) {
      if (t.start != null) {
        if (!inWindow(t.start)) continue;
        events.push({
          id: `work-open-${n.id}`,
          kind: 'work',
          title: n.title,
          course: n.courseName || '',
          start: t.start,
          end: null,
          location: '',
          who: n.sender || '',
          url,
          alarmMin: 0,
          note: ['未标注截止时间', stateNote].filter(Boolean).join(' · '),
        });
      } else {
        undated.push({ source: 'notice', id: n.id, title: n.title, course: n.courseName, why: '正文里既没有开始也没有结束时间' });
      }
      continue;
    }
    if (!inWindow(due)) continue;
    events.push({
      id: `work-${n.id}`,
      kind: 'work',
      title: n.title,
      course: n.courseName || '',
      start: due,
      end: null,
      location: '',
      who: n.sender || '',
      url,
      alarmMin: 180, // 3 小时前
      note: [t.start ? `布置于 ${fmt(t.start)}` : '', stateNote].filter(Boolean).join(' · '),
    });
  }

  // ---- 3. 考试 ----
  for (const e of exams) {
    const startRaw = e.start;
    const startMs = startRaw instanceof Date ? startRaw.getTime() : Date.parse(startRaw);
    if (e.phase === 'ended' || e.status === '已结束') continue;
    if (!Number.isFinite(startMs)) {
      undated.push({ source: 'exam', id: e.no, title: e.name, course: e.courseName, why: '没有可解析的开始时间' });
      continue;
    }
    if (!inWindow(startMs)) continue;
    const endMs = e.end instanceof Date ? e.end.getTime() : Date.parse(e.end);
    events.push({
      id: `exam-${e.no || stableId(e.name)}-${icsStamp(startMs)}`,
      kind: 'exam',
      title: e.name,
      course: e.courseName || '',
      start: startMs,
      end: Number.isFinite(endMs) ? endMs : null,
      location: '',
      who: '',
      url: '',
      alarmMin: 1440, // 提前一天
      note: e.durationMin ? `时长 ${e.durationMin} 分钟` : '',
    });
  }

  // ---- 4. 纯消息（老师发的，没有时间点）----
  for (const n of notices) {
    const t = parseNoticeTimes(n.content);
    if (t.start != null || t.end != null) continue; // 已有作业事件，不重复
    const at = Date.parse(n.insertTime || '');
    if (!Number.isFinite(at)) {
      undated.push({ source: 'notice', id: n.id, title: n.title, course: n.courseName, why: '没有 insertTime' });
      continue;
    }
    const ms = at;
    if (!inWindow(ms)) continue;
    events.push({
      id: `msg-${n.id}`,
      kind: 'message',
      title: n.title,
      course: n.courseName || '',
      start: ms,
      end: null,
      location: '',
      who: n.sender || '',
      url: '',
      alarmMin: 0, // 已发生的消息，不该“提醒”，只进当日清单
      note: n.isRead ? '已读' : '未读',
    });
  }

  events.sort((a, b) => a.start - b.start || a.title.localeCompare(b.title));
  return {
    events,
    undated,
    skippedWork,
    stats: {
    workFiltered: skippedWork.length,
      class: events.filter((x) => x.kind === 'class').length,
      work: events.filter((x) => x.kind === 'work').length,
      exam: events.filter((x) => x.kind === 'exam').length,
      message: events.filter((x) => x.kind === 'message').length,
      undated: undated.length,
    },
  };
}

const KIND_LABEL = { class: '上课', work: '作业截止', exam: '考试', message: '消息' };

/** 渲染成给人看的清单（CLI 用） */
export function renderEvents(events, { now = Date.now(), days = 7 } = {}) {
  const lines = [];
  const d24 = now + 86400000;
  const head = `未来 ${days} 天提醒（${fmt(now)} 起）`;
  lines.push(head);
  lines.push('-'.repeat(78));
  if (!events.length) {
    lines.push('  没有需要提醒的事。');
    return lines.join('\n');
  }
  let lastDay = '';
  for (const e of events) {
    const day = fmt(e.start).slice(0, 10);
    if (day !== lastDay) {
      lines.push('');
      lines.push(`【${day}】`);
      lastDay = day;
    }
    const urgent = e.start <= d24 ? '●' : '○';
    const loc = e.location ? ` · ${e.location}` : '';
    const who = e.who ? ` · ${e.who}` : '';
    const note = e.note ? ` (${e.note})` : '';
    lines.push(`  ${urgent} ${fmt(e.start)} [${KIND_LABEL[e.kind] || e.kind}] ${e.title}${note}`);
    if (loc || who) lines.push(`      ${loc}${who}`);
    if (e.url) lines.push(`      ${e.url}`);
  }
  lines.push('');
  lines.push('● = 24 小时内   ○ = 之后');
  return lines.join('\n');
}

/** 事件 → .ics（每条带 VALARM；alarmMin=0 的不加提醒） */
export function eventsToICS(events, opts = {}) {
  const stamp = icsStamp(Date.now());
  const out = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//chaoxing-assistant//remind//CN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${opts.name || '学习通提醒'}`,
  ];
  for (const e of events) {
    out.push(
      'BEGIN:VEVENT',
      `UID:cx-ev-${e.id}@chaoxing-assistant`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${icsStamp(e.start)}`,
      `DTEND:${icsStamp(e.end || e.start + 30 * 60000)}`,
      `SUMMARY:${esc(`${KIND_LABEL[e.kind] || e.kind}：${e.title}`)}`,
    );
    if (e.location) out.push(`LOCATION:${esc(e.location)}`);
    const desc = [e.course, e.who, e.note, e.url].filter(Boolean).join(' / ');
    if (desc) out.push(`DESCRIPTION:${esc(desc)}`);
    const alarm = opts.alarmOverride == null ? e.alarmMin : Number(opts.alarmOverride);
    if (alarm > 0) {
      out.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(e.title)}`, `TRIGGER:-PT${alarm}M`, 'END:VALARM');
    }
    out.push('END:VEVENT');
  }
  out.push('END:VCALENDAR');
  return `${out.map(foldLine).join('\r\n')}\r\n`;
}

export function esc(s) {
  return String(s == null ? '' : s)
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

/** RFC 5545：每行不超过 75 字节，续行以空格开头 */
export function foldLine(line) {
  const bytes = Buffer.from(line, 'utf8');
  if (bytes.length <= 75) return line;
  const parts = [];
  let cur = '';
  let curBytes = 0;
  for (const ch of line) {
    const n = Buffer.byteLength(ch, 'utf8');
    if (curBytes + n > 74) {
      parts.push(cur);
      cur = ch;
      curBytes = n;
    } else {
      cur += ch;
      curBytes += n;
    }
  }
  parts.push(cur);
  return parts.join('\r\n ');
}

/**
 * 收件箱增量：把这次看到、而台账里没有的通知挑出来。
 * 纯函数（台账读写由调用方做），这样单测可以只喂数组。
 */
export function diffInbox(seenIds, notices) {
  const seen = new Set(seenIds || []);
  const fresh = [];
  for (const n of notices || []) {
    if (!n || !n.id || seen.has(n.id)) continue;
    seen.add(n.id);
    fresh.push(n);
  }
  return fresh;
}
