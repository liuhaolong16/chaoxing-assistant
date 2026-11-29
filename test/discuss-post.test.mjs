/**
 * 发帖载荷构造（`buildPostPayload`）单测——**不碰网络，纯函数**。
 *
 * 为什么要单测这个：发帖是**不可逆对外动作**。
 * 一旦字段拼错，第一次真发就是「发出一条空帖」或 400，
 * 而这两种在 dry-run 阶段都看不出来（dry-run 只证明字段读到了，不证明平台会收）。
 * 所以至少要卡住三件确定的事：标题/正文不能空、缺 bbsEnc 就拒发、不改平台字段名。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPostPayload, maskPayload } from '../src/api/discuss.mjs';

/** 2026-11-30 从真实讨论页读到的字段（值已换成占位，字段名与结构是真实的） */
const REAL_FIELDS = {
  title: '',
  clazzid: '156629595',
  courseId: '267840448',
  ut: 's',
  folderId: '',
  folderName: '',
  attachmentFile: '',
  chooseClazzId: '156629595',
  cpi: '408361568',
  openc: '030f0f3aae76467f13161d6f81b5367b',
  bbsEnc: '8cba3c00000000000000000000000000',
  content: '',
};

test('正常构造：标题/正文覆盖进去，平台字段原样保留', () => {
  const r = buildPostPayload(REAL_FIELDS, { title: '  实验报告问题  ', content: '  第三步怎么做？  ' });
  assert.equal(r.ok, true);
  assert.equal(r.payload.title, '实验报告问题', '标题要去首尾空白');
  assert.equal(r.payload.content, '第三步怎么做？');
  assert.equal(r.payload.bbsEnc, REAL_FIELDS.bbsEnc, '签名必须原样带上');
  assert.equal(r.payload.chooseClazzId, '156629595');
  assert.equal(r.payload.attachmentFile, '', '附件留空，不默认晒文件');
});

test('**负控**：标题为空就拒（不发空标题帖）', () => {
  const r = buildPostPayload(REAL_FIELDS, { title: '   ', content: '正文' });
  assert.equal(r.ok, false);
  assert.match(r.reason, /标题不能为空/);
});

test('**负控**：正文为空就拒', () => {
  const r = buildPostPayload(REAL_FIELDS, { title: '标题', content: '' });
  assert.equal(r.ok, false);
  assert.match(r.reason, /正文不能为空/);
});

test('**负控**：没有 bbsEnc 签名就拒（不盲发）', () => {
  const { bbsEnc, ...withoutEnc } = REAL_FIELDS;
  const r = buildPostPayload(withoutEnc, { title: '标题', content: '正文' });
  assert.equal(r.ok, false);
  assert.match(r.reason, /bbsEnc/);
});

test('打码：签名类字段只露前 6 位 + 长度，正文不动', () => {
  const m = maskPayload(REAL_FIELDS);
  assert.match(m.bbsEnc, /^8cba3c…\(32 字符\)$/);
  assert.match(m.openc, /^030f0f…\(32 字符\)$/);
  assert.equal(m.courseId, '267840448', '非签名类字段不打码');
  assert.equal(m.content, '', '正文不动');
});
