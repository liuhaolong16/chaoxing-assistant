#!/usr/bin/env node
/**
 * 发布纪律门：**分发线本身**是否自洽。
 *
 * 为什么需要它（第十一位评审的硬阻断 #1）：
 *   README 让人 `npm i -g github:liuhaolong16/chaoxing-assistant`，
 *   而 `origin/main` 当时是 **0.22.55** —— 照做就装到很旧的版本。
 *   现有 preflight 只查「本地这棵树」：版本号一致、CHANGELOG 有段、tag 在 HEAD。
 *   它**查不到**「远端默认分支落后」「tag 只在本地」这类事，于是全绿也发不出去。
 *
 * 四条判据（都需要网络，所以放在 preflight 阶段，不进 verify:all）：
 *   1. 远端默认分支上的 package.json 版本 == 本地版本
 *   2. 远端存在 v<本地版本> 这个 tag
 *   3. 远端默认分支是 HEAD 的祖先（否则说明发布线没合进去）
 *   4. npm registry 上的版本 == 本地版本（可选，npm 不通不算红，标 skipped）
 *
 * 判不了（没网 / 没有 origin / 取不到）一律算 **FAIL**，不算通过 ——
 * 「查不到就当没问题」正是这条路上一路假绿的成因。
 *
 * 用法：
 *   node scripts/check-release-ref.mjs          人类可读
 *   node scripts/check-release-ref.mjs --json   机器可读
 * 退出码：0 全过 / 1 有硬红 / 3 有判不了（也算不通过，但单独标记）
 */
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { verdict } from './lib/gate-verdict.mjs';

const AS_JSON = process.argv.includes('--json');
// 不要用 `new URL(...).pathname`：它保留百分号编码，路径里有空格或中文就变成
// `D:\deep%20seek%E5%B7%A5...`，读 package.json 直接 ENOENT（2026-12-02 在中文+空格目录实测）。
// 必须用 fileURLToPath 把 URL 真正解码成本地路径。
const ROOT = fileURLToPath(new URL('..', import.meta.url));

function run(cmd, args, timeout = 20000, shell = false) {
  const r = spawnSync(cmd, args, {
    encoding: 'utf8',
    timeout,
    windowsHide: true,
    cwd: ROOT,
    shell,
  });
  return { ok: r.status === 0, out: `${r.stdout || ''}`, err: `${r.stderr || ''}`, status: r.status };
}

const version = JSON.parse(fs.readFileSync(`${ROOT}/${'package.json'}`, 'utf8')).version;
const results = [];
const add = (id, title, ok, detail, skipped = false) =>
  results.push({ id, title, ok, detail, skipped });

// —— 1. 远端默认分支的版本 ——
const remoteHead = run('git', ['symbolic-ref', 'refs/remotes/origin/HEAD']);
const defaultBranch = remoteHead.ok
  ? remoteHead.out.trim().replace('refs/remotes/origin/', '')
  : 'main';
add(
  'default-branch',
  `远端默认分支是 ${defaultBranch}`,
  remoteHead.ok,
  remoteHead.ok ? `origin/HEAD → ${defaultBranch}` : '取不到 origin/HEAD（没有远端或未 fetch）',
  !remoteHead.ok,
);

// 从远端读 package.json 的版本（不依赖本地工作区）
const showRemotePkg = run('git', ['show', `origin/${defaultBranch}:package.json`]);
let remoteVersion = null;
if (showRemotePkg.ok) {
  try {
    remoteVersion = JSON.parse(showRemotePkg.out).version;
  } catch {
    remoteVersion = null;
  }
}
add(
  'remote-version',
  `远端 origin/${defaultBranch} 的版本 == 本地`,
  remoteVersion === version,
  remoteVersion === null
    ? `取不到 origin/${defaultBranch}:package.json`
    : `远端 ${remoteVersion} / 本地 ${version}`,
  remoteVersion === null,
);

// —— 2. 远端有该 tag ——
const lsTags = run('git', ['ls-remote', '--tags', 'origin', `v${version}`], 30000);
const hasRemoteTag = lsTags.ok && lsTags.out.trim().length > 0;
add(
  'remote-tag',
  `远端有 v${version}`,
  hasRemoteTag,
  !lsTags.ok ? 'git ls-remote 失败（无网/无远端）' : hasRemoteTag ? `v${version} 已推送` : `v${version} **只在本地**`,
  !lsTags.ok,
);

