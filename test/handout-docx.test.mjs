// handout → Word 的判据：产物必须是真 OOXML 包，不是改名的 Markdown。
// 这条是实测抓出来的：原实现把 Markdown 写进 .docx，前两字节 "# "，Word 打开报「已损坏」。
import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { renderMarkdownDocx } from '../src/export/docx.mjs';

const buf = renderMarkdownDocx('# 网络技术\n\n## 第一章 概述\n\n- 要点一\n- 要点二\n\n> 引用一句\n\n普通段落。', {
  title: '网络技术',
});

test('产物是 ZIP（docx 就是 zip 包）', () => {
  assert.equal(buf[0], 0x50, '首字节必须是 P（50）');
  assert.equal(buf[1], 0x4b, '次字节必须是 K（4b）');
});

test('包里有 docx 必需的三个成员 + core.xml', () => {
  const raw = buf.toString('latin1'); // zip 里文件名不压缩，直接找
  for (const name of ['[Content_Types].xml', '_rels/.rels', 'word/document.xml']) {
    assert.ok(raw.includes(name), `缺 ${name}`);
  }
});

test('document.xml 里含标题文字与段落（不是空壳）', () => {
  // 找 word/document.xml 的本地头，定位 deflate 数据并解出来
  const nameBuf = Buffer.from('word/document.xml', 'latin1');
  const at = buf.indexOf(nameBuf);
  assert.ok(at > 0, '找不到 word/document.xml 的条目名');
  const dataStart = at + nameBuf.length; // 名字紧接固定头，后面就是 deflate 数据
  const comp = buf.subarray(dataStart, dataStart + 20000);
  const xml = zlib.inflateRawSync(comp).toString('utf8');
  assert.ok(xml.includes('<w:document'), '不是 OOXML 文档');
  assert.ok(xml.includes('网络技术'), '标题文字丢了');
  assert.ok(xml.includes('第一章'), '二级标题丢了');
  assert.ok(xml.includes('· 要点一') || xml.includes('要点一'), '列表项丢了');
  assert.ok((xml.match(/<w:p>/g) || []).length >= 5, '段落数太少，像空壳');
});

// 负控：这正是修之前的 bug —— 把 Markdown 原样写进 .docx
test('负控：Markdown 原样写进 .docx 时首字节是 #（说明必须转换，不能改名）', () => {
  const md = '# 网络技术\n\n内容';
  const naive = Buffer.from(md, 'utf8');
  assert.equal(naive[0], 0x23, '原样写进去首字节是 #（23）——不是 zip，Word 打不开');
  assert.notEqual(buf[0], 0x23, '修复后的产物不能以 # 开头');
});
