/**
 * 「要不要提示加 --headed」的判定单测。
 *
 * 为什么值得单独测：这条提示的两种坏法都不容易发现 ——
 * **太吵**（刚跑 10 秒就念一句）和**永不触发**（条件写反，等于没做）。
 * 而真跑一次 play 要几分钟 + 登录态，测不起，所以判定被抽成纯函数。
 *
 * 背景（实测）：同学后台跑了十几分钟，屏幕上一片空白、也没有任何提示，
 * 只能问「我咋看不到页面」。这条提示就是为了让那种沉默变成一句话。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shouldHintHeaded, hintLines, DEFAULT_MIN_ELAPSED_MS } from '../src/play/hint.mjs';

/** 一个"确实该提示"的基准场景，其他用例在它上面改一个字段 */
const base = {
  headed: false,
  elapsedMs: DEFAULT_MIN_ELAPSED_MS, // 正好到阈值
  handled: 3,
  delta: 0,
};

test('该提示：后台跑 + 等够久 + 提交了活 + 计数没涨', () => {
  assert.equal(shouldHintHeaded(base), true);
});

test('不该提示：已经是 --headed（已经有窗口，再念一句就是废话）', () => {
  assert.equal(shouldHintHeaded({ ...base, headed: true }), false);
});

test('不该提示：计数涨了（说明它在正常工作）', () => {
  assert.equal(shouldHintHeaded({ ...base, delta: 1 }), false);
  assert.equal(shouldHintHeaded({ ...base, delta: -1 }), false); // 掉也是变化，别归因到"看不见"
});

test('不该提示：还没到 3 分钟（用户还在预期之内，提示就是噪音）', () => {
  assert.equal(shouldHintHeaded({ ...base, elapsedMs: DEFAULT_MIN_ELAPSED_MS - 1 }), false);
  assert.equal(shouldHintHeaded({ ...base, elapsedMs: 0 }), false);
});

test('不该提示：什么都没提交（handled=0 时不该把"没干活"归因成"看不见"）', () => {
  assert.equal(shouldHintHeaded({ ...base, handled: 0 }), false);
});

test('边界：正好等于阈值算到（>= 而不是 >）', () => {
  assert.equal(shouldHintHeaded({ ...base, elapsedMs: DEFAULT_MIN_ELAPSED_MS }), true);
});

test('空参 / undefined 不抛，且一律判不提示（缺省必须偏保守）', () => {
  assert.equal(shouldHintHeaded(), false);
  assert.equal(shouldHintHeaded(undefined), false);
  assert.equal(shouldHintHeaded({}), false);
});

test('hintLines：给的命令带上了 cid / clz 与 --headed，可直接复制执行', () => {
  const lines = hintLines({ courseId: 266139280, classId: 158240142 });
  const all = lines.join('\n');
  assert.match(all, /--headed/);
  assert.match(all, /--cid 266139280/);
  assert.match(all, /--clz 158240142/);
  // 不许出现「看不到」这种没教怎么做的空话之外的误导：至少要给出可执行命令
  assert.match(all, /cxa play/);
});
