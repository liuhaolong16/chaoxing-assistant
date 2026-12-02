#!/usr/bin/env node
/**
 * 「陌生人拿到就能用」的机器证明。
 *
 * 为什么需要它：所有分发缺陷都有一个共同点 —— **在本机永远看不出来**。
 *   · npm 上停在 0.13.0，本机一直用仓库里的源码，`npm i -g` 从没真跑过；
 *   · 离线包 268/268 个条目用反斜杠，Windows 资源管理器能打开，Linux/macOS 解不开；
 *   · `install.sh` 被文档反复提到，但文件本身不存在。
 *
 * 所以这里不查源码、不 grep，直接**当一次陌生人**：在临时目录里把两条分发路径真跑一遍，
 * 只用产出的 `cxa --version` 说话。
 *
 * 判据：任一条跑不出与 package.json 一致的版本号 → 红。
 * 负控：`--expect 9.9.9` 会让三条全红（证明比对真的在比）。
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { extractZip } from './lib/zip-write.mjs';

const ROOT = process.cwd();
// TMP 在下面「清场」段里创建（唯一目录，避免 Windows 目录残留导致假红）
const PKG = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const VERSION = PKG.version;

const argv = process.argv.slice(2);
const onlyIdx = argv.indexOf('--only');
const only = onlyIdx >= 0 ? argv[onlyIdx + 1] : null;
const expectIdx = argv.indexOf('--expect');
const expected = expectIdx >= 0 ? argv[expectIdx + 1] : VERSION;

const results = [];
function check(name, fn) {
  if (only && only !== name) return;
  const t = Date.now();
  try {
    const detail = fn();
    // fn 可以返回 { skipped: '原因' } —— 跳过必须显形，不能混进「通过」计数
    if (detail && typeof detail === 'object' && detail.skipped) {
      results.push({ name, ok: true, skipped: true, detail: detail.skipped, secs: ((Date.now() - t) / 1000).toFixed(1) });
      console.log('⊘ ' + name + '  跳过（' + detail.skipped + '）');
      return;
    }
    results.push({ name, ok: true, detail: detail || '', secs: ((Date.now() - t) / 1000).toFixed(1) });
    console.log(`✓ ${name}  ${detail || ''}`);
  } catch (e) {
    results.push({ name, ok: false, detail: e.message, secs: ((Date.now() - t) / 1000).toFixed(1) });
    console.log(`✗ ${name}  ${e.message}`);
  }
}

/**
 * 找 npm 的真正入口（npm-cli.js），而不是 npm.cmd。
 *
 * 原因：`spawnSync('npm', ...)` 在 Windows 上会以 exit=null 静默失败（.cmd 不能直接可执行），
 * 而 `shell:true` 又会把带空格的参数重新拼成命令行——本项目路径里就有空格（作者的目录带空格），
 * 实测那条路会把 tarball 路径截断。用 `node npm-cli.js` 两条都躲开。
 */
