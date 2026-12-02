#!/usr/bin/env node
/**
 * 一条命令出「桌面客户端 + 单文件安装器」。
 *
 *   node scripts/build-launcher.mjs            真出包
 *   node scripts/build-launcher.mjs --dry-run  只打印计划（不编译、不写 dist）
 *
 * 产物（版本号只从 manifest.json 的 pkgVersion 取，不接受命令行传版本——消灭第二套版本源）：
 *   dist/cxstudy-launcher-<ver>.zip   便携版（解压双击 Launcher.exe）
 *   dist/cxstudy-setup-<ver>.exe      单文件安装器（内嵌上面那个 zip）
 *
 * 为什么要自己包一层而不是沿用外部工程的 build-launcher.ps1：
 *   1) .ps1 有 BOM / 引号 / 5.1 解析坑，这里是零依赖 Node；
 *   2) csc 会按系统代码页解释源文件，中文字面量有变成乱码的风险 —— 本脚本显式传
 *      /codepage:65001，并在产物门里**真的去 exe 里找「超星小助手」**。
 *      实测更正（2026-12-01，本机中文 Windows）：**去掉 /codepage 并没有复现乱码**，
 *      所以这一条是预防措施，不是已被证实的故障修复；能证实的是——
 *      「exe 里找中文」这个检查本身有效（含该串的 exe 命中、不含的不命中）。
 *   3) 版本一致性、体积、内嵌资源、BUILD-INFO 都在这里一次性校验完。
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url)).replace(/[\\/]$/, '');
const DRY = process.argv.includes('--dry-run');
const DIST = path.join(ROOT, 'dist');
const STAGE_ROOT = path.join(ROOT, '_launcher-stage');
const APP_NAME = 'cxstudy-assistant';
const CSC = 'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe';

const log = (...a) => console.log(...a);
const die = (msg) => {
  console.error('\n✖ ' + msg);
  process.exit(1);
};

/**
 * 可选 Authenticode 签名：没配证书就明确打「未签名」，不能静默当通过。
 * 环境变量由 CI/本机注入，不把证书或密码写进仓库。
 *   CXSTUDY_SIGN_PFX           PFX 文件绝对路径
 *   CXSTUDY_SIGN_PFX_PASSWORD  PFX 密码
 *   CXSTUDY_TIMESTAMP_URL      时间戳服务（默认 DigiCert）
 */
const SIGN_SCRIPT = path.join(ROOT, 'scripts', 'sign-windows.ps1');
function signFile(file) {
  const pfx = process.env.CXSTUDY_SIGN_PFX;
  if (!pfx) {
    log(`签名: 跳过（未配置 CXSTUDY_SIGN_PFX）→ 未签名: ${path.basename(file)}`);
    return false;
  }
  if (!fs.existsSync(pfx)) die(`CXSTUDY_SIGN_PFX 指向的证书不存在: ${pfx}`);
  if (!fs.existsSync(SIGN_SCRIPT)) die(`缺少签名脚本: ${SIGN_SCRIPT}`);
  log(`签名: ${path.basename(file)} …`);
  execFileSync(
    'powershell',
    [
      '-NoProfile',
      '-ExecutionPolicy', 'Bypass',
      '-File', SIGN_SCRIPT,
      '-FilePath', file,
      '-PfxPath', pfx,
      '-PfxPassword', process.env.CXSTUDY_SIGN_PFX_PASSWORD || '',
      '-TimestampUrl', process.env.CXSTUDY_TIMESTAMP_URL || 'http://timestamp.digicert.com',
    ],
    { stdio: 'inherit' },
  );
  log(`签名: ✓ ${path.basename(file)}`);
  return true;
}

// ---------- 版本：唯一来源 ----------
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
const VER = String(manifest.pkgVersion || '').trim();
if (!/^\d+\.\d+\.\d+$/.test(VER)) die(`manifest.json 的 pkgVersion 不是 x.y.z：${JSON.stringify(manifest.pkgVersion)}`);

const launcherZip = path.join(DIST, `cxstudy-launcher-${VER}.zip`);
const setupExe = path.join(DIST, `cxstudy-setup-${VER}.exe`);

log(`版本（来自 manifest.json）: ${VER}`);
log(`产物: ${path.basename(launcherZip)} / ${path.basename(setupExe)}`);

