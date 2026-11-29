import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { QUICKSTART_LIMITS, auditEntryDocs } from '../src/audit/rules.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const realQuickstart = () => fs.readFileSync(path.join(ROOT, 'QUICKSTART.md'), 'utf8');
const docs = (text) => [{ file: 'QUICKSTART.md', text }];

test('真实的 QUICKSTART 必须是绿的（尺寸 + 三条主线）', () => {
  const r = auditEntryDocs(docs(realQuickstart()));
  assert.equal(r.fail, 0, `入口门红了：${r.results.map((x) => x.detail).join(' / ')}`);
  assert.equal(r.pass, 2);
});

test('缺文件 → 红（不是 skip，不能「没有就跳过」）', () => {
  const r = auditEntryDocs([{ file: 'README.md', text: 'x' }]);
  assert.equal(r.fail, 1);
  assert.equal(r.results[0].ruleId, 'quickstart-exists');
});

test('超长 → 红（这是「入口又会膨胀回去」的负控）', () => {
  const long = realQuickstart() + '\n' + '填充'.repeat(QUICKSTART_LIMITS.maxChars);
  const r = auditEntryDocs(docs(long));
  const size = r.results.find((x) => x.ruleId === 'quickstart-size');
  assert.equal(size.verdict, 'fail');
  assert.match(size.detail, /入口膨胀了/);
});

test('漏掉刷课（主功能）→ 红', () => {
  const stripped = realQuickstart().replace(/cxa play[^\n]*\n/g, '');
  const r = auditEntryDocs(docs(stripped));
  const content = r.results.find((x) => x.ruleId === 'quickstart-content');
  assert.equal(content.verdict, 'fail');
  assert.match(content.detail, /cxa play/);
});

test('`node src/cli.mjs setup` 这种写法也算提到 setup（刚 clone 时还没有 cxa）', () => {
  const onlyNodeForm = 'node src/cli.mjs setup\ncxa auth status\ncxa play --cid 1 --clz 2\n';
  const r = auditEntryDocs(docs(onlyNodeForm));
  assert.equal(r.fail, 0, r.results.map((x) => x.detail).join(' / '));
});
