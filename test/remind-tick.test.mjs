/**
 * 「到点提醒」（tick）的单测。
 *
 * 这里要证明的核心只有两件：
 *   1. 幂等——同一条事件推过就不再推（否则每个调度周期轰炸一次）；
 *   2. 不越界——窗口外的事件不能被顺手推出去。
 * 幂等是这类功能最容易假绿的地方：没有状态文件时"看起来在工作"，
 * 有了状态文件却每次新建一个，照样每次都推，而报表上是 ✓。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { pickDue, loadState, saveState, schedulerRecipes } from '../src/remind/tick.mjs';

const NOW = Date.parse('2026-11-29T02:00:00+08:00');
const MIN = 60000;

function ev(id, offsetMin) {
  return { id, start: NOW + offsetMin * MIN, title: id };
}

test('pickDue：窗口内的挑出来，窗口外的不动', () => {
  const { due, skipped } = pickDue([ev('in', 10), ev('edge', 30), ev('out', 31), ev('past', -10)], {
    now: NOW,
    windowMin: 30,
  });
  assert.deepEqual(
    due.map((e) => e.id),
    ['in', 'edge'],
  );
  assert.equal(skipped, 0);
});

test('pickDue：迟到 5 分钟内还算到点，超过就不推', () => {
  const { due } = pickDue([ev('late4', -4), ev('late6', -6)], { now: NOW, windowMin: 30 });
  assert.deepEqual(
    due.map((e) => e.id),
    ['late4'],
  );
});

test('pickDue：推过的计入 skipped，不再进 due（幂等）', () => {
  const pushed = { in: new Date(NOW).toISOString() };
  const { due, skipped } = pickDue([ev('in', 10), ev('other', 12)], { now: NOW, windowMin: 30, pushed });
  assert.deepEqual(
    due.map((e) => e.id),
    ['other', 'in'].filter((x) => x !== 'in'),
  );
  assert.equal(skipped, 1);
});

test('pickDue：按开始时间升序，且忽略没有 start 的脏数据', () => {
  const { due } = pickDue([ev('b', 20), { id: 'bad' }, ev('a', 5)], { now: NOW, windowMin: 30 });
  assert.deepEqual(
    due.map((e) => e.id),
    ['a', 'b'],
  );
});

test('状态：写进去能读回来，且剪掉 7 天前的记录', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cxa-tick-'));
  const file = path.join(dir, 'state.json');
  saveState(
    file,
    {
      pushed: {
        fresh: new Date(NOW - 1 * 86400000).toISOString(),
        stale: new Date(NOW - 30 * 86400000).toISOString(),
      },
    },
    NOW,
  );
  const back = loadState(file);
  assert.ok(back.pushed.fresh, '7 天内的要保留');
  assert.equal(back.pushed.stale, undefined, '30 天前的要剪掉');
});

test('状态：文件坏了不崩，当作空状态', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cxa-tick-'));
  const file = path.join(dir, 'broken.json');
  fs.writeFileSync(file, '{ not json', 'utf8');
  assert.deepEqual(loadState(file), { pushed: {} });
});

test('调度器说明：只给命令，不带任何执行动作', () => {
  const w = schedulerRecipes({ kind: 'windows' });
  assert.match(w, /schtasks \/Create/);
  assert.match(w, /schtasks \/Delete/, '必须同时给卸载方式');
  assert.match(w, /remind --tick/, '给的是可分发的一次性命令');
  assert.doesNotMatch(w, /已为你创建|已安装/, '不允许声称已经装了');

  const linux = schedulerRecipes({ kind: 'linux' });
  const windows = schedulerRecipes({ kind: 'windows' });
  const mo = windows.match(/\/MO (\d+)/);
  assert.ok(mo, 'Windows 配方里要有 /MO 间隔');
  // 不硬编码 30：cron 与 /MO 同源，默认值再变也不该让测试失效
  assert.match(linux, new RegExp(`\\*/${mo[1]} \\* \\* \\* \\*`), 'cron 间隔必须与 /MO 一致');
  assert.match(schedulerRecipes({ kind: 'macos' }), /launchctl/);
});

test('调度器说明：不给平台时三个都给，并说明零后台的替代方案', () => {
  const all = schedulerRecipes({});
  assert.match(all, /schtasks/);
  assert.match(all, /crontab/);
  assert.match(all, /launchctl/);
  assert.match(all, /--ics/, '要提手机日历这条零后台的路');
});
