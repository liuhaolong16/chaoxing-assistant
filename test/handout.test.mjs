/**
 * 学习材料包（handout）的单测。
 *
 * 钉住的是「用户粘给 AI 之后能不能问得动」这件事：
 *   1. 必须有**给 AI 的指令**（否则用户拿到一堆正文不知道该怎么问）；
 *   2. 必须写「不要编答案 / 没依据就说没写」（否则 AI 会胡说）；
 *   3. 超长截断必须**明说**，不能静默丢掉后半段。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildHandout } from '../src/study/handout.mjs';

const files = [{ name: 'ch1.txt', text: '【第 1 页】\n第一章 概述\n网络分为应用层、传输层、网络层。\n' }];

test('必须含「给 AI 的指令」块，且写明不许编', () => {
  const md = buildHandout({ files, course: '计算机网络' });
  assert.ok(md.includes('## 给 AI 的指令'), '要有指令段');
  assert.ok(md.includes('你是我的学习助手'), '要有角色设定');
  assert.ok(md.includes('材料里没写'), '要有「没依据就说没写」的约束');
  assert.ok(md.includes('不要编造答案'), '要有「不许编答案」的约束');
});

test('含标题、规模表与正文内容', () => {
  const md = buildHandout({ files, course: '计算机网络' });
  assert.ok(md.startsWith('# 计算机网络 · 给 AI 的材料包'));
  assert.ok(md.includes('| ch1.txt |'), '规模表要列出课件');
  assert.ok(md.includes('网络分为应用层'), '正文要带过去');
});

test('超长截断必须明说，不能静默丢', () => {
  const big = { name: 'big.txt', text: 'x'.repeat(5000) };
  const md = buildHandout({ files: [big], maxChars: 100 });
  assert.ok(md.includes('正文超长已截断'), '截断要在产物里写出来');
});

test('含「材料边界」段，提醒 AI 可能缺页', () => {
  const md = buildHandout({ files, course: 'X' });
  assert.ok(md.includes('## 四、材料边界'));
  assert.ok(md.includes('可能缺页/缺章'));
});

test('空 files 不崩，仍产出可用骨架', () => {
  const md = buildHandout({ files: [], course: '空课' });
  assert.ok(md.includes('空课 · 给 AI 的材料包'));
  assert.ok(md.includes('## 给 AI 的指令'));
});
