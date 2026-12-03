/**
 * 扩展自更新（0.3.7）的纯函数 + 静态接线测试。
 *
 * 这里防三类假绿：
 * 1. 版本号不合法/相等/更旧时误 reload；
 * 2. manifest 没给 alarms，定时器根本不会跑；
 * 3. background 不读磁盘版本，或 content 不回复忙闲，更新会打断正在看的视频。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { compareVersions, isNewerVersion, shouldSelfReload } from '../extension/selfupdate-policy.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'extension', 'manifest.json'), 'utf8'));
const background = fs.readFileSync(path.join(ROOT, 'extension', 'background.js'), 'utf8');
const content = fs.readFileSync(path.join(ROOT, 'extension', 'content.js'), 'utf8');

test('版本比较：逐段数值比较，0.3.10 > 0.3.9，非法版本不误判', () => {
  assert.equal(compareVersions('0.3.10', '0.3.9'), 1);
  assert.equal(compareVersions('0.3.9', '0.3.10'), -1);
  assert.equal(compareVersions('1.0', '1.0.0'), 0);
  assert.equal(compareVersions('bad', '0.3.7'), 0);
  assert.equal(compareVersions('', '0.3.7'), 0);
});

test('只在磁盘版本更新时自更新：同版本/更旧/空值都不动作', () => {
  assert.equal(shouldSelfReload('0.3.7', '0.3.8'), true);
  assert.equal(shouldSelfReload('0.3.7', '0.3.7'), false);
  assert.equal(shouldSelfReload('0.3.7', '0.3.6'), false);
  assert.equal(shouldSelfReload('', '0.3.8'), false);
  assert.equal(shouldSelfReload('0.3.7', ''), false);
  assert.equal(isNewerVersion('0.4.0', '0.3.99'), true);
});

test('manifest 给了 alarms 权限，background 才会被定时唤醒', () => {
  assert.ok(Array.isArray(manifest.permissions), 'permissions 必须是数组');
  assert.ok(manifest.permissions.includes('alarms'), '缺 alarms 权限 → 自更新定时器不会跑');
});

test('background 读磁盘版本、判忙、无视频才 reload', () => {
  assert.match(background, /getPackageDirectoryEntry/, '必须从 Package DirectoryEntry 读磁盘 manifest');
  assert.match(background, /manifest\.json/, '必须读 manifest.json');
  assert.match(background, /cx\.isBusy/, '必须问课程页是否还在看/暂停视频');
  assert.match(background, /deferred-busy/, '忙时必须挂起而不是直接 reload');
  assert.match(background, /chrome\.runtime\.reload\(\)/, '无视频时才真正 reload');
  assert.match(background, /chrome\.alarms\.create/, '必须注册周期检查');
});

test('content 顶层回复 cx.isBusy，并记录子 frame 的 paused 状态', () => {
  assert.match(content, /msg\.type === 'cx\.isBusy'/, 'content 必须回复忙闲');
  assert.match(content, /function isBusy\(\)/, '必须有 busy 判据');
  assert.match(content, /paused: !!e\.data\.paused/, '跨域视频的 paused 要进 remoteFrames，否则暂停会被当成空闲');
});
