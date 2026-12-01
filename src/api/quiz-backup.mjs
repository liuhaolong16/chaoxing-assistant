/**
 * 交卷前的本地留底（崩溃恢复用）。
 *
 * 依据（2026-10-26 #学习通崩了# 的公开报道）：
 *   「答题过程中系统直接中断退出」「学生卡在作业提交的最后一步时遭遇系统崩溃，
 *     此前编辑的内容全部丢失」。
 * 平台不会替你保存答案，所以交卷动作**之前**先把「题目 + 我的答案」写成本地文件；
 * 崩了就用 `--answers <文件>` 重放，不用重新想一遍。
 *
 * 只写本地、不上传；不含密码/cookie。
 */
import fs from 'node:fs';
import path from 'node:path';

/** 纯函数：留底对象（固定字段，便于以后 `--answers` 直接吃）。 */
export function makeBackup({ url = '', kid = null, answers = {}, questions = [], now = Date.now(), note = '' } = {}) {
  return {
    schema: 'cxstudy.quiz-backup.v1',
    savedAt: new Date(now).toISOString(),
    url,
    kid,
    answers,
    // 题目也存：重放时能对照「这题当时问的是什么」
    questions: (questions || []).map((q) => ({
      no: q.no ?? q.index ?? null,
      stem: q.stem || q.title || '',
      options: q.options || [],
    })),
    note,
    reSubmitHint: `cxa quiz --url "<同一个入口URL>" --submit '${JSON.stringify(answers)}' --yes`,
  };
}

/** 纯函数：文件名（时间戳到秒，便于人找；不含非法字符）。 */
export function backupName(now = Date.now(), tag = '') {
  const d = new Date(now);
  const p = (n) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  const safeTag = String(tag || '').replace(/[\\/:*?"<>|\s]/g, '_').slice(0, 40);
  return `quiz-${stamp}${safeTag ? '-' + safeTag : ''}.json`;
}

/** 写盘：返回绝对路径。目录不存在会建。权限/磁盘错误照常抛，交给调用方报。 */
export function writeBackup(dir, payload, now = Date.now(), tag = '') {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, backupName(now, tag));
  fs.writeFileSync(file, JSON.stringify(payload, null, 2), 'utf8');
  return file;
}

/**
 * 纯函数：把各种「答案文件」统一成 { 题号: 'AB' }。
 * 认三种（都实测见过）：
 *   ① 本工具留底：{schema, answers:{ "1":"A" }}
 *   ② 协议格式：{ by, answers:[{no, letters:[]}] }
 *   ③ 手写扁平：{ "1":"B", "2":"AD" }
 * 认不出就是认不出 —— 返回空对象 + reason，不猜。
 */
export function answersFromDoc(doc) {
  const obj = doc && typeof doc === 'object' ? doc : null;
  if (!obj) return { answers: {}, reason: '不是对象' };

  const push = (map, rawNo, rawLetters) => {
    const no = Number(rawNo);
    if (!Number.isFinite(no) || no <= 0) return;
    if (!rawLetters) return;
    map[no] = Array.isArray(rawLetters) ? rawLetters.join('') : String(rawLetters);
  };

  if (obj.schema === 'cxstudy.quiz-backup.v1') {
    const answers = {};
    for (const [k, v] of Object.entries(obj.answers || {})) push(answers, k, v);
    return { answers, source: 'backup', savedAt: obj.savedAt || null };
  }
  if (Array.isArray(obj.answers)) {
    const answers = {};
    for (const a of obj.answers) push(answers, a && a.no, a && (a.letters || a.answer));
    return { answers, source: 'protocol', by: obj.by || null };
  }
  const answers = {};
  for (const [k, v] of Object.entries(obj)) {
    if (/^(by|createdAt|answersSchema|note|schema|savedAt|url|kid|questions|reSubmitHint)$/.test(k)) continue;
    push(answers, k, v);
  }
  return { answers, source: 'flat' };
}

export function readBackup(file) {
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (raw && raw.schema === 'cxstudy.quiz-backup.v1' && raw.answers) return { ok: true, data: raw };
  // 兼容：直接给一个 {题号: 选项} 的对象
  if (raw && typeof raw === 'object' && !Array.isArray(raw) && Object.values(raw).every((v) => typeof v === 'string')) {
    return { ok: true, data: { answers: raw, legacy: true } };
  }
  return { ok: false, reason: '不是本工具的留底格式（缺 schema/answers）' };
}
