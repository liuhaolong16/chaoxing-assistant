/**
 * 讨论区解析（`parseDiscussText`）单测。
 *
 * 三条必须守住的界线：
 *   1. **空态 ≠ 没进去**：`empty:true`（真没有帖子）与 `ok:false`（页面没看懂）是两件事，
 *      混成一个空数组就是假绿。
 *   2. **没样本不猜字段**：条目区有内容时只回 `unparsed` 原文，`items` 保持空。
 *   3. **畸形输入不抛**：null / 数字 / 对象 / 空数组都要返回 ok:false，而不是崩。
 *
 * 夹具来源：`2026-11-30` 本机真跑 4 门课的讨论页正文（都是「加载正常但 0 条」）。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDiscussText } from '../src/api/discuss.mjs';

/** 真实空讨论页的**结构**（学校名与姓名已脱敏；只保留判据用得到的结构标志） */
const REAL_EMPTY = [
  '某大学 某某 首页 任务 统计 资料 通知 作业 考试 分组任务(PBL) 讨论 体验新版',
  '某课程-讨论',
  '回复我的 我的话题 全部话题 取消 确定 添加图片 添加附件 添加录音',
].join(' ');

test('空态：工具栏在、条目区空 → ok:true + empty:true', () => {
  const r = parseDiscussText(REAL_EMPTY);
  assert.equal(r.ok, true);
  assert.equal(r.empty, true);
  assert.deepEqual(r.items, []);
  assert.match(r.note, /还没有讨论/);
});

test('**负控**：没有工具栏标志 → ok:false（不许冒充空态）', () => {
  const r = parseDiscussText('请登录 chaoxing.com 后重试');
  assert.equal(r.ok, false);
  assert.match(r.reason, /结构可能变了/);
  assert.notEqual(r.empty, true, '没进去不能说成「没有讨论」');
});

test('正文为空 → ok:false 并说明原因', () => {
  const r = parseDiscussText('');
  assert.equal(r.ok, false);
  assert.match(r.reason, /正文为空/);
});

test('条目区有内容 → 给 unparsed 原文，但不产出 items（没样本不猜字段）', () => {
  const text = '全部话题 张三 2026-11-01 这个实验的第三步怎么做？ 回复(2) 添加图片 添加附件';
  const r = parseDiscussText(text);
  assert.equal(r.ok, true);
  assert.equal(r.empty, false);
  assert.deepEqual(r.items, [], '没有真实条目样本前不产出 items');
  assert.ok(r.unparsed.includes('张三'), '原文必须原样交出来');
});

test('畸形输入一律不抛异常，返回 ok:false', () => {
  for (const bad of [null, undefined, 123, {}, []]) {
    const r = parseDiscussText(bad);
    assert.equal(r.ok, false, `输入 ${JSON.stringify(bad)} 应判 ok:false`);
  }
});
