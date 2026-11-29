/**
 * ICS（iCalendar）公共工具：work 截止 / 考试时间共用。
 * 只做「生成」不做「解析」——用于把平台上的时间点导出到手机日历。
 */

/** RFC 5545 文本转义（反斜杠、分号、逗号、换行）。 */
export function icsEsc(s) {
  return String(s == null ? '' : s)
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

/** 'YYYY-MM-DD HH:mm' → 'YYYYMMDDTHHmmSS'（本地时间，不加 Z）；格式不符返回 ''。 */
export function icsLocal(ts) {
  const m = String(ts || '').match(/(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2})/);
  return m ? `${m[1]}${m[2]}${m[3]}T${m[4]}${m[5]}00` : '';
}

/** 稳定短 hash（UID 用，避免 title 里的中文/标点进 UID）。 */
export function simpleHash(s) {
  let h = 0;
  const str = String(s == null ? '' : s);
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0;
  return Math.abs(h).toString(36);
}

/** DTSTAMP：生成时刻（UTC）。 */
export function icsStamp(date) {
  const d = date || new Date();
  const p = (n) => String(n).padStart(2, '0');
  return (
    `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}` +
    `T${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`
  );
}

/** VCALENDAR 头。 */
export function icsHeader({ name, prodId, stamp }) {
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:-//chaoxing-assistant//${prodId || 'calendar'}//CN`,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${icsEsc(name || '日历')}`,
  ];
}
