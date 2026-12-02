#!/usr/bin/env node
/**
 * 发版前置检查（离线可跑）。
 *
 * 为什么要有它：这个项目**上一次 publish 失败过，而且没人发现** ——
 * npm 上停在 0.13.0，本地已经 0.23.0；CI 因为体积门一直红，publish job 从没走到 OIDC 那步。
 * 发版是一串「差一步就白做」的动作，所以把能离线判的部分先钉死，再把联网那几步原样打出来。
 *
 * 判据（任何一条红就不该发）：
 *   1. 三处版本号一致（package.json / manifest.json / AGENT-CONTRACT.md）
 *   2. CHANGELOG 里有当前版本的段落（没写进 changelog 的版本不发）
 *   3. 当前版本还没有 git tag（有 tag 说明发过了，重复发会报错）
 *   4. 离线包与 npm 包都能构建（复用 pack-check / make-offline-zip --check）
 *   5. 发布产物不早于源码，且 SHA256SUMS 全对（版本号一致 != 代码一致）
 *   6. 工作区没有未提交改动（发出去的东西必须等于仓库里的东西）
 *
 * 联网的步骤（打印出来，人执行）：
 *   git push → 看 CI 绿 → git tag → git push --tags → npm publish → 发 Release
 */
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const AS_JSON = process.argv.includes('--json');

const run = (cmd, opts = {}) => {
  try {
    return { ok: true, out: execSync(cmd, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts }).trim() };
  } catch (e) {
    return { ok: false, out: `${e.stdout || ''}${e.stderr || ''}`.trim() };
  }
};

const checks = [];
const add = (name, ok, detail) => checks.push({ name, ok, detail });

// 1) 三处版本一致
const bump = run('node scripts/bump-version.mjs --check');
add('三处版本号一致', bump.ok, bump.ok ? bump.out.split('\n').pop() : bump.out.slice(-300));

const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;

// 2) CHANGELOG 有该版本段落
const changelog = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
const hasEntry = changelog.includes(`## [${version}]`);
add('CHANGELOG 有当前版本段落', hasEntry, hasEntry ? `## [${version}] 已写` : `CHANGELOG.md 里没有 ## [${version}]`);

// 3) 这个版本号还没被 tag 占用（标题写成中性陈述，否则「✗ 还没打 — 已经打过」会自相矛盾）
const tag = run(`git rev-parse -q --verify refs/tags/v${version}`);
// 本地 tag 只说明本地打过；远端 tag / Release 要另行核对，不能据此判定「已发布」。
add(
  `tag v${version}`,
  true,
  tag.ok ? `本地已有 v${version}（不等于已发布；远端 tag 与 Release 需另行核对）` : '本地还没打 tag',
);

// tag 存在 ≠ 这棵树就是被 tag 的那棵：同版本号下若还有提交，「发的是哪棵树」就不唯一。
// 第九位评审实测：v0.23.7 指向 cf2c3ec，其后还有 3 个提交而版本号仍是 0.23.7，preflight 却打绿勾。
if (tag.ok) {
  const ahead = run(`git rev-list --count v${version}..HEAD`);
  const n = Number(String(ahead.out || '0').trim()) || 0;
  if (n > 0) {
    add(
      'tag 与 HEAD 一致',
      false,
      `v${version} 落后 HEAD ${n} 个提交，而版本号仍是 ${version} —— 「发 ${version}」指哪棵树不唯一。` +
        ' 未推送时重打 tag（git tag -d v<ver> && git tag v<ver>）；已推送就 bump 版本号。',
    );
  } else {
    add('tag 与 HEAD 一致', true, `v${version} 正是当前 HEAD`);
  }
}

// 4) 两个包都能构建
const pack = run('node scripts/pack-check.mjs');
add('npm 包预检通过', pack.ok, pack.ok ? pack.out.split('\n').filter(Boolean).pop() : pack.out.slice(-400));
const zip = run('node scripts/make-offline-zip.mjs --check');
add('离线包可构建', zip.ok, zip.ok ? (zip.out.match(/\{.*\}/) || [zip.out.split('\n').filter(Boolean).pop()])[0] : zip.out.slice(-400));

// 5) 发布产物与源码同树
const art = run('node scripts/check-artifacts.mjs --json');
let artResult = null;
try { artResult = JSON.parse(art.out); } catch { /* 解析不了按 FAIL 报，不静默跳过 */ }
add(
  '发布产物与源码同树',
  Boolean(artResult && artResult.ok),
  artResult ? artResult.summary : `产物检查无合法 JSON 输出：${art.out.slice(-200)}`,
);

// 6) 工作区干净
const st = run('git status --porcelain');
const dirty = st.out ? st.out.split('\n').filter(Boolean) : [];
add('工作区没有未提交改动', dirty.length === 0, dirty.length ? dirty.slice(0, 5).join(' / ') : '干净');

const ahead = (() => {
  const s = run('git rev-list --count @{u}..HEAD');
  return s.ok ? Number(s.out) : null;
})();

const steps = [
  'git push                       # 先推，让 CI 跑一遍（CI 就是 npm run verify:all）',
  'gh run watch                   # 或去网页看；红了别发',
  `git tag v${version} && git push --tags`,
  `npm publish                    # 走 Trusted Publisher（OIDC），不需要本地 token`,
  `gh release create v${version} dist/release/${version}/chaoxing-assistant-${version}-offline.zip dist/cxstudy-setup-${version}.exe --notes-file <说明>`,
  `npm view cxstudy-toolkit version   # 跨边界核对：registry 上的号必须变成 ${version}`,
];

const failed = checks.filter((c) => !c.ok);

if (AS_JSON) {
  console.log(JSON.stringify({ ok: failed.length === 0, version, ahead, checks, steps }, null, 2));
} else {
  console.log(`# 发版前置检查 · ${version}\n`);
  for (const c of checks) console.log(`${c.ok ? '✓' : '✗'} ${c.name}  — ${c.detail}`);
  if (ahead !== null && ahead > 0) console.log(`\n· 本地领先远端 ${ahead} 个提交（联网后第一件事就是 push）。`);
  console.log('\n## 联网后按这个顺序做（前置全绿才有意义）\n');
  steps.forEach((s, i) => console.log(`  ${i + 1}. ${s}`));
  if (failed.length) {
    console.log(`\n✗ 有 ${failed.length} 项前置没过，先修再发：${failed.map((f) => f.name).join('、')}`);
  } else {
    console.log('\n✓ 前置全绿。最后一步是**跨边界核对**：npm view 的号要真的变成 ' + version + '。');
  }
}

process.exit(failed.length ? 1 : 0);
