import test from 'node:test';
import assert from 'node:assert/strict';

import { parseInbox } from '../src/api/inbox.mjs';

/** 夹具取自 2026-11-29 真实收件箱（老师名已脱敏）。 */
const REAL =
  '写站内信函 新建文件夹 全部 清除红点 设置 已选0 收藏 1 我发出的 ' +
  '作业:《现代仪器分析》第五章 原子吸收法（2） 11-28(星期六) 21:24 发件人：学习通知 ' +
  '作业结束提醒 11-23(星期一) 22:16 发件人：学习通知 ' +
  '《戏曲身段》 11-04(星期三) 17:34 发件人：某老师 已读：39/40 ' +
  '考试通知 11-02(星期一) 22:04 发件人：学习通知 ' +
  '点击加载更多';

test('parseInbox 解析真实收件箱（标题/时间/发件人/已读统计）', () => {
  const list = parseInbox(REAL);
  assert.equal(list.length, 4);
  assert.equal(list[0].title, '作业:《现代仪器分析》第五章 原子吸收法（2）');
  assert.equal(list[0].time, '11-28(星期六) 21:24');
  assert.equal(list[0].from, '学习通知');
  assert.equal(list[0].readCount, null);
  assert.equal(list[2].from, '某老师');
  assert.equal(list[2].readCount, 39);
  assert.equal(list[2].totalCount, 40);
});

test('parseInbox 不把工具栏词当消息标题', () => {
  const list = parseInbox(REAL);
  const bad = ['我发出的', '全部', '收藏', '设置', '清除红点', '新建文件夹', '点击加载更多'];
  assert.ok(list.every((m) => !bad.includes(m.title)));
});

test('parseInbox 空/null 安全', () => {
  assert.deepEqual(parseInbox(''), []);
  assert.deepEqual(parseInbox(null), []);
});
