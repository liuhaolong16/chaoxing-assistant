/**
 * 错题本（本地，append-only JSONL）。
 *
 * 为什么自己记而不是从平台抓：学习通作业/测验页**不给逐题对错**（只给总分与等级），
 * 章节测验的答案也只有交卷后才在回顾页零散出现。所以错题靠两条路进来：
 *   ① 人/AI 在看过题之后用 `add` 记一条（知道对错来源，最准）
 *   ② `import` 批量导入一份 JSON（例如 quiz dump + 自己的答案对照）
 * 不假装能自动抓全量对错 —— 那是假数据。
 *
 * 复习排期用 Leitner 盒子（1/2/3/4 次→间隔 1/3/7/15 天），不引入 SM-2：
 * 学生要的是「今天该看哪几道」，不是算法漂亮。
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

/** 盒子 → 下次间隔（天）。box=0 表示刚记下，当天/次日就该看一次。 */
export const BOX_DAYS = [1, 3, 7, 15, 30];

/**
 * 去重键：同一门课的同一题干算一条。
 * 规范化 = **删掉所有空白** + 大小写不敏感：题干里最常见的差异是课件复制带来的换行/多余空格
 * （「原子吸收法 的原理」vs「原子吸收法的原理」），折叠成单空格并不能把这两种变成同一条。
 */
export function wrongKey({ course = '', q = '' } = {}) {
  const norm = (s) => String(s || '').replace(/\s+/g, '').toLowerCase();
  return crypto.createHash('sha256').update(norm(course) + '\u0000' + norm(q)).digest('hex').slice(0, 16);
}

const DAY = 86400000;

/**
 * 纯函数：算下一条复习时间。
 * 答对一次 → 盒子 +1（最多到 BOX_DAYS 末尾）；答错 → 回到盒子 0（隔天再看）。
 */
export function nextReview(record, { correct, now = Date.now() } = {}) {
  const box = correct ? Math.min(BOX_DAYS.length - 1, (Number(record.box) || 0) + 1) : 0;
  return { box, dueAt: now + BOX_DAYS[box] * DAY, lastReviewedAt: now };
}

/** 纯函数：到期的那些（dueAt <= now），按到期时间升序；没有 dueAt 的排最后。 */
export function dueWrongs(records, now = Date.now()) {
  const due = [];
  const rest = [];
  for (const r of records || []) {
    if (typeof r.dueAt === 'number' && r.dueAt <= now) due.push(r);
    else rest.push(r);
  }
  due.sort((a, b) => a.dueAt - b.dueAt || String(a.q).localeCompare(String(b.q)));
  rest.sort((a, b) => (a.dueAt || Infinity) - (b.dueAt || Infinity));
  return { due, rest };
}

/** 纯函数：统计（按课聚合 + 总览）。 */
export function wrongStats(records, now = Date.now()) {
  const byCourse = new Map();
  let dueCount = 0;
  let reviewed = 0;
  for (const r of records || []) {
    const c = r.course || '(未标课程)';
    const e = byCourse.get(c) || { course: c, total: 0, due: 0, wrongStreak: 0 };
    e.total += 1;
    if (typeof r.dueAt === 'number' && r.dueAt <= now) e.due += 1;
    if (Number(r.box) === 0) e.wrongStreak += 1;
    byCourse.set(c, e);
    if (typeof r.dueAt === 'number' && r.dueAt <= now) dueCount += 1;
    if (Number(r.lastReviewedAt)) reviewed += 1;
  }
  const courses = [...byCourse.values()].sort((a, b) => b.due - a.due || b.total - a.total);
  return { total: (records || []).length, due: dueCount, reviewed, courses };
}

/** 读整个文件；文件不存在 → 空数组（不是错误）。坏行跳过并计数，不静默吞。 */
export function readWrongs(file) {
  if (!fs.existsSync(file)) return { records: [], badLines: 0 };
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter((l) => l.trim());
  const records = [];
  let badLines = 0;
  for (const l of lines) {
    try {
      records.push(JSON.parse(l));
    } catch {
      badLines += 1;
    }
  }
  return { records, badLines };
}

function append(file, rec) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify(rec) + '\n', 'utf8');
}

/**
 * 追加一条错题（同 key 已存在则**不新增**，返回 {added:false, existing}）。
 * 不覆盖旧记录：append-only 才能回看自己错了几次。
 */
export function addWrong(file, input, now = Date.now()) {
  const { records } = readWrongs(file);
  const key = wrongKey(input);
  const existing = records.find((r) => r.key === key);
  if (existing) return { ok: true, added: false, existing, key };
  const rec = {
    key,
    course: input.course || '',
    q: String(input.q || '').trim(),
    options: Array.isArray(input.options) ? input.options : undefined,
    right: input.right || '',
    mine: input.mine || '',
    note: input.note || '',
    tags: Array.isArray(input.tags) ? input.tags : [],
    box: 0,
    createdAt: now,
    dueAt: now + BOX_DAYS[0] * DAY,
  };
  if (!rec.q) return { ok: false, reason: '题干是空的（--q）' };
  append(file, rec);
  return { ok: true, added: true, record: rec, key };
}

/** 记一次复习结果：写一条 review 记录（append-only），并回填该题的 box/dueAt。 */
export function reviewWrong(file, key, correct, now = Date.now()) {
  const { records } = readWrongs(file);
  const rec = records.find((r) => r.key === key);
  if (!rec) return { ok: false, reason: '没找到这条错题（key 不对？先用 cxa wrongs list 看）' };
  const next = nextReview(rec, { correct, now });
  const updated = { ...rec, ...next, reviewCount: (rec.reviewCount || 0) + 1 };
  // append-only：把「最新状态」追加一条带 sameKey 的记录；读取时后者覆盖前者
  append(file, { ...updated, _update: true });
  return { ok: true, record: updated };
}

/** 合并成「每条错题的最新状态」：后续带 _update 的记录覆盖先前的。 */
export function foldWrongs(records) {
  const m = new Map();
  for (const r of records || []) {
    if (!r.key) continue;
    const prev = m.get(r.key);
    m.set(r.key, prev ? { ...prev, ...r } : r);
  }
  return [...m.values()];
}
