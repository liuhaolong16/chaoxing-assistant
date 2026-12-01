/**
 * taskpoints 的判据。
 *
 * 这组测试盯的是「汇总不能把不知道的事情说成知道」：
 * - 未知任务类型不能被并进 auto（否则 play 会"看起来能过"其实过不了）
 * - workid 的 guid 必须原样带出（数字正则会把 guid 截断成空）
 * - 空输入是合法结果，不是失败
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  autoStateOf,
  describeSummary,
  flattenTaskPoints,
  jobKind,
  summarizeTaskPoints,
} from '../src/api/taskpoints.mjs';

test('jobKind: 已知类型归一，未知类型原样保留（不并进 other 丢信息）', () => {
  assert.equal(jobKind({ type: 'VIDEO' }), 'video');
  assert.equal(jobKind({ type: 'workid' }), 'workid');
  assert.equal(jobKind({ type: 'live' }), 'live');
  assert.equal(jobKind({ type: 'insertdoc' }), 'insertdoc');
  assert.equal(jobKind({}), 'unknown');
});

test('autoStateOf: 只有 video/document/read 算能自动过；workid 要作答；未知要人工', () => {
  assert.equal(autoStateOf('video'), 'auto');
  assert.equal(autoStateOf('document'), 'auto');
  assert.equal(autoStateOf('read'), 'auto');
  assert.equal(autoStateOf('workid'), 'needs-answer');
  assert.equal(autoStateOf('live'), 'manual');
  assert.equal(autoStateOf('whatever'), 'manual');
});

test('flattenTaskPoints: 一个知识点多个任务点摊成多行，gui workId 原样保留', () => {
  const rows = flattenTaskPoints([
    {
      knowledgeId: 1244314979,
      title: '1.7 氢的循环利用 3',
      jobs: [
        { type: 'video', jobid: '1582354327230992', name: 'a.mp4' },
        {
          type: 'workid',
          jobid: 'work-7bcb66fa241d49faa5f22c5f6d07d08f',
          workId: '7bcb66fa241d49faa5f22c5f6d07d08f',
          title: '第一章课程甲概述',
          worktype: 'workA',
        },
      ],
    },
  ]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].kind, 'video');
  assert.equal(rows[0].state, 'auto');
  assert.equal(rows[1].kind, 'workid');
  assert.equal(rows[1].state, 'needs-answer');
  assert.equal(rows[1].workId, '7bcb66fa241d49faa5f22c5f6d07d08f');
  assert.equal(rows[1].name, '第一章课程甲概述');
  assert.equal(rows[1].title, '1.7 氢的循环利用 3', '行上的 title 是知识点标题，name 才是任务点标题');
});

test('summarizeTaskPoints: 空输入是合法的「没有未完成任务点」', () => {
  const s = summarizeTaskPoints([]);
  assert.equal(s.total, 0);
  assert.equal(s.auto, 0);
  assert.match(describeSummary(s), /未完成任务点 0 个/);
});

test('summarizeTaskPoints: 计数按解析后的集合大小，需作答单独列出', () => {
  const rows = flattenTaskPoints([
    { knowledgeId: 1, title: 'a', jobs: [{ type: 'video' }, { type: 'document' }] },
    { knowledgeId: 2, title: 'b', jobs: [{ type: 'read' }, { type: 'workid', workId: 'g1' }] },
    { knowledgeId: 3, title: 'c', jobs: [{ type: 'live' }], error: 'HTTP 500' },
  ]);
  const s = summarizeTaskPoints(rows);
  assert.equal(s.total, 5);
  assert.equal(s.auto, 3);
  assert.equal(s.needsAnswer, 1);
  assert.equal(s.manual, 1);
  assert.equal(s.pendingWork[0].workId, 'g1');
  assert.equal(s.failed, 1, '失败计数是数字（空数组曾被误当 truthy，打出「扫描失败  个」）');
  assert.equal(s.failedRows.length, 1, '带 error 的知识点显形，不当通过');
  assert.deepEqual(s.byKind, { video: 1, document: 1, read: 1, workid: 1, live: 1 });
});

test('passKnown：document 卡片没有 isPassed → 标 null（完成状态未知），不能算成未完成', () => {
  const rows = flattenTaskPoints([
    { knowledgeId: 1, title: 'doc', jobs: [{ type: 'document', jobid: 'd1' }] },
    { knowledgeId: 2, title: 'video', jobs: [{ type: 'video', jobid: 'v1', isPassed: false }] },
  ]);
  assert.equal(rows[0].passKnown, null, '没有 isPassed 必须是 null，不能当 false');
  assert.equal(rows[1].passKnown, false);
  const s = summarizeTaskPoints(rows);
  assert.equal(s.unknownState, 1);
  assert.match(describeSummary(s), /平台不提供完成标记/);
});

test('负控：把「没有 isPassed」判成 false（当成未完成）会让上面那条变红', () => {
  const rows = flattenTaskPoints([{ knowledgeId: 1, title: 'doc', jobs: [{ type: 'document' }] }]);
  assert.notEqual(rows[0].passKnown, false, '未知不能降级成「未完成」');
});

test('负控：把未知类型改成 auto 会让上面两条判据变红（这里直接断言它不该是 auto）', () => {
  const rows = flattenTaskPoints([{ knowledgeId: 9, title: 'x', jobs: [{ type: 'insertdoc' }] }]);
  const s = summarizeTaskPoints(rows);
  assert.equal(rows[0].state, 'manual');
  assert.equal(s.auto, 0, '未知类型不能计入可自动过');
});
