import assert from 'node:assert/strict';
import { test } from 'node:test';

import { rateGuardScript, rateOff } from '../src/browser/player.mjs';

test('rateOff：有容差，别把 2.0000001 当成偏离（否则每 tick 都重设，自己制造抖动）', () => {
  assert.equal(rateOff(1, 2), true);
  assert.equal(rateOff(2, 2), false);
  assert.equal(rateOff(2.0000001, 2), false);
  assert.equal(rateOff(2.005, 2), false, '0.005 在容差内');
  assert.equal(rateOff(1.5, 2), true);
  assert.equal(rateOff(NaN, 2), false, '读不到值就别动手');
  assert.equal(rateOff(undefined, 2), false);
});

test('rateGuardScript：必须同时有事件驱动 + 轮询兜底（只设一次就是被投诉的那个 bug）', () => {
  const s = rateGuardScript(2);
  assert.match(s, /ratechange/, '平台改回来要能立刻纠');
  assert.match(s, /loadedmetadata/, '换源/重新初始化后要能纠');
  assert.match(s, /setInterval/, '元素被换掉时靠轮询兜底');
  assert.match(s, /__cxaRateGuard/, '要留可观测的统计，否则「其实一直 1x」看不见');
  assert.match(s, /fixes/, '要记纠正次数');
  assert.match(s, /MAX_FIX/, '要有次数上限，防止无限循环');
  assert.ok(!/[\u4e00-\u9fa5]/.test(s), '注入脚本里不要中文（避免编码/转义问题）');
});

test('rateGuardScript：目标倍率与间隔真的写进去了（不是模板占位符）', () => {
  const s = rateGuardScript(1.5, { intervalMs: 1200, maxFix: 42 });
  assert.match(s, /var TARGET = 1\.5;/);
  assert.match(s, /\}, 1200\);/);
  assert.match(s, /var MAX_FIX = 42;/);
});

test('rateGuardScript：重新绑定时看的是目标值（换到新 video 元素后才重绑）', () => {
  const s = rateGuardScript(2);
  assert.match(s, /__cxaRateBound/, '元素上打标记，避免重复绑事件');
  assert.match(s, /v\.__cxaRateBound === TARGET/, '同倍率下不重复绑定');
});