function resolveNpmCli() {
  const near = [
    path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    path.join(path.dirname(process.execPath), '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  ];
  for (const p of near) if (fs.existsSync(p)) return p;
  return null;
}
const NPM_CLI = resolveNpmCli();

function run(cmd, args, opts = {}) {
  const isNpm = cmd === 'npm';
  const realCmd = isNpm && NPM_CLI ? process.execPath : cmd;
  const realArgs = isNpm && NPM_CLI ? [NPM_CLI, ...args] : args;
  const r = spawnSync(realCmd, realArgs, {
    cwd: opts.cwd || ROOT,
    encoding: 'utf8',
    timeout: opts.timeout || 180000,
    env: { ...process.env, ...(opts.env || {}) },
    // 只有实在找不到 npm-cli.js 时才退回 shell（并在回执里说明，不静默）
    shell: !(isNpm && NPM_CLI) && process.platform === 'win32' && /\.(cmd|bat)$/i.test(realCmd),
  });
  const out = `${r.stdout || ''}${r.stderr || ''}`.trim();
  if (r.error) return { code: null, out, err: r.error.message };
  return { code: r.status, out, err: null };
}

/** 版本串必须能在输出里找到；找不到就抛出（不返回布尔，免得被 if 吞掉）。 */
function assertVersion(label, out) {
  if (!out) throw new Error(`${label}：没有任何输出`);
  if (!out.includes(expected)) {
    throw new Error(`${label}：输出里没有 ${expected}\n        实际输出：${out.split('\n').slice(0, 3).join(' | ')}`);
  }
  return out.split('\n')[0].slice(0, 80);
}

/* ------------------------------------------------------------------ 0. 清场 */
// 固定目录名在 Windows 上会撞「目录被占」（上一轮的 node 进程/杀软/索引器还没放开句柄），
// 表现是 `rmSync` 抛 EPERM，整步 0.1 秒就红 —— **这是环境残留，不是产品缺陷**，
// 而它的报错长得跟真失败一样（2026-12-02 连撞两次）。
// 改成「每次一个唯一目录 + 清不掉就换一个」：
//   · 正常情况：先试删固定目录，删不掉就跳过（不影响判定）
//   · 无论如何：本次都在一个**新的唯一目录**里跑，互不干扰
const stamp = `${Date.now()}-${process.pid}`;
function prepareTmp(base) {
  try {
    fs.rmSync(base, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
  } catch {
    /* 删不掉就算了：下面用唯一子目录 */
  }
  const dir = path.join(base, `run-${stamp}`);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}
const TMP_BASE = process.env.CXA_TEST_TMP || path.join(ROOT, '.cxstudy-tmp', 'fresh');
const TMP = prepareTmp(TMP_BASE);
console.log(`fresh-install-test · 期望版本 ${expected} · 临时目录 ${TMP}\n`);

/* ------------------------------------------------------------------ 1. npm 打包 */
let tarball = null;
check('npm-pack', () => {
  const packDir = path.join(TMP, 'pack');
  fs.mkdirSync(packDir, { recursive: true });
  const r = run('npm', ['pack', '--pack-destination', packDir, '--silent']);
  if (r.code !== 0) throw new Error(`npm pack 失败（exit ${r.code}）：${r.out.slice(-300)}`);
  const f = fs.readdirSync(packDir).find((n) => n.endsWith('.tgz'));
  if (!f) throw new Error('npm pack 没产出 .tgz');
  tarball = path.join(packDir, f);
  const kb = (fs.statSync(tarball).size / 1024).toFixed(0);
  return `${f}（${kb}KB）`;
});

/* ------------------------------------------------------------------ 2. 当成用户装一次 */
check('npm-install', () => {
  if (!tarball) throw new Error('上一步没产出 tarball，跳过验证（按失败算）');
  const prefix = path.join(TMP, 'prefix');
  fs.mkdirSync(prefix, { recursive: true });
  // 装一次。**只在瞬时错误上重试一次**，并且把重试打出来 ——
  // 2026-12-02 实测：紧跟在 `pack` 之后跑完整 verify:all 时，这一步偶发失败一次，
  // 单独跑与紧接着再跑都全绿（同一台机器、同一份包），属 npm 自己的锁/网络抖动。
  // 门在发版链上，偶发红会挡住发布，所以对**可识别的瞬时信号**重试；
  // 真正的错（files 白名单漏文件、tarball 坏）重试也一样失败，不会把问题掩盖掉。
  const transient = /EBUSY|EEXIST|EPERM|ENOTEMPTY|ECONNRESET|EAI_AGAIN|ETIMEDOUT|network|socket hang up/i;
  let r = run('npm', ['i', '-g', '--prefix', prefix, '--no-audit', '--no-fund', tarball]);
  if (r.code !== 0 && transient.test(r.out)) {
    console.log('  · npm-install 命中瞬时错误，重试一次：' + r.out.split('\n').filter(Boolean).slice(-2).join(' | '));
    r = run('npm', ['i', '-g', '--prefix', prefix, '--no-audit', '--no-fund', tarball]);
  }
  if (r.code !== 0) throw new Error(`npm i -g 失败（exit ${r.code}）：${r.out.slice(-400)}`);

  // 入口必须是装好的那一份，不是仓库里的那份。
  //
  // **全局安装布局在两种系统上不一样**（CI 在 ubuntu 上实测踩到）：
  //   Windows: <prefix>/node_modules/<pkg>
  //   POSIX  : <prefix>/lib/node_modules/<pkg>   ← npm 的全局前缀约定
  // 只认 Windows 那条会让 CI 红在「装完没有 src/cli.mjs」，看起来像 files 白名单漏了，
  // 其实包是好的、只是路径找错了地方。两个都试，报错时把两处都打出来。
  const cliCandidates = [
    path.join(prefix, 'node_modules', 'cxstudy-toolkit', 'src', 'cli.mjs'),
    path.join(prefix, 'lib', 'node_modules', 'cxstudy-toolkit', 'src', 'cli.mjs'),
  ];
  const installedCli = cliCandidates.find((p) => fs.existsSync(p));
  if (!installedCli) {
    throw new Error(
      `装完没有 src/cli.mjs —— 说明 files 白名单漏了东西。找过：\n  ${cliCandidates.join('\n  ')}`,
    );
  }
  const out = run(process.execPath, [installedCli, '--version']);
  if (out.code !== 0) throw new Error(`装好的 CLI 跑不起来（exit ${out.code}）：${out.out.slice(-300)}`);
  const first = assertVersion('装好的 cxa --version', out.out);

  // 再断言 shim 真的被创建了（用户敲的是 cxa，不是 node 全路径）
  //
  // 不直接执行 .cmd：spawnSync 走 shell 时会把带空格的路径截断（实测报
  // `'D:\deep' is not recognized`），而不走 shell 又根本执行不了 .cmd。
  // 这块是 npm 自己的引号处理，不归本项目；这里只保证 shim 存在且指向装好的包。
  const shim =
    process.platform === 'win32'
      ? path.join(prefix, 'cxa.cmd')
      : path.join(prefix, 'bin', 'cxa');
  if (!fs.existsSync(shim)) throw new Error(`没生成 cxa 入口（期望 ${shim}）`);
  const shimText = fs.readFileSync(shim, 'utf8');
  if (!shimText.includes('cxstudy-toolkit') && !shimText.includes('cli.mjs')) {
    throw new Error(`cxa 入口没指向本包：${shim}`);
  }
  return `${first} · shim 已生成`;
});

/* ------------------------------------------------------------------ 3. 离线包：解压 + 直接跑 */
check('offline-zip', () => {
  // 先 `--check` 只做体检、不落盘；真正缺包时再**真建一次**。
  // 为什么要有这一步：刚 clone 下来的仓库没有 `dist/`，旧实现直接红（「没找到离线包」），
  // 于是「陌生人 clone 下来能不能自验」这件事在这条门上永远失败 —— 实测 2026-12-02。
  const probe = run(process.execPath, ['scripts/make-offline-zip.mjs', '--check']);
  if (probe.code !== 0) throw new Error(`离线包构建失败：${probe.out.slice(-300)}`);
  // 离线包的**唯一落点**是 `dist/release/<ver>/`（2026-12-02 起，避免 dist 根出现同名副本）。
  // 仍然兼容根上的历史位置，免得老检查一跑就红。
  const candidates = [
    path.join(ROOT, 'dist', 'release', VERSION, `chaoxing-assistant-${VERSION}-offline.zip`),
    path.join(ROOT, 'dist', `chaoxing-assistant-${VERSION}-offline.zip`),
  ];
  // **每次都重建**，不用 dist 里现成的那一个。
  //
  // 为什么（第十五位评审实测，2026-12-02）：旧实现在 195 行 `candidates.find(existsSync)`
  // 先捡现成包，只在缺包时才重建。于是 dist 里留一个同名同版本的旧包就能让这条门绿——
  // 它验的变成「我们会不会做包」，而不是「**要发的这个包**是不是现在这份代码打的」。
  // 那正是「产物过期」这一类假绿的老病灶，不能再用「有文件就算过」。
  const built = run(process.execPath, ['scripts/make-offline-zip.mjs']);
  if (built.code !== 0) throw new Error(`离线包构建失败：${built.out.slice(-300)}`);
  const zip = candidates.find((p) => fs.existsSync(p));
  if (!zip) throw new Error(`没找到离线包（找过：${candidates.map((p) => p.replace(ROOT + path.sep, '')).join(' / ')}）`);

  const dest = path.join(TMP, 'unzipped');
  const { files } = extractZip(zip, dest);
  const inner = path.join(dest, `chaoxing-assistant-${VERSION}`);
  if (!fs.existsSync(path.join(inner, 'src', 'cli.mjs'))) {
    throw new Error(`解压后没有 src/cli.mjs（解到 ${dest}）`);
  }
  const out = run(process.execPath, ['src/cli.mjs', '--version'], { cwd: inner });
  if (out.code !== 0) throw new Error(`离线包里的 cxa --version 失败（exit ${out.code}）：${out.out.slice(-200)}`);
  const first = assertVersion('离线包 cxa --version', out.out);

  // 「别人拿到就能用」的**最强证据**：解压出来的目录是自足的 ——
  // 在没有网络、没有 npm install、没有仓库 git 历史的条件下，
  // 它自己的 28 项自检能跑绿。只验 --version 太弱：那只证明入口不崩。
  const st = run(process.execPath, ['scripts/selftest.mjs'], { cwd: inner });
  if (st.code !== 0) {
    throw new Error(`离线包解压后自检不是绿的（exit ${st.code}）——包不自足：${st.out.slice(-400)}`);
  }
  const green = (st.out.match(/自检全绿（(\d+) 项）/) || [])[1];
  if (!green) throw new Error(`离线包自检输出里没有「自检全绿（N 项）」：${st.out.slice(-300)}`);

  return `${files} 个文件 · ${first} · 包内自检 ${green} 项全绿`;
});

/* ------------------------------------------------------------------ 4. 离线包里的安装入口真的在 */
check('install-entry', () => {
  const inner = path.join(TMP, 'unzipped', `chaoxing-assistant-${VERSION}`);
  const need = ['install.cmd', 'install.sh', 'install.ps1', 'llms.txt', 'manifest.json', 'docs/AI-安装引导.md', 'dsh/skills/cxstudy/SKILL.md'];
  const missing = need.filter((f) => !fs.existsSync(path.join(inner, f)));
  if (missing.length) throw new Error(`离线包缺：${missing.join(', ')}`);
  // install.sh 语法：bash 在才查（Windows 上多半没有 bash，明确标"未查"，不算通过）
  const hasBash = run('bash', ['--version']).code === 0;
  // bash 不在 ⇒ 这一项**没验**，标 skipped 而不是 ✓：
  // 「跳过算通过」是本仓反复出现的一类假绿（第十五位评审 2026-12-02 点名 install-entry）。
  if (!hasBash) return { skipped: `${need.length} 个入口文件齐，但 install.sh 语法未查（本机无 bash）` };
  const syn = run('bash', ['-n', path.join(inner, 'install.sh')]);
  if (syn.code !== 0) throw new Error(`install.sh 语法错误：${syn.out.slice(-300)}`);
  return `${need.length} 个入口文件齐 + install.sh 语法通过`;
});

/* ------------------------------------------------------------------ 汇总 */
const bad = results.filter((r) => !r.ok);
const skipped = results.filter((r) => r.skipped);
const passed = results.filter((r) => r.ok && !r.skipped);
console.log('\n================ 汇总 ================');
for (const r of results) console.log(`${r.ok ? (r.skipped ? '⊘' : '✓') : '✗'} ${r.name.padEnd(16)} ${r.secs}s`);
console.log(
  `\n${bad.length ? '✗ 有红项' : '✓ 陌生人能装能跑'}：${passed.length}/${results.length} 通过` +
    (skipped.length ? ` · ${skipped.length} 项跳过（不算通过）：${skipped.map((r) => r.name).join(', ')}` : ''),
);
process.exit(bad.length ? 1 : 0);
