#!/usr/bin/env node
/**
 * 一键安装「到点提醒」的计划任务 —— 给**别的用户（和他们的 AI）**用的脚本。
 *
 * 为什么要有这个：手工装计划任务会踩两个坑，而且**都不报错**——
 *   1) `/TR` 里的路径含空格 → schtasks 把 Command 截成 `D:\deep`，任务建成功但永不执行
 *   2) `.bat` 里写中文 → cmd 按 ANSI 解码乱码，报 `'读' is not recognized`
 * 这个脚本把两个坑都绕开了：自己选 ASCII 运行目录、自己写全 ASCII 的 bat、
 * 自己**回读 XML + 真跑一次看日志增长**来验证。
 *
 * 用法：
 *   node scripts/install-remind.mjs                      # 预演，只打印计划，不动系统
 *   node scripts/install-remind.mjs --yes                # 真装（默认 工作日 07:00-19:30 每 30 分钟）
 *   node scripts/install-remind.mjs --yes --from 08:00 --to 18:00 --every 30
 *   node scripts/install-remind.mjs --yes --all-days     # 每天都跑
 *   node scripts/install-remind.mjs --yes --notify ggsuper --key <token>   # 装完顺手配推送
 *   node scripts/install-remind.mjs --status             # 看已装状态（只读）
 *   node scripts/install-remind.mjs --uninstall --yes    # 卸载
 *
 * 底线：默认不装（dry-run）；装系统级东西必须显式 --yes；装完必须验证；卸载可逆。
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  batContent,
  durationArg,
  isPathSafe as isPathSafeLite,
  pickRunnerDir,
  preflight,
} from '../src/remind/install-helpers.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const CLI = path.join(ROOT, 'src', 'cli.mjs');

const argv = process.argv.slice(2);
const has = (k) => argv.includes(`--${k}`);
const arg = (k, d = '') => {
  const i = argv.indexOf(`--${k}`);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d;
};

const P = {
  yes: has('yes'),
  help: has('help') || has('h'),
  uninstall: has('uninstall'),
  status: has('status'),
  name: arg('name', 'cxa-remind'),
  from: arg('from', '07:00'),
  to: arg('to', '19:30'),
  everyMin: Number(arg('every', '30')) || 30,
  allDays: has('all-days'),
  notify: arg('notify', ''),
  key: arg('key', ''),
  pushUrl: arg('push-url', ''),
  runDir: process.env.CXSTUDY_RUNDIR || arg('rundir', ''),
};

const log = (s = '') => console.log(s);

const HELP = `
一键安装「到点提醒」（默认不装，只预演）

  node scripts/install-remind.mjs                          预演：打印计划，不动系统
  node scripts/install-remind.mjs --yes                    真装（工作日 07:00→19:30，每 30 分钟）
  node scripts/install-remind.mjs --yes --from 08:00 --to 18:00 --every 30
  node scripts/install-remind.mjs --yes --all-days         每天都跑（默认只周一到周五）
  node scripts/install-remind.mjs --status                 看已装状态（只读）
  node scripts/install-remind.mjs --uninstall --yes        卸载（任务 + bat）

配推送（任选其一，装完顺手真发一条验证）：
  --push-url <完整地址>        最省事：把任何「给你条地址就能收推送」的服务地址粘进来
                               （走通用 url 通道：先 POST，不通再 GET；不认任何 token 格式）
  --notify <通道> --key <key>  指定通道与凭据，如 --notify ggsuper --key <32位token>
                               通道清单：cxa notify channels

其它：
  --name <任务名>      默认 cxa-remind（可用来装多份/测试）
  --rundir <目录>      放 .bat 的目录，必须纯 ASCII 无空格（也可用 CXSTUDY_RUNDIR）
  --help               看这段

安全：装计划任务是持久副作用，**必须显式 --yes** 才会真的装；装完回读任务 XML 并真跑一次，
      任一项不通过会自动回滚（删任务 + 删 bat）。
`.trim();

const run = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', windowsHide: true });
const tryRun = (cmd, args) => {
  try {
    return run(cmd, args);
  } catch (e) {
    return String(e.stdout || e.message || '');
  }
};

const taskXml = (name) => tryRun('schtasks', ['/Query', '/TN', name, '/XML']);

function status() {
  const xml = taskXml(P.name);
  if (!xml.includes('<Task')) {
    log(`未安装：找不到计划任务「${P.name}」`);
    return 0;
  }
  const cmd = /<Command>([\s\S]*?)<\/Command>/.exec(xml)?.[1]?.trim() || '';
  const rep = /<Repetition>[\s\S]*?<Interval>(.*?)<\/Interval>[\s\S]*?<Duration>(.*?)<\/Duration>/.exec(xml);
  const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].filter((d) =>
    xml.includes(`<${d}`),
  );
  const start = /<StartBoundary>(.*?)<\/StartBoundary>/.exec(xml)?.[1] || '';
  log(`已安装：${P.name}`);
  log(`  命令    ${cmd}`);
  log(`  开始    ${start}`);
  log(`  重复    每 ${rep?.[1] || '?'}，持续 ${rep?.[2] || '?'}`);
  log(`  星期    ${days.length ? days.join(', ') : '(未设置)'}`);
  if (!cmd) log('  ⚠ Command 为空 —— 任务不会执行');
  else if (/\s/.test(cmd) && !cmd.includes('.bat')) log('  ⚠ 命令里含空格且不是 .bat —— 可能被截断');
  return 0;
}

function uninstall() {
  const xml = taskXml(P.name);
  if (!xml.includes('<Task')) {
    log(`本来就没装（找不到 ${P.name}）。`);
    return 0;
  }
  const bat = /<Command>([\s\S]*?)<\/Command>/.exec(xml)?.[1]?.trim() || '';
  if (!P.yes) {
    log('预演：将删除');
    log(`  计划任务 ${P.name}`);
    if (bat) log(`  bat 文件 ${bat}`);
    log('确认执行请加 --yes');
    return 0;
  }
  tryRun('schtasks', ['/Delete', '/TN', P.name, '/F']);
  log(`已删计划任务：${P.name}`);
  if (bat && fs.existsSync(bat)) {
    fs.rmSync(bat, { force: true });
    log(`已删 bat：${bat}`);
  }
  return 0;
}

function install() {
  if (process.platform !== 'win32') {
    log('这个脚本目前只处理 Windows。');
    log('macOS / Linux：`cxa remind --schedule macos|linux` 会打印 launchd / cron 配方。');
    return 2;
  }
  const nodePath = process.execPath;
  const dirPick = pickRunnerDir({ preferred: P.runDir, root: ROOT });

  // 项目目录含空格/中文时，计划里用一个 ASCII junction 指过去（真装时才创建，预演不动系统）
  let cliPath = CLI;
  let junction = '';
  let junctionNote = '';
  if (dirPick.dir && !isPathSafeLite(CLI)) {
    junction = path.join(dirPick.dir, 'code');
    cliPath = path.join(junction, 'src', 'cli.mjs');
    if (fs.existsSync(cliPath)) {
      junctionNote = `复用已有 junction ${junction}`;
    } else if (P.yes) {
      fs.mkdirSync(dirPick.dir, { recursive: true });
      const out = tryRun('cmd', ['/c', `mklink /J "${junction}" "${ROOT}"`]);
      junctionNote = fs.existsSync(cliPath)
        ? `已建 junction ${junction} → 项目目录（卸载用 rmdir 删，不影响代码）`
        : `建 junction 失败：${out.slice(0, 160)}`;
    } else {
      junctionNote = `将建 junction ${junction} → 项目目录（真装时创建）`;
    }
  }
  const logPath = path.join(dirPick.dir || '.', 'remind.log');

  const bad = preflight({ nodePath, cliPath, logPath, runDir: dirPick.dir });
  const days = P.allDays ? 'MON,TUE,WED,THU,FRI,SAT,SUN' : 'MON,TUE,WED,THU,FRI';
  const du = durationArg(P.from, P.to);
  const batPath = dirPick.dir ? path.join(dirPick.dir, `${P.name}.bat`) : '<无可用目录>';
  const create = ['/Create', '/TN', P.name, '/SC', 'WEEKLY', '/D', days, '/ST', P.from, '/RI', String(P.everyMin), '/DU', du, '/TR', batPath, '/F'];

  log('安装计划');
  log(`  bat      ${batPath}`);
  log(`  日志     ${logPath}`);
  log(`  目录理由 ${dirPick.why}`);
  log(`  计划     ${P.from} 起 / 每 ${P.everyMin} 分钟 / 持续 ${du} 小时 / 星期 ${days}`);
  log(`  命令     schtasks ${create.join(' ')}`);
  if (P.notify) log(`  推送     装完顺手配 ${P.notify}${P.key ? '（key 已给）' : '（没给 key，只装任务）'}`);
  if (P.pushUrl) log(`  推送     装完顺手配通用地址：${P.pushUrl}`);

  if (bad.length) {
    log('');
    log('✖ 前置检查没过（这些路径不能进 .bat）：');
    for (const b of bad) log(`   - ${b}`);
    log('  办法：把项目放到纯 ASCII 无空格的目录，或用 --rundir 指一个 ASCII 目录。');
    return 2;
  }
  if (!P.yes) {
    log('');
    log('只是预演，系统没有任何改动。确认执行请加 --yes');
    return 0;
  }

  fs.mkdirSync(dirPick.dir, { recursive: true });
  fs.mkdirSync(path.dirname(logPath), { recursive: true });
  fs.writeFileSync(batPath, batContent({ nodePath, cliPath: CLI, logPath }), 'latin1');
  log('');
  log('① 已写 bat（全 ASCII）');

  log('② 建计划任务…');
  tryRun('schtasks', create);

  log('③ 回读 XML 验证（不信 SUCCESS）…');
  const xml = taskXml(P.name);
  const gotCmd = /<Command>([\s\S]*?)<\/Command>/.exec(xml)?.[1]?.trim() || '';
  const problems = [];
  if (gotCmd !== batPath) problems.push(`Command 不是完整路径：拿到「${gotCmd}」，期望「${batPath}」`);
  // 注意：Windows 会把 60 分钟写成 PT1H，不是 PT60M —— 只认 PT\d+M 会误判为「没有重复间隔」
  if (!/<Repetition>[\s\S]*?<Interval>\s*PT[0-9HM]+\s*<\/Interval>/.test(xml)) problems.push('没有重复间隔');
  if (!/<DaysOfWeek>/.test(xml)) problems.push('没有设置星期');
  if (problems.length) {
    log('✖ 验证失败，已回滚：');
    for (const p of problems) log(`   - ${p}`);
    tryRun('schtasks', ['/Delete', '/TN', P.name, '/F']);
    if (fs.existsSync(batPath)) fs.rmSync(batPath, { force: true });
    log('   已删任务与 bat（不留半成品）');
    return 3;
  }
  log(`   ✓ Command 完整`);
  log(`   ✓ 星期 ${days}，每 ${P.everyMin} 分钟，持续 ${du} 小时`);

  log('④ 真跑一次，确认日志真的多一行（这一步才证明它能跑）…');
  const lines = () => (fs.existsSync(logPath) ? fs.readFileSync(logPath, 'utf8').split(/\r?\n/).length : 0);
  const before = lines();
  tryRun('schtasks', ['/Run', '/TN', P.name]);
  let after = before;
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    after = lines();
    if (after > before) break;
    execFileSync(process.execPath, ['-e', 'setTimeout(()=>{},400)'], { windowsHide: true });
  }
  if (after <= before) {
    log('✖ 跑了但日志没增长 —— 任务可能没真执行（最隐蔽的失败）。任务先留着别删：');
    log(`   schtasks /Query /TN "${P.name}" /V /FO LIST`);
    return 3;
  }
  log(`   ✓ 日志行数 ${before} → ${after}`);

  if (P.pushUrl || (P.notify && P.key)) {
    log('');
    if (P.pushUrl) {
      if (!/^https?:\/\//i.test(P.pushUrl)) {
        log('⚠ --push-url 看起来不是完整地址（要以 http:// 或 https:// 开头），跳过配推送。');
      } else {
        log('⑤ 配推送（通用地址 url 通道）…');
        try {
          run(process.execPath, [CLI, 'notify', 'setup', '--channel', 'url', '--key', P.pushUrl]);
          log('   ✓ 推送已配好（并真发了一条；记得去手机上确认收到）');
        } catch (e) {
          log(`   ⚠ 推送配置失败（任务本身已装好）：${String(e.stdout || e.message).slice(0, 300)}`);
        }
      }
    } else {
      log(`⑤ 配推送（${P.notify}）…`);
      try {
        run(process.execPath, [CLI, 'notify', 'setup', '--channel', P.notify, '--key', P.key]);
        log('   ✓ 推送已配好（并真发了一条）');
      } catch (e) {
        log(`   ⚠ 推送配置失败（任务本身已装好）：${String(e.stdout || e.message).slice(0, 300)}`);
      }
    }
  }

  log('');
  log('完成。');
  log(`  查看   schtasks /Query /TN "${P.name}" /XML`);
  log(`  跑一次 schtasks /Run /TN "${P.name}"`);
  log(`  卸载   node scripts/install-remind.mjs --uninstall --yes`);
  log(`  日志   ${logPath}`);
  return 0;
}

process.exit(P.help ? (log(HELP), 0) : P.status ? status() : P.uninstall ? uninstall() : install());
