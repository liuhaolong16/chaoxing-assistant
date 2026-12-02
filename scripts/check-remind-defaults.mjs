#!/usr/bin/env node
/**
 * 提醒默认值一致性门。
 *
 * 为什么：0.23.6 的分发默认是 07:30 起 / 每小时 / 30 分钟窗口，14:00 的课 13:30 才推。
 * 0.23.7 手工同步了十几处文案，却没有回归门 —— 再改一个数字仍会静默漂移。
 *
 * 做法：期望值只从**代码**取（install-remind / --schedule 配方 / cli --tick 窗口），
 * 再反查用户可见文档与配方里的具体数字。判不了（正则没抓到 / 文件读不到）算 FAIL。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { finish } from './lib/gate-verdict.mjs';

const OWN_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT_IDX = process.argv.indexOf('--root');
const ROOT = ROOT_IDX >= 0 ? path.resolve(process.argv[ROOT_IDX + 1]) : path.resolve(OWN_DIR, '..');
const read = (rel) => {
  try { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); } catch { return null; }
};

const problems = [];
const expect = (name, ok, detail) => { if (!ok) problems.push(`${name} —— ${detail}`); };

const grab = (text, re, label) => {
  if (text === null) { expect(label, false, '文件读不到'); return null; }
  const m = text.match(re);
  if (!m) { expect(label, false, '正则没匹配到（门不能判就当失败）'); return null; }
  return m[1];
};

// —— 1. 唯一事实源：代码里的默认取值 ——
const install = read('scripts/install-remind.mjs');
const tick = read('src/remind/tick.mjs');
const cli = read('src/cli.mjs');

const from = grab(install, /from:\s*arg\('from',\s*'([\d:]+)'\)/, 'install.from');
const to = grab(install, /to:\s*arg\('to',\s*'([\d:]+)'\)/, 'install.to');
const every = grab(install, /everyMin:\s*Number\(arg\('every',\s*'(\d+)'\)\)/, 'install.every');
const tickFrom = grab(tick, /const F = from \|\| '([\d:]+)'/, 'tick.F');
const tickTo = grab(tick, /const T = to \|\| '([\d:]+)'/, 'tick.T');
const tickEvery = grab(tick, /const every = Number\(everyMin\) > 0 \? Number\(everyMin\) : (\d+)/, 'tick.every');
const window = grab(cli, /const windowMin = num\('window',\s*(\d+)\)/, 'cli.window');

expect('起点：安装脚本 = --schedule 配方', Boolean(from) && from === tickFrom, `install=${from} / tick=${tickFrom}`);
expect('终点：安装脚本 = --schedule 配方', Boolean(to) && to === tickTo, `install=${to} / tick=${tickTo}`);
expect('间隔：安装脚本 = --schedule 配方', Boolean(every) && every === tickEvery, `install=${every} / tick=${tickEvery}`);

// —— 2. 反查用户可见文档 / 运行时配方里的具体数字 ——
// 排除 docs/STUDENT-NEEDS.md（本机历史记录）与 test/（参数化用例），它们不是给用户照抄的。
const DOC_FILES = [
  'scripts/pack-release.mjs',
  'docs/AUTO-INSTALL.md',
  'docs/REMIND-DELIVERY.md',
  'docs/REMIND-SCHEDULE.md',
  'docs/AI-START-HERE.md',
  'docs/AI-安装引导.md',
  'QUICKSTART.md',
  'docs/UNINSTALL.md',
  'docs/STATUS.md',
  'src/remind/tick.mjs',
  'src/remind/delivery.mjs',
  'src/remind/install-helpers.mjs',
  'src/notify/guide.mjs',
  'src/setup/run.mjs',
  'src/cli.mjs',
];

const NUM_RULES = [
  { label: '起点 --from', re: /--from\s+([\d:]+)/g, want: from },
  { label: '终点 --to', re: /--to\s+([\d:]+)/g, want: to },
  { label: '间隔 --every', re: /--every\s+(\d+)/g, want: every },
  { label: '窗口 --window', re: /--window[",\s]+(\d+)/g, want: window },
  { label: 'schtasks /RI', re: /\/RI\s+(\d+)/g, want: every },
  { label: 'schtasks /MO', re: /\/MO\s+(\d+)/g, want: every },
  { label: 'cron */N', re: /\*\/(\d+)\s+\*/g, want: every },
  { label: 'StartInterval', re: /StartInterval[^\d]{0,24}(\d+)/g, want: every ? String(Number(every) * 60) : null, docsOnly: true },
  { label: '中文频率', re: /每\s*(\d+)\s*分钟/g, want: every },
];

// 有意不同、必须显式列出以便审计：手动「看未来一天」不是调度默认。
// 代码里 tick.mjs 的配方已用 ${every}/${every * 60} 动态生成，不再有可漂移的数字。
const OVERRIDES = [
  { rel: 'docs/REMIND-SCHEDULE.md', label: '窗口 --window', value: '1440', why: '手动预览未来一天' },
  { rel: 'src/notify/guide.mjs', label: '窗口 --window', value: '1440', why: '手动预览未来一天' },
];

for (const rel of DOC_FILES) {
  const text = read(rel);
  if (text === null) { expect(`读取 ${rel}`, false, '文件不存在'); continue; }
  text.split(/\r?\n/).forEach((line, i) => {
    for (const rule of NUM_RULES) {
      if (!rule.want) continue; // 期望取不到已在第 1 段判红，不重复报
      if (rule.docsOnly && !rel.startsWith('docs/')) continue;
      for (const m of line.matchAll(rule.re)) {
        if (m[1] === rule.want) continue;
        if (OVERRIDES.some((o) => o.rel === rel && o.label === rule.label && o.value === m[1])) continue;
        problems.push(`${rel}:${i + 1} 的${rule.label}写 ${m[1]}，代码默认 ${rule.want}`);
      }
    }
  });
}

// —— 3. 正向覆盖：防止「把文档里的数字全删光」造成无数字可查的假绿 ——
const pack = read('scripts/pack-release.mjs');
expect(
  '安装说明写出完整默认三元组',
  Boolean(pack && from && to && every && pack.includes(`--from ${from} --to ${to} --every ${every}`)),
  'scripts/pack-release.mjs 里找不到 --from/--to/--every 的完整默认值',
);
const auto = read('docs/AUTO-INSTALL.md');
expect(
  'AUTO-INSTALL 写出起点与间隔',
  Boolean(auto && from && every && auto.includes(from) && auto.includes(`每 ${every} 分钟`)),
  'docs/AUTO-INSTALL.md 缺少当前默认起点/间隔',
);

const ok = problems.length === 0;
if (ok) {
  console.log(`✓ 提醒默认值一致：${from} 起 / 每 ${every} 分钟 / 到 ${to} / 窗口 ${window} 分钟`);
  console.log(`  已核对 ${DOC_FILES.length} 份用户可见文件 × ${NUM_RULES.length} 类数字断言`);
} else {
  console.log(`✗ 提醒默认值不一致 ${problems.length} 处：`);
  for (const p of problems.slice(0, 20)) console.log(`  - ${p}`);
  if (problems.length > 20) console.log(`  … 另有 ${problems.length - 20} 处`);
}

// GATE 结论行走 stderr，verify-all 会把 stdout+stderr 拼起来看
finish('remind-defaults', ok, ok ? `${from}/${every}/${window}` : `${problems.length} 处不一致`);