// ---------- 版本纪律：同版本不重出 ----------
// 例外：只有 zip、没有 setup.exe = 上一次构建**失败**留下的半成品（本脚本失败时会自己清理，
// 但 csc 中途报错、进程被杀等情况可能留下）。这种半成品不算「已发布」，删掉重来。
const haveZip = fs.existsSync(launcherZip);
const haveExe = fs.existsSync(setupExe);
if (haveZip && !haveExe) {
  log(`清理上次失败留下的半成品: ${path.basename(launcherZip)}（没有配套 setup.exe）`);
  fs.rmSync(launcherZip, { force: true });
} else if (haveZip || haveExe) {
  die(
    `dist 里已有 ${VER} 的产物：\n  ${haveZip ? launcherZip : ''}\n  ${haveExe ? setupExe : ''}\n` +
      `先升版本: node scripts/bump-version.mjs patch`,
  );
}

// ---------- 前置：csc ----------
if (!fs.existsSync(CSC)) die(`找不到 csc.exe（需要 .NET Framework 4.x）: ${CSC}`);
const launcherCs = path.join(ROOT, 'launcher', 'Launcher.cs');
const featureCs = path.join(ROOT, 'launcher', 'FeatureCenter.cs');
const installerCs = path.join(ROOT, 'launcher', 'Installer.cs');
const iconIco = path.join(ROOT, 'launcher', 'assets', 'app.ico');
const iconPng = path.join(ROOT, 'launcher', 'assets', 'icon.png');
// 0.24.0：启动器用到的美术素材，全部嵌进 exe（安装包体只多 ~0.6MB，换图不用带外部文件）
const ART = ['hero.jpg', 'feature-hero.jpg', 'mascot.png', 'pattern.jpg', 'ic-today.png', 'ic-course.png', 'ic-ext.png', 'empty.jpg'];
for (const f of [launcherCs, featureCs, installerCs]) if (!fs.existsSync(f)) die(`缺少源文件: ${f}`);
if (!fs.existsSync(iconIco) || !fs.existsSync(iconPng))
  die(`缺少图标资源: ${iconIco} / ${iconPng}（用 launcher/assets/make-icon.py 生成）`);
for (const f of ART) if (!fs.existsSync(path.join(ROOT, 'launcher', 'assets', f))) die(`缺少美术素材: launcher/assets/${f}`);

if (DRY) {
  log('\n（dry-run）会做：');
  log('  1. 复制 toolkit + runtime/node.exe + 两个 .cmd 到 stage');
  log('  2. csc /codepage:65001 编译 Launcher.exe');
  log('  3. 打 cxstudy-launcher-' + VER + '.zip');
  log('  4. csc 内嵌 zip 编译 cxstudy-setup-' + VER + '.exe');
  log('  5. 过 5 道产物门（体积 / 内嵌条目 / BUILD-INFO / 版本 / exe 中文不乱码）');
  process.exit(0);
}

// ---------- 1. stage ----------
fs.rmSync(STAGE_ROOT, { recursive: true, force: true });
const appDir = path.join(STAGE_ROOT, APP_NAME);
fs.mkdirSync(appDir, { recursive: true });

const EXCLUDE = [
  /^dist([\\/]|$)/,
  /^_launcher-stage([\\/]|$)/,
  /^_stage([\\/]|$)/,
  /^node_modules([\\/]|$)/,
  /^\.git([\\/]|$)/,
  /^\.cxstudy-evidence([\\/]|$)/,
  /^\.cxstudy-tmp([\\/]|$)/,
  /^\.cxstudy-questions([\\/]|$)/,
  /^\.preview([\\/]|$)/,
  /^launcher([\\/]|$)/, // 源码不进包，编译产物单独放
  /\.zip$/i,
  /\.tgz$/i,
];
const COPY_ENTRIES = ['src', 'scripts', 'docs', 'dsh', 'extension', 'mcp', 'share', 'workbuddy', 'test', 'licenses', 'package.json', 'manifest.json', 'AGENT-CONTRACT.md', 'llms.txt', 'README.md', 'QUICKSTART.md', 'CLAUDE.md', '.cursorrules', 'GEMINI.md', 'LICENSE', 'DISCLAIMER.md', 'COMMERCIAL.md', 'COMMERCIAL-LICENSE-TEMPLATE.md', 'NOTICE.md'];

