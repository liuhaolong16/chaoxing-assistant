// 四条 P1 的回归锁：每条都对应一个「用户/AI 会按错的预期行动」的具体后果。
import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runGates } from '../src/gates/index.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const run = (args) => spawnSync(process.execPath, [path.join(ROOT, 'src/cli.mjs'), ...args], {
  cwd: ROOT,
  encoding: 'utf8',
  timeout: 120_000,
});

test('P1-a `--json` 失败态必须是 JSON（不是人话、不是空输出）', () => {
  const r = run(['chapters', '--course', '这门课不存在zzz', '--json']);
  assert.equal(r.status, 1, '失败必须非 0 退出');
  const text = (r.stdout || '').trim();
  assert.ok(text.startsWith('{'), `stdout 必须是 JSON，实际是：${text.slice(0, 80)}`);
  const j = JSON.parse(text);
  assert.equal(j.ok, false);
  assert.equal(typeof j.error, 'string');
  assert.ok(j.error.length > 0);
});

test('P1-a 文本模式保持人话（stdout 空、原因在 stderr）', () => {
  const r = run(['chapters', '--course', '这门课不存在zzz']);
  assert.equal(r.status, 1);
  assert.equal((r.stdout || '').trim(), '');
  assert.match(r.stderr || '', /没找到课程|✖/);
});

test('P1-c target 门必须在结果里显形（没给参数 = skip，不是消失）', async () => {
  const rs = await runGates({ only: ['target'], context: {} });
  assert.equal(rs.length, 1, 'target 门被要了就必须有一条结果');
  assert.equal(rs[0].id, 'target');
  assert.equal(rs[0].status, 'skip', '没给 --cid/--clz 是「不适用」，不是通过也不是红');
  assert.match(rs[0].message, /不是通过/);
});

test('P1-c 给了参数但课程不存在 → fail（这条以前永远走不到）', async () => {
  const rs = await runGates({ only: ['target'], context: { courseId: 1, classId: 2 } });
  assert.equal(rs.length, 1);
  assert.equal(rs[0].id, 'target');
  assert.ok(['fail', 'skip'].includes(rs[0].status), '要么红要么判不了，不能静默省略');
});

test('P1-b audit 的 ok 与退出码必须一致（有 skip 就不能 ok）', () => {
  const r = run(['audit', '--json']);
  const j = JSON.parse((r.stdout || '{}').trim() || '{}');
  assert.equal(typeof j.ok, 'boolean');
  if (j.skip > 0) {
    assert.equal(j.ok, false, 'skip 表示判不了，不能算 ok');
    assert.equal(r.status, 3, '有 skip 无红 → 退出码 3（与 cxa check 同一套）');
  } else if (j.fail > 0) {
    assert.equal(j.ok, false);
    assert.equal(r.status, 1);
  } else {
    assert.equal(j.ok, true);
    assert.equal(r.status, 0);
  }
});

test('P1-b `--json` 时 stdout 只能是 JSON（进度旁白走 stderr）', () => {
  const r = run(['audit', '--json']);
  const text = (r.stdout || '').trim();
  assert.ok(text.startsWith('{'), `stdout 被污染了：${text.slice(0, 80)}`);
  assert.doesNotThrow(() => JSON.parse(text));
});
