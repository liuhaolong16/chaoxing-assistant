/**
 * 只读命令的探针用例表（供 probe-commands / probe-json-contract 共用）。
 *
 * 约定：[能力 id, 参数数组, 期望形态]。
 * 期望形态只断言**结构/类型**，不断言具体数值——数值会随数据变，断言它会让探针天天红。
 *   { ok: true }         → 输出 JSON 的 ok 字段必须是 true
 *   { arrays: ['a'] }    → 顶层 a 必须是数组（可以为空数组）
 *   { numbers: ['n'] }   → 顶层 n 必须是数字
 * 没有 expect 的条目表示「该命令不提供结构化输出」（只检查 stdout 是合法 JSON）。
 */
export const COURSE_HY = { cid: '267033648', clz: '154532263' };
export const COURSE_YQ = { cid: '266357324', clz: '152673108' };
export const COURSE_XQ = { cid: '265861871', clz: '151346403' };

export const CASES = [
  ['courses', ['--json'], { arrays: ['courses'] }],
  ['chapters', ['--cid', COURSE_HY.cid, '--clz', COURSE_HY.clz, '--json'], { ok: true, arrays: ['chapters'] }],
  ['stats', ['--cid', COURSE_HY.cid, '--clz', COURSE_HY.clz, '--json'], { ok: true, numbers: ['totalStudents', 'myRank', 'done', 'total'] }],
  ['signin', ['--cid', COURSE_HY.cid, '--clz', COURSE_HY.clz, '--json'], { ok: true, arrays: ['ongoing', 'finished'] }],
  ['today', ['--json'], { arrays: ['lessons', 'exams', 'work'], numbers: ['workTotal', 'examTotal'] }],
  ['work', ['--cid', COURSE_YQ.cid, '--clz', COURSE_YQ.clz, '--json'], { ok: true, arrays: ['works'] }],
  ['examlist', ['--cid', COURSE_XQ.cid, '--clz', COURSE_XQ.clz, '--json'], { ok: true, arrays: ['exams'] }],
  ['score', ['--cid', COURSE_YQ.cid, '--clz', COURSE_YQ.clz, '--json'], { ok: true }],
  // --csv 分支：与 --json 同用时「写文件 + 出 JSON 摘要」，产物落 .probe-tmp（已 gitignore）
  ['score', ['--all', '--limit', '2', '--csv', '.probe-tmp', '--json'], { ok: true }],
  ['pbl', ['--cid', COURSE_HY.cid, '--clz', COURSE_HY.clz, '--json'], { ok: true }],
  ['inbox', ['--json'], { ok: true, arrays: ['messages'] }],
  ['exams', ['--json'], { ok: true, arrays: ['exams'] }],
  ['notices', ['--json'], { ok: true, arrays: ['notices'] }],
  ['materials', ['--cid', COURSE_HY.cid, '--clz', COURSE_HY.clz, '--json'], null],
  ['schedule', ['--json'], { ok: true }],
  ['plan', ['--json'], null],
  ['brief', ['--json'], { ok: true }],
  ['pan', ['--json'], null],
  // doctor 的 `ok` 现在是「全部判过且全绿」（与 check/audit 同一口径，第五位评审 P1）。
  // 带课参数时仍可能有 1 行 skip（扩展心跳 extalive）→ ok:false、exit=3，这是**正确**的诚实状态。
  // 所以这里只断结构与退出码集合，不断言 ok:true。
  ['doctor', ['--cid', COURSE_HY.cid, '--clz', COURSE_HY.clz, '--json'], { arrays: ['rows'], allowedExits: [0, 3, 4] }],
  // check 的 `ok` 现在是「全部判据都真判过且全绿」——没登录时必然 false。
  // 这条探针验的是「命令能路由、JSON 形态对」，不该被环境决定的门结果绑架，所以只断 gates 数组。
  // allowedExits 放行 4：那是「没有红项但有门判不了」，是 check 该有的诚实退出码。
  ['check', ['--cid', COURSE_HY.cid, '--clz', COURSE_HY.clz, '--json'], { arrays: ['gates'], allowedExits: [0, 4] }],
  // audit 的 3 = 「有门判不了」（跳过不算通过），与 check 的 4 同族；不放行会把诚实退出码判成失败。
// audit 是三态命令：有门判不了时它诚实给 ok=false + status=unjudged + fail=0（退出码 3）。
// 所以断言不是 ok:true，而是「没有 fail 且 status 落在 clean|unjudged」。
// 注意 status 的真实枚举是 clean/red/unjudged（cli.mjs:3292）——写 ok 是死值、漏 clean 会在全判绿时误报。
['audit', ['--json'], { zeroFields: ['fail'], oneOf: { status: ['clean', 'unjudged'] }, allowedExits: [0, 3] }],
  ['library', ['--json'], null],
];

/** 检查一份已解析的输出是否符合期望形态；返回错误描述数组（空数组=通过）。 */
export function checkExpect(json, expect) {
  const errs = [];
  if (!expect) return errs;
  if (expect.ok && json.ok !== true) errs.push(`ok=${JSON.stringify(json.ok)}（期望 true）`);
  for (const k of expect.arrays || []) {
    if (!Array.isArray(json[k])) errs.push(`${k} 不是数组（${typeof json[k]}）`);
  }
  for (const k of expect.numbers || []) {
    if (typeof json[k] !== 'number') errs.push(`${k} 不是数字（${typeof json[k]}）`);
  }
  // 三态命令（audit / check / doctor）不能说「ok 必须是 true」——它们诚实的输出可能是 ok=false。
  // zeroFields：这些计数必须为 0（例如 fail）；oneOf：这个字段必须落在给定集合里（例如 status）。
  for (const k of expect.zeroFields || []) {
    if (json[k] !== 0) errs.push(`${k}=${JSON.stringify(json[k])}（期望 0）`);
  }
  for (const [k, allowed] of Object.entries(expect.oneOf || {})) {
    if (!allowed.includes(json[k])) errs.push(`${k}=${JSON.stringify(json[k])}（期望 ${allowed.join('/')}）`);
  }
  return errs;
}
