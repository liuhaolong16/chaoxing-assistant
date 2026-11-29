import assert from 'node:assert/strict';
import { test } from 'node:test';

import { deliveryGuide, icsImportGuide } from '../src/remind/delivery.mjs';
import { schedulerRecipes, minutesBetween, hhmmToMin } from '../src/remind/tick.mjs';

test('工作日时段配方：只在周一~周五、07:30 起、每 60 分钟、/DU 自动算成 12 小时', () => {
  const g = schedulerRecipes({
    kind: 'windows',
    from: '07:30',
    to: '19:30',
    everyMin: 60,
    batPath: 'E:\\DeepSeek\\cxstudy\\cxa-remind.bat',
  });
  assert.match(g, /\/SC WEEKLY \/D MON,TUE,WED,THU,FRI/);
  assert.match(g, /\/ST 07:30/);
  assert.match(g, /\/RI 60/);
  assert.match(g, /\/DU 12 /, '/DU 必须按 07:30→19:30 = 12 小时算，不能写死');
  assert.ok(!g.includes('""'), '仍然不能出现连续双引号');
  assert.match(g, /SCHTASKS|schtasks/);
});

test('minutesBetween / hhmmToMin：时间跨度算法与非法输入兜底', () => {
  assert.equal(hhmmToMin('07:30'), 450);
  assert.equal(hhmmToMin('19:30'), 1170);
  assert.equal(hhmmToMin('25:00'), null);
  assert.equal(hhmmToMin('7点30'), null);
  assert.equal(minutesBetween('07:30', '19:30'), 720);
  assert.equal(minutesBetween('08:00', '09:00'), 60);
  assert.equal(minutesBetween('19:30', '07:30'), 720, '跨天/倒序退回 12 小时默认值');
  assert.equal(minutesBetween('乱写', '乱写'), 720);
});

test('schedulerRecipes(windows)：**不能**在 /TR 里塞嵌套双引号（cmd 会解析坏，实测报参数错误）', () => {
  const g = schedulerRecipes({
    kind: 'windows',
    nodePath: 'E:\\rt\\node.exe',
    cliPath: 'D:\\a b\\src\\cli.mjs',
    batPath: 'D:\\a b\\cxa-remind.bat',
  });
  assert.ok(!g.includes('""'), '输出里出现连续双引号 → cmd 会报「参数错误」');
  assert.match(g, /\.bat/, '没装 PATH 的情况要走 .bat');
  assert.match(g, /@echo off/, '要给出 .bat 的内容');
  assert.match(g, /schtasks \/Create/);
  assert.match(g, /schtasks \/Delete/, '撤销命令必须在');
});

test('schedulerRecipes(windows)：要写明「关机/睡眠不跑」和静默失败怎么留证据', () => {
  const g = schedulerRecipes({ kind: 'windows' });
  assert.match(g, /静默|看不到/);
  assert.match(g, /睡眠/);
});

test('deliveryGuide：A/B 两条路都要在，且各自写明代价与撤销', () => {
  const g = deliveryGuide();
  assert.match(g, /══ A /);
  assert.match(g, /══ B /);
  assert.match(g, /计划任务/, 'A 路要说清是计划任务');
  assert.match(g, /日历/, 'B 路要说清是日历');
  assert.match(g, /schtasks \/Delete/, 'A 的撤销命令要给出');
  assert.match(g, /删掉那个日历/, 'B 的撤销方式要给出');
});

test('deliveryGuide：必须写明「我不替你装」——持久副作用只由人拍板', () => {
  const g = deliveryGuide();
  assert.match(g, /不会自己执行|不替你装/);
});

test('deliveryGuide：要给出选择依据，而不是只列两条命令', () => {
  const g = deliveryGuide();
  assert.match(g, /怎么选/);
  assert.match(g, /电脑常关机/);
});

test('icsImportGuide：导入步骤含安卓与 iPhone，且提到「专用日历」与「别重复导」', () => {
  const g = icsImportGuide({ count: 89, dest: 'E:\\x.ics' });
  assert.match(g, /89 个事件/);
  assert.match(g, /安卓/);
  assert.match(g, /iPhone/);
  assert.match(g, /学习通/, '要建议导入到专用日历');
  assert.match(g, /别连导两次/);
});

test('icsImportGuide：有跳过项时必须点名，不能静默少给', () => {
  const g = icsImportGuide({ count: 3, warn: ['作业-位错：没有时间', '第五章：没有时间'] });
  assert.match(g, /2 条没进日历/);
  assert.match(g, /作业-位错/);
});
