/**
 * 成绩表格（CSV）生成：纯函数，好测。
 *
 * 为什么单独拆出来：CSV 有两个**实测踩到**的坑，混在 `cli.mjs` 里没法单测——
 *   1. JS 浮点会写出 `90.29999999999998`，必须取整到 1 位小数；
 *   2. Excel/WPS 打开无 BOM 的 UTF-8 会乱码，所以文件头要 `\uFEFF`。
 */

/** 一个单元格按 RFC 4180 转义：含逗号/引号/换行时整体加引号，内部引号翻倍 */
export function csvCell(v) {
  const s = String(v ?? '');
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** 平均分取整到 1 位小数；null/undefined 留空（空单元格，不是 0） */
function round1(v) {
  return v == null ? '' : Math.round(v * 10) / 10;
}

/**
 * 把 `score --all` 的 rows 渲染成 CSV 全文（含 BOM，可直接写盘）。
 *
 * @param {Array<{course?:string, error?:string, work?:{total:number,scored:number,avg?:number}, exam?:{total:number,scored:number,avg?:number}}>} rows
 * @returns {string}
 */
export function buildScoreCsv(rows) {
  const head = ['课程', '作业总数', '作业有分', '作业平均', '考试总数', '考试有分', '考试平均', '错误'];
  const body = (rows || []).map((r) => {
    if (r.error) {
      return [r.course, '', '', '', '', '', '', r.error].map(csvCell).join(',');
    }
    const w = r.work || {};
    const e = r.exam || {};
    return [r.course, w.total, w.scored, round1(w.avg), e.total, e.scored, round1(e.avg)].map(csvCell).join(',');
  });
  // \uFEFF = BOM：Excel/WPS 靠它识别 UTF-8，否则中文乱码
  return `\uFEFF${[head.join(','), ...body].join('\r\n')}\r\n`;
}
