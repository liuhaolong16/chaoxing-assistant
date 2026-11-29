/**
 * 只读命令的探针用例表（供 probe-commands / probe-json-contract 共用）。
 *
 * 约定：[能力 id, 参数数组]。参数里统一带 --json，以便检查「机器可读」契约。
 * 课程 id 用真实值（探针需要真实数据才作数）。
 */
export const COURSE_HY = { cid: '267033648', clz: '154532263' };
export const COURSE_YQ = { cid: '266357324', clz: '152673108' };
export const COURSE_XQ = { cid: '265861871', clz: '151346403' };

export const CASES = [
  ['courses', ['--json']],
  ['chapters', ['--cid', COURSE_HY.cid, '--clz', COURSE_HY.clz, '--json']],
  ['stats', ['--cid', COURSE_HY.cid, '--clz', COURSE_HY.clz, '--json']],
  ['signin', ['--cid', COURSE_HY.cid, '--clz', COURSE_HY.clz, '--json']],
  ['today', ['--json']],
  ['work', ['--cid', COURSE_YQ.cid, '--clz', COURSE_YQ.clz, '--json']],
  ['examlist', ['--cid', COURSE_XQ.cid, '--clz', COURSE_XQ.clz, '--json']],
  ['score', ['--cid', COURSE_YQ.cid, '--clz', COURSE_YQ.clz, '--json']],
  ['pbl', ['--cid', COURSE_HY.cid, '--clz', COURSE_HY.clz, '--json']],
  ['exams', ['--json']],
  ['notices', ['--json']],
  ['materials', ['--cid', COURSE_HY.cid, '--clz', COURSE_HY.clz, '--json']],
  ['schedule', ['--json']],
  ['plan', ['--json']],
  ['brief', ['--json']],
  ['pan', ['--json']],
  ['doctor', ['--cid', COURSE_HY.cid, '--clz', COURSE_HY.clz, '--json']],
  ['check', ['--cid', COURSE_HY.cid, '--clz', COURSE_HY.clz, '--json']],
  ['audit', ['--json']],
  ['library', ['--json']],
];
