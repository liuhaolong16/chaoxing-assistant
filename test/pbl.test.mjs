import test from 'node:test';
import assert from 'node:assert/strict';

import { parsePblText } from '../src/api/pbl.mjs';

/** 夹具取自 2026-11-29 真实页面（已脱敏课程名）。 */
const NO_TASK = '某课程(专业课)-理论002 打开旧版 暂无任务';

test('parsePblText 暂无任务 → hasTasks=false', () => {
  const r = parsePblText(NO_TASK);
  assert.equal(r.hasTasks, false);
  assert.ok(r.text.includes('暂无任务'));
});

test('parsePblText 有任务文本 → hasTasks=true 且保留原文（不假解析）', () => {
  const r = parsePblText('某课程 打开旧版 小组作业一 进行中 2026-12-01 截止');
  assert.equal(r.hasTasks, true);
  assert.ok(r.text.includes('小组作业一'));
});

test('parsePblText 空/null 安全', () => {
  assert.equal(parsePblText('').hasTasks, true); // 空页面不能断言「暂无任务」
  assert.doesNotThrow(() => parsePblText(null));
});
