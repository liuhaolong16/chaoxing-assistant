/**
 * 自动连播 0.3.3 契约测试（静态判据）。
 *
 * 背景：同学实测「播完停住、跳不到下一节」，而当时 894 条测试全绿——
 * 因为没有任何一条测试覆盖自动连播链路。这里用可读的契约把修复点钉住：
 *   1) 视频 iframe 必须被 content script 注入；
 *   2) 跨域 frame 必须 postMessage，顶层必须接住；
 *   3) 顶层看不到 video 时不能误判“无视频”跳走；
 *   4) goNext 必须有目录/上一页/URL 兜底，不能只认两个按钮；
 *   5) cards 直链不能再一刀切拒绝（CLI 用同一条路径是能记账的）。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'extension/manifest.json'), 'utf8'));
const content = fs.readFileSync(path.join(root, 'extension/content.js'), 'utf8');

test('扩展版本升到 0.3.3，且 content script 注入视频模块 iframe', () => {
  assert.equal(manifest.version, '0.3.3');
  const cs = manifest.content_scripts[0];
  assert.equal(cs.all_frames, true);
  const matches = cs.matches.join('\n');
  assert.match(matches, /ananas\/modules\/video/);
  assert.match(matches, /ananas\/modules\/audio/);
  assert.match(matches, /mycourse\/studentstudy/);
  assert.match(matches, /knowledge\/cards/);
});

test('跨域视频结束：子 frame postMessage，顶层接住并跳转', () => {
  assert.match(content, /const STATE_MSG = 'cx\.video-state'/);
  assert.match(content, /const ENDED_MSG = 'cx\.video-ended'/);
  assert.match(content, /function notifyTopState/);
  assert.match(content, /window\.top\.postMessage/);
  assert.match(content, /addEventListener\('message'/);
  assert.match(content, /e\.data\.type === STATE_MSG/);
  assert.match(content, /e\.data\.type === ENDED_MSG/);
  assert.match(content, /scheduleNext\(\)/);
});

test('顶层无 video 但子窗口有心跳时，不得按“无视频”跳走（负控）', () => {
  const block = content.slice(content.indexOf('if (!noVideoSince)'));
  assert.match(block, /remoteVideoAt/);
  assert.match(block, /Date\.now\(\) - remoteVideoAt < 6000/);
  assert.ok(
    block.indexOf('remoteVideoAt') < block.indexOf('Date.now() - noVideoSince > CFG.skipDelayMs'),
    '心跳判断必须出现在“无视频跳过”之前',
  );
});

test('goNext 有目录项 / 上一页 / courseId 兜底，且不点回当前章节', () => {
  assert.match(content, /findNextUnfinished\(\)/);
  assert.match(content, /history\.back\(\)/);
  assert.match(content, /courseFallbackUrl\(\)/);
  assert.match(content, /currentChapterId\(\)/);
  assert.match(content, /itemChapterId\(item\) === cur/);
  // 负控：不能再出现“只有找不到两个按钮就放弃”的老文案
  assert.doesNotMatch(content, /找不到「下一节」也找不到「返回课程」/);
});

test('查找下一节/返回按钮时必须排除自己的浮窗（否则点自己，原地不动）', () => {
  assert.match(content, /panel\.contains\(el\)/);
  assert.match(content, /if \(panel && \(el === panel \|\| panel\.contains\(el\)\)\) continue;/);
});

test('cards 直链不再被 judgePath 一刀切拒绝', () => {
  const judge = content.slice(content.indexOf('function judgePath'), content.indexOf('function currentChapterId'));
  assert.match(judge, /knowledge\/cards/);
  assert.match(judge, /return \{ ok: true, kind: 'cards'/);
  assert.doesNotMatch(judge, /直链只有封面不记账/);
});
