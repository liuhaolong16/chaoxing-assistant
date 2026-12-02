/**
 * 开箱向导的实现（供 `cxa setup` 与 `scripts/setup.mjs` 两个入口共用）。
 *
 * 单一实现的好处：CLI 与脚本不会各写一份然后漂移——这个项目已经吃过两处文档漂移的亏。
 * 出口只有一个 `runSetupWizard(argv) => Promise<exitCode>`，副作用也都在这里。
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { fileURLToPath } from 'node:url';

import { loadCookies, looksLoggedIn } from '../auth/cookies.mjs';
import { listCourses } from '../api/courses.mjs';
import { findChrome, readChromeVersion } from '../browser/chrome.mjs';
import { homeDir, onSystemDrive, systemDriveHint } from '../paths.mjs';
import { initialState, mark, nextStepId, progressLine, renderStep, stepById, toJson } from './steps.mjs';

const SRC_DIR = path.dirname(fileURLToPath(import.meta.url));
export const PROJECT_ROOT = path.resolve(SRC_DIR, '..', '..');
const CLI = path.join(PROJECT_ROOT, 'src', 'cli.mjs');
const INSTALLER = path.join(PROJECT_ROOT, 'scripts', 'install-remind.mjs');

function parseArgs(argv) {
  const has = (k) => argv.includes(`--${k}`);
  const arg = (k, d = '') => {
    const i = argv.indexOf(`--${k}`);
    return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d;
  };
  return {
    json: has('json'),
    dryRun: has('dry-run'),
    yes: has('yes'),
    onlyStep: arg('step', ''),
    delivery: (() => {
      const v = (arg('delivery', 'B') || 'B').toUpperCase();
      return v === 'A' || v === 'NONE' || v === 'N' || v === 'NO' ? v : 'B';
    })(),
    pushUrl: arg('push-url', ''),
    icsDir: arg('ics-dir', path.join(homeDir(), 'calendar')),
  };
}

const run = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', windowsHide: true });
const tryRun = (cmd, args) => {
  try {
    return { ok: true, out: run(cmd, args) };
  } catch (e) {
    return { ok: false, out: String(e.stdout || e.message || '') };
  }
};

export async function runSetupWizard(argv = []) {
  const OPT = parseArgs(argv);
  const say = (s = '') => {
    if (!OPT.json) console.log(s);
  };
  const indent = (s) =>
    String(s)
      .replace(/\s+$/, '')
      .split(/\r?\n/)
      .map((l) => `  ${l}`)
      .join('\n');

  let rl = null;
  const ask = async (q, fb = '') => {
    if (OPT.yes || OPT.json) return fb;
    if (!rl) rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const a = (await rl.question(q)).trim();
    return a || fb;
  };
  const confirm = async (q) => {
    if (OPT.yes) return true;
    return /^y(es)?$/i.test(await ask(`${q} [y/N] `, 'n'));
  };

  const actions = {
    async env() {
      const nodeMajor = Number(process.versions.node.split('.')[0]);
      const chrome = findChrome();
      const ver = chrome ? readChromeVersion(chrome) : null;
      const home = homeDir();
      let writable = false;
      try {
        fs.mkdirSync(home, { recursive: true });
        const probe = path.join(home, '.write-probe');
        fs.writeFileSync(probe, 'ok');
        fs.rmSync(probe, { force: true });
        writable = true;
      } catch {
        writable = false;
      }
      say(`  Node      v${process.versions.node}${nodeMajor >= 22 ? ' ✓' : ' ✖ 需要 ≥22'}`);
      say(`  Chrome    ${chrome ? `${chrome}${ver ? ` (v${ver})` : ''} ✓` : '未找到 ✖（可用 cookie 导入绕过）'}`);
      say(`  配置目录  ${home}${writable ? ' ✓ 可写' : ' ✖ 不可写'}`);
      if (onSystemDrive(home)) say(`  ${systemDriveHint(home)}`);
      if (nodeMajor < 22) return { status: 'fail', reason: 'Node 版本低于 22' };
      if (!writable) return { status: 'fail', reason: `配置目录不可写：${home}` };
      return { status: 'ok', evidence: { node: process.versions.node, chrome: chrome || null, home } };
    },

    async login() {
      const cookies = loadCookies();
      if (looksLoggedIn(cookies) && Object.keys(cookies).length > 5) {
        say('  已有登录态，跳过（要重新登录就删掉 cookies.json 再跑）。');
        return { status: 'skip', why: 'already-logged-in' };
      }
      if (OPT.dryRun) {
        say('  [预演] 会起有头浏览器等你登录；我碰不到你的密码。');
        return { status: 'skip', why: 'dry-run' };
      }
      say('  正在起浏览器…登录完成后我会自动继续（最多等 5 分钟）。');
      const { loginInteractive } = await import('../auth/login.mjs');
      const res = await loginInteractive({ logger: say });
      if (res?.ok) return { status: 'ok', evidence: { cookies: res.count } };
      return {
        status: 'fail',
        reason: `登录没完成：${res?.reason || '超时'}`,
        hint: '可以重跑本步；或自己导出 cookie 文件后：cxstudy auth import <文件>',
      };
    },

    async verify() {
      const res = await listCourses({});
      if (!res.authenticated) return { status: 'fail', reason: '会话不可用（cookie 过期，或刚登录还没生效）' };
      const n = (res.courses || []).length;
      say(`  课程数 ${n}`);
      if (n === 0) {
        say('  ⚠ 0 门课不一定是错（教师号/新号/还没选课），继续。');
      }
      say('');
      say('  登录通了，下面这些现在就能用（提醒/推送都是**可选**的，不做也不影响它们）：');
      say('');
      say('   ① 刷课过任务点 —— 本项目最主要的功能');
      say('      有头真实浏览器、静默连播；默认 1x，要快可加 --rate 2（平台会记倍率，自己权衡）');
      say('        cxa play --cid <id> --clz <id>            （要 cid/clz 就先跑 cxa courses）');
      say('        cxa play --cid <id> --clz <id> --rate 2   （2 倍速；平台可能记录倍率，自己权衡）');
      say('      ⚠ 它只替你播，**不伪造任何任务点/时长**；播了没涨进度先跑 cxa check 看缺哪条。');
      say('');
      say('   ② 课表与空闲 —— cxa schedule --today / cxa plan --days 7');
      say('   ③ 备考档案 —— cxa exam --course <课程名>');
      say('   ④ 老师通知与作业 —— cxa notices --work');
      say('');
      say('  下面几步只是「可选加成」：要提醒才选，不要就跳过。');
      return { status: 'ok', evidence: { courses: n }, warning: n === 0 ? '课程数为 0' : undefined };
    },

    async delivery() {
      const d = OPT.delivery;
      if (d === 'NONE' || d === 'N' || d === 'NO') {
        say('  选了「不要提醒」——跳过。刷课、课表、备考、通知这些照常能用。');
        return { status: 'skip', why: 'user-skipped', evidence: { delivery: 'none' } };
      }
      say(
        d === 'A'
          ? '  选 A：电脑定时查，快上课的事推到你手机（电脑得开着）。'
          : '  选 B：导出 .ics 导进手机日历，系统闹钟提醒（不依赖电脑，最稳）。',
      );
      return { status: 'ok', evidence: { delivery: d } };
    },

    async install(state) {
      const dv = state.steps.delivery;
      const d = dv.evidence?.delivery || OPT.delivery;
      if (d === 'none' || dv.status === 'skip') {
        say('  提醒这一步跳过了，什么都不装。');
        return { status: 'skip', why: 'delivery-skipped' };
      }
      if (d === 'B') {
        if (OPT.dryRun) {
          say(`  [预演] 会导出 .ics 到 ${OPT.icsDir}`);
          return { status: 'skip', why: 'dry-run' };
        }
        say(`  导出日历到 ${OPT.icsDir} …`);
        const r = tryRun(process.execPath, [CLI, 'remind', '--ics', OPT.icsDir, '--days', '30']);
        say(indent(r.out.trim().split(/\r?\n/).slice(-18).join('\n')));
        if (!r.ok) return { status: 'fail', reason: '导出 .ics 失败，看上面的输出' };
        return { status: 'ok', evidence: { icsDir: OPT.icsDir } };
      }
      say('  A 路会创建 Windows 计划任务（持久副作用，随时可卸）。');
      if (OPT.dryRun) {
        say(indent(tryRun(process.execPath, [INSTALLER]).out));
        return { status: 'skip', why: 'dry-run' };
      }
      if (!(await confirm('  确定要装吗？'))) {
        return { status: 'skip', why: 'user-declined', hint: '随时可重跑 `cxstudy setup --step install` 再装' };
      }
      const args = [INSTALLER, '--yes'];
      if (OPT.pushUrl) args.push('--push-url', OPT.pushUrl);
      const r = tryRun(process.execPath, args);
      say(indent(r.out));
      if (!r.ok) return { status: 'fail', reason: '安装计划任务失败（脚本已自动回滚，见上）' };
      return { status: 'ok', evidence: { task: 'cxa-remind' } };
    },

    async push() {
      if (!OPT.pushUrl) {
        say('  没给 --push-url，跳过（以后 `cxstudy notify setup` 可随时配）。');
        return { status: 'skip', why: 'no-push-url' };
      }
      if (OPT.dryRun) {
        say(`  [预演] 会配置通用 url 通道并真发一条到 ${OPT.pushUrl}`);
        return { status: 'skip', why: 'dry-run' };
      }
      say('  配置推送并真发一条 …');
      const r = tryRun(process.execPath, [CLI, 'notify', 'setup', '--channel', 'url', '--key', OPT.pushUrl]);
      say(indent(r.out));
      if (!r.ok) return { status: 'fail', reason: '推送没配通（看上面的排查提示）' };
      return { status: 'ok', evidence: { channel: 'url' } };
    },

    async summary(state) {
      const d = state.steps.delivery.evidence?.delivery || OPT.delivery;
      say('');
      say('明天会发生什么：');
      if (d === 'A' && state.steps.install.status === 'ok') {
        say('  · 工作日 07:00–19:30 每 30 分钟查一次，课开始前 40–70 分钟推到你手机');
        say('  · 电脑关机/睡眠期间不推，这段期间的提醒不补发');
      } else {
        say('  · 手机日历里已有一份课表，系统会提前 10 分钟响');
        say('  · 课表变了要重导一次（重跑这一步即可）');
      }
      say('');
      say('三条最常用（提醒是可选的，下面第二条不要也没关系）：');
      say('  cxa play --cid <id> --clz <id> [--rate 2]   刷课过任务点（最主要的功能）');
      say('  cxa schedule --today                        今天上什么课、在哪');
      say('  cxa notices --work                          老师发了什么、有哪些作业');
      say('');
      say('想让你的 AI 来用（不用记命令）：');
      say('  · 支持 MCP 的客户端 → 配 node mcp/server.mjs（README「接 AI」一节有现成片段）');
      say('  · 其他 AI → 把 docs/AI-DISPATCH.md 给它，里面写了「用户这么说 → 调哪个工具」');
      say('');
      say('想改或关掉：');
      say('  cxstudy setup --step install                        重来一次（可以不装）');
      say('  node scripts/install-remind.mjs --uninstall --yes   只删计划任务');
      say('  node scripts/uninstall.mjs                          看「彻底卸载」会删什么（预演，不删）');
      return { status: 'ok' };
    },
  };

  let state = initialState();
  const startedAt = Date.now();

  if (!OPT.json) {
    say('cxstudy 开箱向导');
    say('每步都会写清「你要做什么 / 我在等什么 / 失败怎么办」。随时 Ctrl+C 退出，已完成的步骤下次自动跳过。');
    say('');
  }

  for (let guard = 0; guard < 20; guard += 1) {
    const id = nextStepId(state);
    if (!id) break;
    if (OPT.onlyStep && id !== OPT.onlyStep) {
      state = mark(state, id, 'skip', { why: 'not-run-this-invocation' });
      continue;
    }
    say(renderStep(stepById(id)));
    if (OPT.dryRun) say('  （预演模式：这一步不会真的执行）');
    let result;
    try {
      result = await actions[id](state);
    } catch (e) {
      result = { status: 'fail', reason: `${e.name}: ${e.message}` };
    }
    const status = result.status || 'fail';
    state = mark(state, id, status, result);
    if (result.evidence) say(`  ✓ ${JSON.stringify(result.evidence)}`);
    if (status === 'fail') {
      say(`  ✖ ${result.reason || '失败'}`);
      if (result.hint) say(`  → ${result.hint}`);
      break;
    }
    if (status === 'skip' && result.why) say(`  （跳过：${result.why}）`);
    say('');
  }

  if (OPT.json) {
    console.log(JSON.stringify({ ...toJson(state), elapsedMs: Date.now() - startedAt, dryRun: OPT.dryRun }, null, 2));
  } else {
    // 「本次跑了什么」与「整个向导到哪了」是两件事：
    // 用 --step 只跑一步时，不能把整体进度（例如 7/7）当成本次结果报出来。
    if (OPT.onlyStep) {
      say('本次只跑了第「' + stepById(OPT.onlyStep).title + '」这一步。整个向导：' + progressLine(state));
    } else {
      say(progressLine(state));
    }
    say(
      nextStepId(state)
        ? '还没走完：按上面的提示处理，然后重跑本向导即可（已完成的步骤会自动跳过）。'
        : OPT.onlyStep
          ? '这一步做完了 ✓'
          : '全部完成 ✓',
    );
  }
  if (rl) rl.close();
  // 只跑一步（--step）时，退出码看这一步的结果，而不是「整个向导还没走完」。
  if (OPT.onlyStep) {
    const one = state.steps[OPT.onlyStep];
    return one && one.status === 'ok' ? 0 : 1;
  }
  return nextStepId(state) ? 1 : 0;
}