function copyTree(src, dst, relBase = '') {
  const st = fs.statSync(src);
  const rel = relBase;
  if (EXCLUDE.some((re) => re.test(rel))) return 0;
  if (st.isDirectory()) {
    fs.mkdirSync(dst, { recursive: true });
    let n = 0;
    for (const e of fs.readdirSync(src)) n += copyTree(path.join(src, e), path.join(dst, e), rel ? rel + '/' + e : e);
    return n;
  }
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
  return 1;
}

const toolkitDir = path.join(appDir, 'toolkit');
let copied = 0;
for (const e of COPY_ENTRIES) {
  const p = path.join(ROOT, e);
  if (!fs.existsSync(p)) continue;
  copied += copyTree(p, path.join(toolkitDir, e), e);
}
if (!fs.existsSync(path.join(toolkitDir, 'src', 'cli.mjs'))) die('stage 里没有 toolkit/src/cli.mjs，复制失败');

// runtime/node.exe：从当前进程的 node 复制（不下载、不猜路径）
const nodeDst = path.join(appDir, 'runtime', 'node.exe');
fs.mkdirSync(path.dirname(nodeDst), { recursive: true });
fs.copyFileSync(process.execPath, nodeDst);
const nodeVersion = execFileSync(process.execPath, ['--version'], { encoding: 'utf8' }).trim();

// 安装/卸载脚本
for (const f of ['install-launcher.cmd', 'uninstall-launcher.cmd']) {
  fs.copyFileSync(path.join(ROOT, 'launcher', 'assets', f), path.join(appDir, f));
}

log(`stage: toolkit ${copied} 个文件 + node ${nodeVersion}`);

// BUILD-INFO.json（Launcher 用它显示版本）
const buildInfo = {
  pkgVersion: VER,
  kind: 'launcher',
  builtAt: new Date().toISOString(),
  nodeVersion,
  cscPath: CSC,
};
fs.writeFileSync(path.join(appDir, 'BUILD-INFO.json'), JSON.stringify(buildInfo, null, 2), 'utf8');

// ---------- 2. 编译 Launcher ----------
const csCommon = ['/nologo', '/target:winexe', '/optimize', '/codepage:65001'];
const launcherExe = path.join(appDir, 'Launcher.exe');
const artResources = ART.map((f) => `/resource:${path.join(ROOT, 'launcher', 'assets', f)},${f}`);
// 版本号来自 package.json，生成临时 AssemblyInfo，避免 exe 属性里永远是 0.0.0.0
const versionCs = path.join(DIST, '.version.g.cs');
fs.writeFileSync(versionCs, `using System.Reflection;
[assembly: AssemblyVersion("${VER}.0")]
[assembly: AssemblyFileVersion("${VER}.0")]
`, 'utf8');
log('编译 Launcher.exe …');
try {
  execFileSync(CSC, [...csCommon, '/win32icon:' + iconIco, '/resource:' + iconIco + ',appicon.ico', '/resource:' + iconPng + ',appicon.png', ...artResources, '/r:System.Windows.Forms.dll', '/r:System.Drawing.dll', '/r:System.Web.Extensions.dll', `/out:${launcherExe}`, launcherCs, featureCs, versionCs], { stdio: 'inherit' });
} catch {
  try { fs.unlinkSync(versionCs); } catch {}
  die('Launcher 编译失败（若报 CS0016，先关掉正在运行的 Launcher.exe / setup.exe）');
}
const launcherSigned = signFile(launcherExe);

// ---------- 3. 打 launcher zip ----------
fs.mkdirSync(DIST, { recursive: true });
log('打 launcher zip …');
execFileSync('powershell', ['-NoProfile', '-Command', `Compress-Archive -Path '${appDir}' -DestinationPath '${launcherZip}' -Force`], { stdio: 'inherit' });
if (!fs.existsSync(launcherZip)) die('launcher zip 没有产出');

// ---------- 4. 编译安装器（内嵌 zip） ----------
log('编译 setup.exe（内嵌 payload）…');
try {
  execFileSync(
    CSC,
    [
      ...csCommon,
      '/win32icon:' + iconIco,
      '/r:System.Windows.Forms.dll',
      '/r:System.Drawing.dll',
      '/r:System.IO.Compression.dll',
      '/r:System.IO.Compression.FileSystem.dll',
      `/resource:${launcherZip},payload.zip`,
      `/out:${setupExe}`,
      installerCs,
      versionCs,
    ],
    { stdio: 'inherit' },
  );
} catch {
  try { fs.unlinkSync(versionCs); } catch {}
  die('Setup 编译失败');
}
try { fs.unlinkSync(versionCs); } catch {}
const setupSigned = signFile(setupExe);

