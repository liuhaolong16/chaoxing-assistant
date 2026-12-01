// 课件文件名规范化的判据：补扩展名 / 清洗非法字符 / 字节截断 / 同名不覆盖。
// 期望值来自「Windows 能不能落盘 + 人能不能双击打开」，不是来自实现。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pickExtension, sanitizeFileName, uniqueFilePath } from '../src/api/materials.mjs';

test('扩展名：标题自带优先；没有就按 Content-Type；再不行按 URL / 魔数', () => {
  assert.equal(pickExtension({ name: '讲义.PDF', contentType: 'image/png' }), '.pdf', '标题已带 .PDF 就尊重它（转小写）');
  assert.equal(
    pickExtension({ name: '第五章 原子吸收法', contentType: 'application/pdf' }),
    '.pdf',
    '中文标题没扩展名 → 按 Content-Type 补',
  );
  assert.equal(
    pickExtension({ name: '课件', contentType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' }),
    '.pptx',
  );
  assert.equal(pickExtension({ name: '课件', url: 'https://x/y/lecture03.pptx?foo=1' }), '.pptx', 'URL 带扩展名');
  assert.equal(pickExtension({ name: '课件', kind: 'pdf' }), '.pdf', '魔数兜底');
  assert.equal(pickExtension({ name: '课件' }), '', '什么都判不出来就不编');
  assert.equal(pickExtension({ name: '课件', contentType: 'application/octet-stream' }), '', 'octet-stream 不当依据');
});

test('清洗：Windows 非法字符、结尾点空格、保留名', () => {
  assert.equal(sanitizeFileName('第五章: 原子吸收法?'), '第五章_ 原子吸收法_');
  assert.equal(sanitizeFileName('a/b\\c*d"e<f>g|h'), 'a_b_c_d_e_f_g_h');
  assert.equal(sanitizeFileName('结尾有点...'), '结尾有点', '结尾的点要去掉（Windows 会静默丢）');
  assert.equal(sanitizeFileName('  两边有空格  '), '两边有空格');
  assert.equal(sanitizeFileName('CON'), '_CON', '保留名要加前缀，否则建不出文件');
  assert.equal(sanitizeFileName('nul.pdf'), '_nul.pdf', '保留名带扩展名同样要处理');
  assert.equal(sanitizeFileName(''), '未命名');
  assert.equal(sanitizeFileName('   '), '未命名');
});

test('清洗：给定扩展名会补上，已有则不重复补', () => {
  assert.equal(sanitizeFileName('第五章 原子吸收法', '.pdf'), '第五章 原子吸收法.pdf');
  assert.equal(sanitizeFileName('讲义.pdf', '.pdf'), '讲义.pdf', '已有同名扩展名不能变成 讲义.pdf.pdf');
  assert.equal(sanitizeFileName('讲义.PDF', '.pdf'), '讲义.PDF', '大小写不同也算已有');
});

test('长度：按 UTF-8 字节截断且保住扩展名（中文 3 字节/字）', () => {
  const long = '第'.repeat(120); // 360 字节
  const out = sanitizeFileName(long, '.pdf', 200);
  assert.ok(Buffer.byteLength(out, 'utf8') <= 200, `实际 ${Buffer.byteLength(out, 'utf8')} 字节`);
  assert.ok(out.endsWith('.pdf'), '扩展名必须保住，否则又打不开');
  assert.ok(out.length > 10, '别把名字砍成空');
});

test('同名不覆盖：第二个文件加「 (2)」', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cxa-mat-'));
  try {
    const first = uniqueFilePath(dir, '讲义.pdf');
    assert.equal(path.basename(first), '讲义.pdf');
    fs.writeFileSync(first, 'x');
    const second = uniqueFilePath(dir, '讲义.pdf');
    assert.equal(path.basename(second), '讲义 (2).pdf');
    fs.writeFileSync(second, 'x');
    const third = uniqueFilePath(dir, '讲义.pdf');
    assert.equal(path.basename(third), '讲义 (3).pdf');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// 负控：把「已有扩展名不重复补」的规则去掉，第三条断言必须变红。
test('负控：ext 已存在时不能再拼一次（否则成 .pdf.pdf）', () => {
  const out = sanitizeFileName('讲义.pdf', '.pdf');
  assert.notEqual(out, '讲义.pdf.pdf');
  assert.equal(out.split('.').length, 2, '只该有一个点：一个扩展名');
});
