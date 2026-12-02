/**
 * 默认值一致性门（第九位评审点名的「假门」）。
 *
 * 为什么需要：`manifest.json` 曾写「倍率默认 2x」，而代码是 1.0 —— 门只核数量、不核断言，
 * 所以全绿。这类「改一个数字就静默漂移」的错，是最常见的维护事故。
 *
 * 做法：从**代码的真实取值**出发，去看**文档/manifest/help 的断言**是否一致。
 * 期望值来源是代码（唯一可执行的事实），不是文档。
 *
 * 判据三态：pass / fail；判不了（正则没匹配到）算 **fail**，不算通过（避免空输出假绿）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { verdict } from './lib/gate-verdict.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const problems = [];
const checks = [];

function expect(name, ok, detail) {
  checks.push({ name, ok });
  if (!ok) problems.push(`${name} —— ${detail}`);
}

// —— 1. 从代码取真实默认值 ——
const cli = read('src/cli.mjs');
const watch = read('src/commands/watch.mjs');
const manifest = read('manifest.json');

const mPlayRate = cli.match(/const rate = num\('rate',\s*([\d.]+)\)/);
// **真实默认值在 cmdWatch 的 flags 里**（watch.mjs 的 `rate: num('rate', X)`）。
// 之前抓的是 worker 里那行 `Number(flags.rate) || 1` —— 那是兜底，不是默认值，
// 结果门打印的「watch=1x」是假事实，还把写对的 help 判成错（第十位评审实测）。
const mWatchRate = watch.match(/rate:\s*num\('rate',\s*([\d.]+)\)/);
// worker 侧的兜底也要读出来，单独断言「兜底 == 默认」
const mWatchFallback = watch.match(/const rate = Number\(flags\.rate\) \|\|\s*([\d.]+)/);

expect(
  '能从源码读到 play 的默认倍率',
  Boolean(mPlayRate),
  'src/cli.mjs 里找不到 const rate = num(\'rate\', X) —— 门不能判就当失败',
);
expect(
  '能从源码读到 watch 的默认倍率',
  Boolean(mWatchRate),
  'src/commands/watch.mjs 里找不到 Number(flags.rate) || X',
);

const playRate = mPlayRate ? Number(mPlayRate[1]) : NaN;
const watchRate = mWatchRate ? Number(mWatchRate[1]) : NaN;

// play 与 watch 不一致本身就是缺陷（用户视角：同一件事两个默认值）
expect(
  'play 与 watch 的默认倍率一致',
  playRate === watchRate,
  `play 默认 ${playRate}x，watch 默认 ${watchRate}x —— 同一件事两个默认值`,
);

// worker 的兜底值必须与 flags 默认值一致，否则「没传参时」和「传了默认」会得到两个数
const watchFallback = mWatchFallback ? Number(mWatchFallback[1]) : NaN;
expect(
  'watch 的 worker 兜底与命令默认值一致',
  watchFallback === watchRate,
  `cmdWatch 默认 ${watchRate}x，但 worker 兜底是 ${watchFallback}x`
);

// —— 2. manifest 里的断言必须与代码一致 ——
// 只抓「倍率默认 Nx」与「--rate（默认 N）」两种写法
const badRateClaims = [];
for (const m of manifest.matchAll(/倍率默认\s*(\d+(?:\.\d+)?)x/g)) {
  if (Number(m[1]) !== playRate) badRateClaims.push(`"倍率默认 ${m[1]}x"（代码是 ${playRate}x）`);
}
for (const m of manifest.matchAll(/--rate（默认\s*(\d+(?:\.\d+)?)）/g)) {
  if (Number(m[1]) !== playRate) badRateClaims.push(`"--rate（默认 ${m[1]}）"（代码是 ${playRate}）`);
}
expect(
  'manifest.json 的倍率断言与代码一致',
  badRateClaims.length === 0,
  `manifest.json 里有 ${badRateClaims.length} 处与代码矛盾：${badRateClaims.join('；')}`,
);

// —— 3. help（USAGE）里的断言 ——
// 允许它写「默认 1.0」「默认 1x」；只要出现数字就必须等于代码值
const usageBlock = cli.slice(0, cli.indexOf('function main'));
const badUsage = [];
for (const m of usageBlock.matchAll(/默认\s*(\d+(?:\.\d+)?)\s*[x倍]/g)) {
  if (Number(m[1]) !== playRate) badUsage.push(`help 写「默认 ${m[1]}x」`);
}
expect('help 里没有与代码矛盾的倍率断言', badUsage.length === 0, badUsage.join('；'));

// —— 4. 输出 ——
const ok = problems.length === 0;
const lines = [];
lines.push(
  ok
    ? `✓ 默认值一致：play=${playRate}x / watch=${watchRate}x，manifest 与 help 无矛盾断言`
    : `✗ 默认值不一致 ${problems.length} 处：`,
);
for (const p of problems) lines.push(`  - ${p}`);
console.log(lines.join('\n'));
verdict('defaults', ok === true, `不一致 ${problems.length} 处`);
process.exit(ok === true ? 0 : 1);
