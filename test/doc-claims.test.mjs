// doc-claims 的判据：文档说「没有某模块」时，要么真的没有，要么必须被抓出来。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { claimedMissing, auditDocs, nearMatch } from '../scripts/doc-claims.mjs';

test('抽得出「无 src/api/x.mjs」「没有 x.mjs」「不存在 x.mjs」', () => {
  const t = '无 `src/api/discussion.mjs`、无命令；没有 group.mjs；不存在 note.mjs';
  const got = claimedMissing(t).sort();
  assert.deepEqual(got, ['discussion', 'group', 'note']);
});

test('正常句子里的「没有」不误伤（没有 .mjs 的不算）', () => {
  assert.deepEqual(claimedMissing('这里没有数据'), []);
  assert.deepEqual(claimedMissing('课程列表为空，没有内容'), []);
});

function tmpDocs(docs, apiFiles) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'docclaims-'));
  const docsDir = path.join(root, 'docs');
  const apiDir = path.join(root, 'src', 'api');
  fs.mkdirSync(docsDir, { recursive: true });
  fs.mkdirSync(apiDir, { recursive: true });
  for (const [name, text] of Object.entries(docs)) fs.writeFileSync(path.join(docsDir, name), text, 'utf8');
  for (const f of apiFiles) fs.writeFileSync(path.join(apiDir, f), '// x', 'utf8');
  return { docsDir, apiDir };
}

test('文档说没有、实际也没有 → exists=false（不算过期）', () => {
  const { docsDir, apiDir } = tmpDocs({ 'A.md': '无 `src/api/group.mjs`' }, ['discuss.mjs']);
  const rows = auditDocs({ docsDir, apiDir });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].exists, false);
});

// 负控：这正是 NOT-DONE.md 犯过的错（说没有 discussion.mjs，其实有 discuss.mjs）
test('负控：文档说没有、实际有同名模块 → exists=true（必须报过期）', () => {
  const { docsDir, apiDir } = tmpDocs({ 'A.md': '无 `src/api/materials.mjs`' }, ['materials.mjs']);
  const rows = auditDocs({ docsDir, apiDir });
  assert.equal(rows[0].exists, true, '同名模块存在时必须判过期');
});

test('近似名（discussion vs discuss）要被 nearMatch 抓到', () => {
  const { apiDir } = tmpDocs({}, ['discuss.mjs', 'notices.mjs']);
  assert.deepEqual(nearMatch('discussion', apiDir), ['discuss']);
  assert.deepEqual(nearMatch('group', apiDir), [], '差太远的不许乱报');
});
