/**
 * 成绩表格（CSV）生成器的单测。
 *
 * 这里要钉住的是**实测踩过的两个坑**，不是「能拼出字符串」：
 *   1. 平均分会写成 90.29999999999998；
 *   2. 没有 BOM 的 UTF-8 在 Excel/WPS 里中文乱码。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildScoreCsv, csvCell } from '../src/study/score-csv.mjs';

test('csvCell：逗号 / 引号 / 换行按 RFC 4180 转义，null 变空串', () => {
  assert.equal(csvCell('a,b'), '"a,b"');
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(csvCell('line1\nline2'), '"line1\nline2"');
  assert.equal(csvCell(null), '');
  assert.equal(csvCell(undefined), '');
});

test('空 rows：只有表头 + BOM + CRLF', () => {
  const s = buildScoreCsv([]);
  assert.ok(s.startsWith('\uFEFF'), '必须以 BOM 开头');
  assert.ok(s.includes('课程,作业总数,作业有分,作业平均,考试总数,考试有分,考试平均,错误'));
  assert.equal(s.split('\r\n').filter(Boolean).length, 1, '只有表头一行');
});

test('平均分取整到 1 位：不写 90.29999999999998', () => {
  const s = buildScoreCsv([
    { course: '现代仪器分析', work: { total: 10, scored: 7, avg: 90.29999999999998 }, exam: { total: 0, scored: 0 } },
  ]);
  assert.ok(s.includes('90.3'), '应写成 90.3');
  assert.ok(!s.includes('90.29999999999998'), '不应保留浮点尾巴');
});

test('没有平均分时留空单元格，不写成 0', () => {
  const s = buildScoreCsv([
    { course: '空课', work: { total: 0, scored: 0, avg: null }, exam: { total: 0, scored: 0, avg: undefined } },
  ]);
  assert.ok(s.includes('空课,0,0,,0,0,'), 'avg 为 null/undefined 时是空串');
});

test('错误行：错误信息进最后一列，其余留空', () => {
  const s = buildScoreCsv([{ course: '某课', error: 'HTTP 500' }]);
  assert.ok(s.includes('某课,,,,,,,HTTP 500'));
});

test('课程名含逗号会被整体加引号', () => {
  const s = buildScoreCsv([
    { course: 'A,B 导论', work: { total: 1, scored: 1, avg: 100 }, exam: { total: 0, scored: 0 } },
  ]);
  assert.ok(s.includes('"A,B 导论"'));
});
