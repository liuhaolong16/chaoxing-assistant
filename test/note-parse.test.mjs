// 笔记解析判据：全部跑真实夹具（test/fixtures/notes-feed.html），不手写理想 HTML。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseNotesFeed } from '../src/api/note.mjs';

const fixture = fs.readFileSync(path.join(process.cwd(), 'test', 'fixtures', 'notes-feed.html'), 'utf8');

test('真实夹具：解析出 1 条笔记，字段齐', () => {
  const r = parseNotesFeed(fixture);
  assert.equal(r.ok, true, r.reason);
  assert.equal(r.total, 1);
  const n = r.notes[0];
  assert.equal(n.uuid, 'e58ce2fd-dfa3-41da-a099-7ef9c88e7391');
  assert.equal(n.type, 'note');
  assert.match(n.title, /深海浅说/);
  assert.match(n.excerpt, /意大利科学院/);
  assert.equal(n.author, '某同学');
  assert.equal(n.notebook, '公开笔记');
  assert.equal(n.createdAt, '2025-02-22T10:54:54.000Z');
  assert.match(n.url, /^https:\/\/noteyd\.chaoxing\.com\/pc\//);
});

test('页面里的 {{data.x}} 模板块不能被当成笔记（夹具里有两块）', () => {
  const r = parseNotesFeed(fixture);
  for (const n of r.notes) {
    assert.ok(!/\{\{/.test(n.title + n.excerpt + n.author + n.notebook), `模板泄漏成笔记：${n.title}`);
  }
  // 直接统计：页面里 li 容器 4 个，只有 1 个是真笔记
  const containers = (fixture.match(/<li class="dataBody_td dataBody_item"/g) || []).length;
  assert.equal(containers, 5, '夹具结构变了，先更新判据');
  assert.equal(r.total, 1, '5 个容器里应只剩 1 条真笔记（其余是模板块）');
});

test('url 取 .li_link，不是块里第一个 href（那个是笔记本文件夹）', () => {
  const r = parseNotesFeed(fixture);
  assert.ok(!r.notes[0].url.includes('myNotebooksLatest'), '取到了文件夹链接');
  assert.ok(r.notes[0].url.endsWith(r.notes[0].uuid), 'url 应以条目 uuid 结尾');
});

// 负控 1：空页面 → ok:false（不能返回空数组冒充「没有笔记」）
test('负控：空串必须 ok:false 且说明原因', () => {
  const r = parseNotesFeed('');
  assert.equal(r.ok, false);
  assert.match(r.reason, /空页面/);
  assert.deepEqual(r.notes, []);
});

// 负控 2：有容器但没 uuid（结构变了）→ ok:false
test('负控：容器在但没 uuid，必须判失败而不是「0 条笔记」', () => {
  const html = '<ul><li class="dataBody_td dataBody_item" type="note"><div class="li_title"><span class="li_title_text">标题</span></div></li></ul>';
  const r = parseNotesFeed(html);
  assert.equal(r.ok, false);
  assert.match(r.reason, /没有一条带 uuid/);
});

// 负控 3：把选择器改坏 → 必须报「没有条目容器」，不能静默返回 ok
test('负控：选择器全不匹配时明确报「没有容器」', () => {
  const r = parseNotesFeed('<html><body><div>完全没有笔记结构</div></body></html>');
  assert.equal(r.ok, false);
  assert.match(r.reason, /没有笔记条目容器/);
});

test('非字符串输入不抛异常，按空页面处理', () => {
  for (const bad of [null, undefined, 0, {}]) {
    const r = parseNotesFeed(bad);
    assert.equal(r.ok, false);
  }
});
