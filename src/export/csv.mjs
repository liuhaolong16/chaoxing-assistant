/**
 * CSV 导出（零依赖）。
 *
 * 为什么不是直接 join(',')：题干里几乎一定出现逗号、引号、换行（课件复制出来的题常跨行），
 * 不按 RFC 4180 转义，Excel 打开就串列。
 *
 * 为什么加 BOM：Excel 在中文 Windows 上默认按 GBK 解析无 BOM 的 CSV，
 * 于是「题」变「棰」——加 UTF-8 BOM 才认。
 */

/** 单个字段转义：含 , " \r \n 时整体加引号，内部引号翻倍。 */
export function csvCell(value) {
  const s = value === null || value === undefined ? '' : String(value);
  if (/[",\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
  return s;
}

/** 多行 → CSV 文本（行尾统一 CRLF，Excel 最稳）。不给 BOM。 */
export function toCSV(rows, headers = null) {
  const lines = [];
  if (headers) lines.push(headers.map(csvCell).join(','));
  for (const row of rows || []) {
    lines.push((Array.isArray(row) ? row : Object.values(row)).map(csvCell).join(','));
  }
  return lines.join('\r\n') + (lines.length ? '\r\n' : '');
}

/** 带 UTF-8 BOM 的 CSV（给 Excel 用）。 */
export function toCSVWithBOM(rows, headers = null) {
  return '\uFEFF' + toCSV(rows, headers);
}

/**
 * 纯函数：把 digest 的题目数组转成「给人复习用」的行。
 * 选项合并成一列（A. xx | B. yy）：CSV 列数固定才好排序筛选，动态列在 Excel 里很难用。
 */
export const QUESTION_HEADERS = ['序号', '类型', '题干', '选项', '答案', '来源页', '来源文件'];

export function questionsToRows(questions) {
  const typeName = { choice: '选择', tf: '判断', calc: '计算', qa: '问答' };
  return (questions || []).map((q, i) => [
    i + 1,
    typeName[q.type] || q.type || '',
    String(q.stem || '').replace(/\s+/g, ' ').trim(),
    (q.options || []).map((o) => `${o.k}. ${String(o.t || '').trim()}`).join(' | '),
    q.answer ? String(q.answer).replace(/\s+/g, ' ').trim() : '（课件未给答案）',
    q.page ?? '',
    q.file || '',
  ]);
}
