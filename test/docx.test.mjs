/**
 * Word（.docx）导出的单测。
 *
 * 这里没有用任何 Word 库——被测对象就是「自己拼的 OOXML + 自己写的 ZIP」，
 * 所以验证分两层：
 *   1. 用**自己的 readZip**（src/dig/extract.mjs，本来是读别人 docx 的）读回来，
 *      证明 ZIP 结构合法、deflate 能解；
 *   2. 断言 document.xml 里真有东西（标题/答案/表格/转义），而不是空文档。
 * 真正的"Word 能不能打开"由 python-docx 独立读回验证（交付时实测过）。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { renderDigestDocx, makeZip, crc32 } from '../src/export/docx.mjs';
import { readZip } from '../src/dig/extract.mjs';

function sampleDigest() {
  return {
    course: '测试课',
    totalPages: 3,
    files: [{ name: 'a.txt', chars: 100 }],
    questions: [
      { type: 'choice', stem: '网络最突出的优点是（  ）。', options: [{ k: 'A', t: '资源共享' }, { k: 'B', t: '算得快' }], answer: 'A', page: 1 },
      { type: 'tf', stem: '病毒能通过软盘传播。', options: [], answer: '正确', page: 2 },
      { type: 'calc', stem: '将 8 转成二进制', options: [], answer: '1000', page: 3 },
    ],
    density: [{ file: 'a.txt', chapter: '第1章 网络', questions: 2, pages: 2, fromPage: 1 }],
    gaps: [],
    stats: { files: 1, questions: 3, choice: 1, tf: 1, calc: 1, qa: 0, unanswered: 0, gaps: 0 },
  };
}

test('makeZip → readZip 往返：自己写的包自己能解开', () => {
  const buf = makeZip([
    { name: 'a.txt', data: '你好，世界' },
    { name: 'dir/b.xml', data: '<x>1</x>' },
  ]);
  const r = readZip(buf);
  assert.equal(r.ok, true, r.reason);
  assert.equal(r.files.get('a.txt').toString('utf8'), '你好，世界');
  assert.equal(r.files.get('dir/b.xml').toString('utf8'), '<x>1</x>');
});

test('crc32：与已知校验值对得上（"123456789" → 0xCBF43926）', () => {
  assert.equal(crc32(Buffer.from('123456789')), 0xcbf43926);
});

test('renderDigestDocx：产出的是合法 ZIP，含三份 OOXML', () => {
  const buf = renderDigestDocx(sampleDigest());
  assert.ok(buf.length > 1000);
  const r = readZip(buf);
  assert.equal(r.ok, true, r.reason);
  for (const name of ['[Content_Types].xml', '_rels/.rels', 'word/document.xml']) {
    assert.ok(r.files.has(name), `缺 ${name}`);
  }
});

test('document.xml：标题、题目、答案、缺口都在，且表格有三张', () => {
  const xml = readZip(renderDigestDocx(sampleDigest())).files.get('word/document.xml').toString('utf8');
  assert.match(xml, /测试课/);
  assert.match(xml, /3 道题/);
  assert.match(xml, /网络最突出的优点是/);
  assert.match(xml, /答案：/);
  assert.match(xml, /1000/);
  assert.match(xml, /这份材料的缺口/);
  // 三张表：信源优先级 / 概况 / 密度（2026-11-29 加优先级表后由两张变三张）
  assert.equal((xml.match(/<w:tbl>/g) || []).length, 3);
  assert.match(xml, /<w:sectPr>/, '要有页面设置，否则打印版式会乱');
});

test('document.xml：正文里的 < & " 必须转义，否则 Word 直接报文件损坏', () => {
  const d = sampleDigest();
  d.questions[0].stem = 'a<b & c"d';
  const xml = readZip(renderDigestDocx(d)).files.get('word/document.xml').toString('utf8');
  assert.ok(xml.includes('a&lt;b &amp; c&quot;d'));
  assert.ok(!xml.includes('a<b & c"d'));
});

test('答案数量与题目数一致（不能少题，也不能重复写）', () => {
  const d = sampleDigest();
  const xml = readZip(renderDigestDocx(d)).files.get('word/document.xml').toString('utf8');
  assert.equal((xml.match(/答案：/g) || []).length, d.questions.length);
});

test('版面要写明「老师资料是主线」，否则学生不知道先做哪份', () => {
  const xml = readZip(renderDigestDocx(sampleDigest())).files.get('word/document.xml').toString('utf8');
  assert.match(xml, /信源优先级/);
  assert.match(xml, /老师课件原题（主线）/);
  assert.match(xml, /外校 \/ 网上题库/);
  assert.ok(!xml.includes('三、原题汇编'), '旧的「原题汇编」标题说明优先级没体现出来');
});