// ---------- 5. 产物门 ----------
log('\n=== 产物门 ===');
const problems = [];
const zipSize = fs.statSync(launcherZip).size;
const exeSize = fs.statSync(setupExe).size;
if (zipSize < 10 * 1024 * 1024) problems.push(`launcher zip 只有 ${(zipSize / 1048576).toFixed(2)}MB，像是没带 runtime/node.exe`);
if (exeSize < 10 * 1024 * 1024) problems.push(`setup.exe 只有 ${(exeSize / 1048576).toFixed(2)}MB，payload 可能没内嵌`);

const list = execFileSync('tar', ['-tf', launcherZip], { encoding: 'utf8' }).split(/\r?\n/).filter(Boolean);
for (const need of ['Launcher.exe', 'runtime/node.exe', 'toolkit/src/cli.mjs', 'BUILD-INFO.json', 'install-launcher.cmd']) {
  if (!list.some((l) => l.endsWith(need))) problems.push(`zip 里缺 ${need}`);
}

// BUILD-INFO 版本 == 文件名版本（读回 zip 里的内容，不信任 stage）
const extracted = execFileSync('tar', ['-xOf', launcherZip, `${APP_NAME}/BUILD-INFO.json`], { encoding: 'utf8' });
let info = {};
try {
  info = JSON.parse(extracted);
} catch {
  problems.push('zip 里的 BUILD-INFO.json 解不开');
}
if (info.pkgVersion !== VER) problems.push(`BUILD-INFO.pkgVersion=${info.pkgVersion} 与文件名版本 ${VER} 不一致`);

// exe 里的中文：csc 若按 ANSI 解码源码，这里会找不到
// **必须按两种对齐各扫一遍**：PE 里 .NET 的 UTF-16 串不一定落在偶数文件偏移上，
// 只解 offset 0 会漏掉奇数偏移的串（实测 0.17.4：「probe-overflow」只出现在奇数偏移，
// 「本轮完成」只出现在偶数偏移 —— 单靠一种对齐得出的结论是运气）。
const exeBytes = fs.readFileSync(launcherExe);
const exeUtf16 = [exeBytes.toString('utf16le'), exeBytes.slice(1).toString('utf16le')];
const exeHas = (s) => exeUtf16.some((t) => t.includes(s));
if (!exeHas('超星小助手')) problems.push('Launcher.exe 里找不到「超星小助手」—— 窗口标题的中文没进 exe（检查源码编码 / /codepage:65001）');

if (problems.length) {
  fs.rmSync(launcherZip, { force: true });
  fs.rmSync(setupExe, { force: true });
  fs.rmSync(STAGE_ROOT, { recursive: true, force: true });
  die('产物门失败：\n  - ' + problems.join('\n  - '));
}

log(`  ✓ 体积：launcher ${(zipSize / 1048576).toFixed(2)}MB / setup ${(exeSize / 1048576).toFixed(2)}MB`);
log(`  ✓ 内嵌条目：${list.length} 条，关键 5 项齐`);
log(`  ✓ BUILD-INFO.pkgVersion = ${info.pkgVersion}`);
log(`  ✓ Launcher.exe 中文不乱码（命中「超星小助手」）`);

fs.rmSync(STAGE_ROOT, { recursive: true, force: true });

// 产物哈希清单：交付/核对用，和 Release 里的 SHA256SUMS.txt 同一个格式
const sha256 = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const sums = [
  `${sha256(launcherZip)}  ${path.basename(launcherZip)}`,
  `${sha256(setupExe)}  ${path.basename(setupExe)}`,
].join('\n') + '\n';
fs.writeFileSync(path.join(DIST, 'SHA256SUMS.txt'), sums, 'utf8');

log('\n完成：');
log('  ' + launcherZip);
log('  ' + setupExe);
log('  ' + path.join(DIST, 'SHA256SUMS.txt'));
log(`  签名: launcher ${launcherSigned ? '已签' : '未签'} / setup ${setupSigned ? '已签' : '未签'}`);
log('\n安装: setup.exe 双击，或 setup.exe --silent --dest D:\\某个目录');
