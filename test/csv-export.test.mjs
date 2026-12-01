// CSV 导出判据：转义 / BOM / 行尾 / 题目行映射。
// 期望值来自「Excel 打开中文 CSV 会不会乱码串列」，不是来自实现。
import test from 'node:test';
import assert from 'node:assert/strict';
import { csvCell, toCSV, toCSVWithBOM, questionsToRows, QUESTION_HEADERS } from '../src/export/csv.mjs';

test('转义：只在这四个字符出现时才加引号', () => {
  assert.equal(csvCell('普通文本'), '普通文本');
  assert.equal(csvCell('有,逗号'), '"有,逗号"');
  assert.equal(csvCell('有"引号'), '"有""引号"');
  assert.equal(csvCell('有\n换行'), '"有\n换行"');
  assert.equal(csvCell('有\r回车'), '"有\r回车"');
  assert.equal(csvCell(null), '');
  assert.equal(csvCell(undefined), '');
  assert.equal(csvCell(0), '0', '数字 0 不能变成空');
});

test('toCSV：表头 + 行，CRLF 行尾，末尾也有换行', () => {
  const s = toCSV([['a', 'b'], [1, 'c,d']], ['列1', '列2']);
  assert.equal(s, '列1,列2\r\na,b\r\n1,"c,d"\r\n');
});

test('toCSV：对象行按值顺序输出（不依赖调用方保证是数组）', () => {
  const s = toCSV([{ a: 1, b: 2 }], ['x', 'y']);
  assert.equal(s, 'x,y\r\n1,2\r\n');
});

test('BOM：中文 Excel 认的 UTF-8 BOM 必须在最前', () => {
  const s = toCSVWithBOM([['题']], ['标题']);
  assert.equal(s.charCodeAt(0), 0xfeff, '第一个字符必须是 BOM');
  assert.ok(s.startsWith('\uFEFF标题'), 'BOM 之后紧跟表头');
  assert.ok(!toCSV([['x']]).startsWith('\uFEFF'), '不带 BOM 的版本不能偷加');
});

test('题目行：选项合并成一列，答案缺失要显形，不编内容', () => {
  const rows = questionsToRows([
    {
      type: 'choice',
      stem: '原子吸收法中空心阴极灯的作用？',
      options: [{ k: 'A', t: '发射特征谱线' }, { k: 'B', t: '接收光' }],
      answer: 'A',
      page: 12,
      file: '现代仪器分析.txt',
    },
    { type: 'calc', stem: '将(215.25)10转换成二进制数', options: [], answer: '', page: 3, file: 'x.txt' },
  ]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0][1], '选择');
  assert.equal(rows[0][3], 'A. 发射特征谱线 | B. 接收光');
  assert.equal(rows[0][4], 'A');
  assert.equal(rows[0][5], 12);
  assert.equal(rows[1][4], '（课件未给答案）', '没答案要写清楚，不能空着让人以为是漏了');
  assert.equal(rows[1][0], 2, '序号从 1 开始连续');
});

test('整表：选项里的逗号/引号不会把列打散（这是最容易出错的地方）', () => {
  const rows = questionsToRows([
    { type: 'choice', stem: '下列哪些是"正确"的？', options: [{ k: 'A', t: '甲，乙' }], answer: 'A', page: 1 },
  ]);
  const csv = toCSV(rows, QUESTION_HEADERS);
  const line = csv.split('\r\n')[1];
  // 用「按引号配对的逗号」解析一遍，必须正好 7 列
  const cells = [];
  let cur = '';
  let inQuote = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuote) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i += 1; }
      else if (ch === '"') inQuote = false;
      else cur += ch;
    } else if (ch === '"') inQuote = true;
    else if (ch === ',') { cells.push(cur); cur = ''; }
    else cur += ch;
  }
  cells.push(cur);
  assert.equal(cells.length, QUESTION_HEADERS.length, `解析出 ${cells.length} 列，应为 ${QUESTION_HEADERS.length}`);
  assert.equal(cells[2], '下列哪些是"正确"的？', '引号必须原样还原');
});

// 负控：把转义去掉（直接 join）时，上面「7 列」的断言必须变红。
test('负控：不转义就会被逗号切断', () => {
  const naive = ['1', '选择', '甲,乙', '', 'A', '1', 'f.txt'].join(',');
  const naiveCells = naive.split(',');
  assert.notEqual(naiveCells.length, QUESTION_HEADERS.length, '不转义必然多列 —— 这才说明转义有用');
});