// —— 3. 远端默认分支是 HEAD 的祖先 ——
const ancestor = run('git', ['merge-base', '--is-ancestor', `origin/${defaultBranch}`, 'HEAD']);
add(
  'default-is-ancestor',
  `origin/${defaultBranch} 是 HEAD 的祖先`,
  ancestor.ok,
  ancestor.ok
    ? `${defaultBranch} 已包含在发布线里`
    : `发布线未包含 origin/${defaultBranch}（说明 main 落后或有分叉）`,
);

// —— 3b. 本地没有未推送的提交 ——
//
// 为什么必须单独加这一条（第十五位评审实测，2026-12-02）：
//   「origin/main 是 HEAD 的祖先」只说明**远端是本地的一部分**，
//   它对「本地领先远端一个提交」照样判绿 —— 那一刻 HEAD `75f39ce` 根本没推，
//   门却说「已包含在发布线里」。祖先关系分不清「已推」与「本地领先」，
//   而「我修完了」与「别人拿得到」正是发布这一步的关键区别。
const aheadOut = run('git', ['rev-list', '--count', `origin/${defaultBranch}..HEAD`]);
const ahead = Number.parseInt(`${aheadOut.out}`.trim(), 10);
const aheadOk = aheadOut.ok && Number.isFinite(ahead) && ahead === 0;
add(
  'no-unpushed-commits',
  '本地没有未推送的提交',
  aheadOk,
  aheadOk
    ? `HEAD 与 origin/${defaultBranch} 一致（0 个未推送提交）`
    : aheadOut.ok
      ? `本地领先 origin/${defaultBranch} ${ahead} 个提交 —— 别人拉不到这些修复`
      : `取不到领先数（${`${aheadOut.err}`.trim().slice(0, 80) || '空输出'}）`,
);

// —— 4. npm registry 版本（可选）——
// 包名必须从 package.json 取：npm 上的 `cxa` 是**别人的包**（@0.0.3），
// 写死 `cxa` 会让这项永远「判不了」，修好后又会拿 0.0.3 比 0.23.7 → 永久假红。
const pkgName = JSON.parse(fs.readFileSync(`${ROOT}/package.json`, 'utf8')).name;
// Windows 上 npm 是 npm.cmd：shell:false 会 ENOENT，导致这项永远「判不了」（假信号）。
const npmView = run('npm', ['view', pkgName, 'version'], 25000, true);
if (!npmView.ok) {
  add(
    'npm-version',
    'npm 上的版本',
    false,
    `npm view ${pkgName} 失败：${(npmView.err || npmView.out || '').trim().slice(0, 160) || '(无输出)'}`,
    true,
  );
} else {
  const pub = npmView.out.trim();
  add('npm-version', 'npm 上的版本 == 本地', pub === version, `npm ${pub || '(空)'} / 本地 ${version}`);
}

// —— 汇总 ——
const hard = results.filter((r) => !r.ok && !r.skipped);
const skipped = results.filter((r) => r.skipped);

if (AS_JSON) {
  console.log(JSON.stringify({ version, defaultBranch, results }, null, 2));
} else {
  console.log(`# 发布纪律门 · 本地 ${version} · 远端默认分支 ${defaultBranch}\n`);
  for (const r of results) {
    const mark = r.ok ? '✓' : r.skipped ? '? 判不了' : '✗';
    console.log(`${mark} ${r.title}  — ${r.detail}`);
  }
  console.log('');
  if (hard.length) {
    console.log(`✗ ${hard.length} 项硬红：${hard.map((r) => r.id).join(', ')}`);
    console.log('  修法：git checkout 默认分支 → merge --no-ff 发布线 → push；再 git push origin --tags');
  } else if (skipped.length) {
    console.log(`? ${skipped.length} 项判不了（不算通过）：${skipped.map((r) => r.id).join(', ')}`);
  } else {
    console.log('✓ 分发线自洽：远端版本、tag、祖先关系、registry 全都对得上');
  }
}

verdict('release-ref', hard.length === 0 && skipped.length === 0, hard.length ? `${hard.length} 项硬红` : skipped.length ? `${skipped.length} 项判不了` : '分发线自洽');
process.exit(hard.length === 0 && skipped.length === 0 ? 0 : hard.length ? 1 : 3);
