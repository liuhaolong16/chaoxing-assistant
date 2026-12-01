import test from 'node:test';
import assert from 'node:assert/strict';

import { normWorkTitle, matchWorkStatus, WORK_TODO_RE, buildEvents } from '../src/remind/events.mjs';

// 真实数据（2026-12-01 实测）：通知的 title 就是作业名，正文标签是「结束时间」。
// 与作业页的差别有三种，少处理一种就一条都匹配不上。
const REAL_PAIRS = [
  ['第五章   原子吸收法（2）', '第五章 原子吸收法（2)'], // 括号全角/半角 + 多空格
  ['新建作业20261110093304', '新建作业2026111009 ...'], // 作业页把长标题截断
  ['第二章 课后题', '重新编辑 第二章 课后题'], // 重发过的带「重新编辑」
];

test('normWorkTitle：括号与空白差异必须归一（这三对里两对能完全相等）', () => {
  assert.equal(normWorkTitle(REAL_PAIRS[0][0]), normWorkTitle(REAL_PAIRS[0][1]));
  assert.equal(normWorkTitle(REAL_PAIRS[2][0]), normWorkTitle(REAL_PAIRS[2][1]));
});

test('normWorkTitle：截断标题去尾巴后应是完整标题的前缀（不可能相等，靠包含匹配）', () => {
  const a = normWorkTitle(REAL_PAIRS[1][0]); // 完整 22 字
  const b = normWorkTitle(REAL_PAIRS[1][1]); // 截断 16 字
  assert.ok(a.startsWith(b), `${b} 应是 ${a} 的前缀`);
  assert.ok(!b.includes('.'), '省略号必须已去掉');
});

test('normWorkTitle：空串与 undefined 不抛', () => {
  assert.equal(normWorkTitle(''), '');
  assert.equal(normWorkTitle(undefined), '');
  assert.equal(normWorkTitle(null), '');
});

test('WORK_TODO_RE：只认待做/未交/进行中', () => {
  assert.ok(WORK_TODO_RE.test('待做'));
  assert.ok(WORK_TODO_RE.test('未交'));
  assert.ok(WORK_TODO_RE.test('进行中'));
  assert.ok(!WORK_TODO_RE.test('待批阅'));
  assert.ok(!WORK_TODO_RE.test('已完成'));
  assert.ok(!WORK_TODO_RE.test('已过期'));
  assert.ok(!WORK_TODO_RE.test('已完成（80分）'));
});

test('matchWorkStatus：真实三对都能对上，状态取对', () => {
  const works = REAL_PAIRS.map(([, page]) => ({ title: page, status: '待批阅' }));
  for (const [notice] of REAL_PAIRS) {
    const m = matchWorkStatus(notice, works);
    assert.equal(m.status, '待批阅', `应当匹配到待批阅：${notice}`);
    assert.ok(m.how === 'exact' || m.how === 'contains');
  }
});

test('matchWorkStatus：对不上就返回 status=null（不猜）', () => {
  const m = matchWorkStatus('完全不相干的名字', [{ title: '第五章 原子吸收法（2)', status: '待批阅' }]);
  assert.equal(m.status, null);
  assert.equal(m.how, 'no-match');
});

test('matchWorkStatus：包含匹配有长度差上限，避免短名张冠李戴', () => {
  const works = [{ title: '第五章 原子吸收法（1）', status: '待批阅' }];
  assert.equal(matchWorkStatus('第五章', works).status, null, '长度差过大不应匹配');
});

test('matchWorkStatus：长度差恰好 6 时仍可命中（截断标题的典型差）', () => {
  const works = [{ title: '新建作业2026111009 ...', status: '待批阅' }];
  assert.equal(matchWorkStatus('新建作业20261110093304', works).status, '待批阅');
});

// ---- buildEvents 层：过滤规则本身 ----

// 夹具照真实抓到的正文写（2026-12-01 抓自高分子化学）：
//   课程名称：高分子化学 / 作业名称：… / 开始时间：… / 结束时间：…
// 注意标签是「结束时间」——写成「截止时间」会解析不到，事件退化成 undated。
function workNotice(over = {}) {
  return {
    id: 'n1',
    title: '新建作业20261110093304',
    courseName: '高分子化学',
    sender: '学习通知',
    content:
      '课程名称：高分子化学\n作业名称：新建作业20261110093304\n开始时间：2026-11-30 15:04\n结束时间：2026-12-01 22:04',
    attachments: [{ kind: 'work', url: 'https://x/y' }],
    ...over,
  };
}

const NOW = new Date('2026-11-30T18:00:00+08:00').getTime();

test('buildEvents：待批阅不进提醒，但要记进 skippedWork（不静默吞）', () => {
  const r = buildEvents({
    notices: [workNotice()],
    works: [{ title: '新建作业2026111009 ...', status: '待批阅', course: '高分子化学' }],
    now: NOW,
    days: 7,
  });
  assert.equal(r.events.filter((e) => e.kind === 'work').length, 0, '待批阅不该进提醒');
  assert.equal(r.skippedWork.length, 1);
  assert.equal(r.skippedWork[0].status, '待批阅');
  assert.equal(r.stats.workFiltered, 1);
});

test('buildEvents：待做要进提醒（防止一刀切把真待办也滤掉）', () => {
  const r = buildEvents({
    notices: [workNotice()],
    works: [{ title: '新建作业2026111009 ...', status: '待做', course: '高分子化学' }],
    now: NOW,
    days: 7,
  });
  const works = r.events.filter((e) => e.kind === 'work');
  assert.equal(works.length, 1, '待做必须进提醒');
  assert.equal(r.skippedWork.length, 0);
  assert.ok(!/状态未核实/.test(works[0].note || ''), '状态已核实就不该标未核实');
});

test('buildEvents：查不到状态时不猜——仍提醒，但标「状态未核实」', () => {
  const r = buildEvents({ notices: [workNotice()], works: [], now: NOW, days: 7 });
  const works = r.events.filter((e) => e.kind === 'work');
  assert.equal(works.length, 1, '查不到状态不能丢');
  assert.ok(/状态未核实/.test(works[0].note || ''), '必须显形为「状态未核实」');
  assert.equal(r.skippedWork.length, 0);
});

test('buildEvents：已完成/已过期同样不进', () => {
  for (const status of ['已完成（80分）', '已过期']) {
    const r = buildEvents({
      notices: [workNotice()],
      works: [{ title: '新建作业2026111009 ...', status, course: '高分子化学' }],
      now: NOW,
      days: 7,
    });
    assert.equal(r.events.filter((e) => e.kind === 'work').length, 0, `${status} 不该进提醒`);
    assert.equal(r.skippedWork.length, 1);
  }
});
