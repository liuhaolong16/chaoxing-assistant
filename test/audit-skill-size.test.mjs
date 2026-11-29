/**
 * Skill 长度门（skill-size）的单测。
 *
 * 为什么要有这条门：SKILL.md 是「模型每次都要读的手册」。
 * 曾经 435 行，里面写着模型早知道的通用步骤；脱水到 220 行之后，
 * 如果没有门，它会慢慢长回去——而这种「长回去」没有任何测试会红。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SKILL_LIMITS, auditSkillSize } from '../src/audit/rules.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKILL_FILE = 'dsh/skills/cxstudy/SKILL.md';
const docs = (text) => [{ file: SKILL_FILE, text }];
const verdictOf = (r) => r.results[0].verdict;

test('阈值是 300 行 / 9000 字符（改阈值必须在提交信息里说明理由）', () => {
  assert.equal(SKILL_LIMITS.maxLines, 300);
  assert.equal(SKILL_LIMITS.maxChars, 9000);
});

test('真实 SKILL 必须在限内', () => {
  const text = fs.readFileSync(path.join(ROOT, SKILL_FILE), 'utf8');
  const r = auditSkillSize(docs(text));
  assert.equal(verdictOf(r), 'pass', `真实 SKILL 超限了：${r.results[0].detail}`);
});

test('负控：多一行就必须 fail（门会真翻转）', () => {
  const base = fs.readFileSync(path.join(ROOT, SKILL_FILE), 'utf8');
  const padded = `${base}\n${'\n'.repeat(SKILL_LIMITS.maxLines)}`;
  const r = auditSkillSize(docs(padded));
  assert.equal(verdictOf(r), 'fail');
  assert.match(r.results[0].detail, /行 > 300/);
});

test('负控：多一个字符也必须 fail', () => {
  const r = auditSkillSize(docs('a'.repeat(SKILL_LIMITS.maxChars + 1)));
  assert.equal(verdictOf(r), 'fail');
  assert.match(r.results[0].detail, /字符 > 9000/);
});

test('刚好等于阈值算通过（边界不冤枉）', () => {
  const r = auditSkillSize(docs('a'.repeat(SKILL_LIMITS.maxChars)));
  assert.equal(verdictOf(r), 'pass');
});

test('读不到 SKILL 时是 skip（判不了），不是 pass', () => {
  const r = auditSkillSize([]);
  assert.equal(verdictOf(r), 'skip');
  assert.match(r.results[0].detail, /判不了/);
});
