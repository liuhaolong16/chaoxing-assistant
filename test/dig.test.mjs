/**
 * 课件正文提取的单测。
 *
 * 夹具是**真账号上下载下来的真课件**（不是手工构造的最小 XML）：
 *   - test/fixtures/dig/yueyanglou.docx  ← 实验7-2 岳阳楼记.docx（17 KB）
 *   - test/fixtures/dig/agenda.xlsx      ← 实验8-2活动日程安排.xlsx（10 KB）
 *
 * 为什么必须用真文件：ZIP 的中央目录/本地头字段长度可以不一致、XML 里有 Word 的
 * `_x000D_` 软回车、xlsx 的单元格用 `t="s"` 指向共享字符串——这些只有真实文件才会踩到。
 * 手写一个「理想 docx」只能证明我的解析器认得我自己写的东西。
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { readZip, decodeXml, extractBuffer, extractFile } from '../src/dig/extract.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.join(HERE, 'fixtures', 'dig');

test('readZip：能读出真 docx 的条目，且 document.xml 在', () => {
  const r = extractFile(path.join(FIX, 'yueyanglou.docx'));
  assert.equal(r.ok, true, r.reason);
  assert.equal(r.kind, 'docx');
});

test('extractDocx：正文里能读到古文原文（不是文件名）', () => {
  const r = extractFile(path.join(FIX, 'yueyanglou.docx'));
  assert.match(r.text, /岳阳楼/);
  assert.match(r.text, /庆历四年春|滕子京/);
  assert.ok(r.meta.chars > 300, `字数太少：${r.meta.chars}`);
  assert.ok(r.meta.paragraphs > 3);
});

test('extractXlsx：表格内容能读出来，单元格用 Tab 分隔', () => {
  const r = extractFile(path.join(FIX, 'agenda.xlsx'));
  assert.equal(r.ok, true, r.reason);
  assert.equal(r.kind, 'xlsx');
  assert.match(r.text, /时间/);
  assert.match(r.text, /签到/);
  assert.match(r.text, /\t/, '单元格之间应有 Tab');
});

test('readZip：坏字节不抛异常，而是返回 ok:false', () => {
  const r = readZip(Buffer.from('not a zip at all, just text'.repeat(3)));
  assert.equal(r.ok, false);
  assert.ok(r.reason);
});

test('extractBuffer：旧版 Office 与图片都显形报不支持，不假装成功', () => {
  const doc = extractBuffer(Buffer.from('x'), 'doc');
  assert.equal(doc.ok, false);
  assert.equal(doc.reason, 'legacy-office-unsupported');
  assert.ok(doc.hint);

  const png = extractBuffer(Buffer.from('x'), 'png');
  assert.equal(png.ok, false);
  assert.match(png.reason, /unsupported-ext/);

  const zip = extractBuffer(Buffer.from('x'), 'zip');
  assert.equal(zip.ok, false);
  assert.match(zip.reason, /unsupported-ext/);
});

test('extractBuffer：txt 直通，编码不乱', () => {
  const r = extractBuffer(Buffer.from('第一章 绪论\n本章要点', 'utf8'), 'txt');
  assert.equal(r.ok, true);
  assert.match(r.text, /绪论/);
});

test('decodeXml：实体与 Word 软回车都能还原', () => {
  assert.equal(decodeXml('a&amp;b&lt;c&#65;&#x42;'), 'a&b<cAB');
  assert.equal(decodeXml('第一行_x000D_第二行'), '第一行\n第二行');
});
