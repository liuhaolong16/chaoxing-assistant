/**
 * 卸载：摘掉「装的时候留下」的东西。
 *
 * 设计取舍：
 *   - **默认 dry-run**：先列出会删什么，一个都不删；
 *   - `--yes` 才真删；`--keep-creds` 保留 cookies.json / notify.json（下次不用重新登录）；
 *   - **不删代码目录**：只打印路径让用户自己删——脚本误删代码是不可接受的。
 *
 * 为什么会漏：`install.ps1` 会做三件持久的事（npm link 注册全局命令、生成 bin shim、
 * 可选装计划任务），用户想「彻底删掉」时根本不知道有这三样。
 *
 * 用法：
 *   node scripts/uninstall.mjs                 # 只看会删什么
 *   node scripts/uninstall.mjs --yes           # 真删
 *   node scripts/uninstall.mjs --yes --keep-creds
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { homeDir } from '../src/paths.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const args = process.argv.slice(2);
const has = (f) => args.includes(`--${f}`);
const YES = has('yes');
const KEEP_CREDS = has('keep-creds');
const IS_WIN = process.platform === 'win32';

const CREDS = ['cookies.json', 'notify.json'];
const items = [];

function whichCmd(name) {
  try {
    const out = execFileSync(IS_WIN ? 'where' : 'which', [name], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  } catch {
    return [];
  }
}

// 1) 全局命令 cxa / cxstudy
const bins = [...whichCmd('cxa'), ...whichCmd('cxstudy')];
if (bins.length) {
  items.push({
    kind: '全局命令',
    detail: bins.join('; '),
    remove: () => {
      const npmCli = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
      const base = fs.existsSync(npmCli) ? [process.execPath, [npmCli]] : [IS_WIN ? 'npm.cmd' : 'npm', []];
      execFileSync(base[0], [...base[1], 'unlink', '-g', 'cxstudy-toolkit'], {
        cwd: ROOT,
        stdio: 'inherit',
        shell: !fs.existsSync(npmCli) && IS_WIN,
      });
    },
    manual: 'npm unlink -g cxstudy-toolkit',
  });
}

// 2) bin shim（install.ps1 在 npm link 失败时生成）
const shim = path.join(ROOT, 'bin', 'cxa.cmd');
if (fs.existsSync(shim)) {
  items.push({
    kind: 'shim',
    detail: shim,
    remove: () => fs.rmSync(path.join(ROOT, 'bin'), { recursive: true, force: true }),
    manual: `rm -rf "${path.join(ROOT, 'bin')}"`,
  });
}

// 3) 计划任务 cxa-remind（只在 Windows）
if (IS_WIN) {
  let exists = false;
  try {
    execFileSync('schtasks', ['/Query', '/TN', 'cxa-remind'], { stdio: 'ignore' });
    exists = true;
  } catch {
    exists = false;
  }
  if (exists) {
    items.push({
      kind: '计划任务',
      detail: 'cxa-remind（每工作日 07:00–19:30 每 30 分钟检查课表并提醒）',
      remove: () => execFileSync('schtasks', ['/Delete', '/TN', 'cxa-remind', '/F'], { stdio: 'inherit' }),
      manual: 'schtasks /Delete /TN cxa-remind /F',
    });
  }
}

// 4) 配置目录
const dir = homeDir();
if (fs.existsSync(dir)) {
  const all = fs.readdirSync(dir, { withFileTypes: true });
  const keep = KEEP_CREDS ? new Set(CREDS) : new Set();
  const removable = all.filter((e) => !keep.has(e.name));
  items.push({
    kind: '配置目录',
    detail: `${dir}（${all.length} 项${keep.size ? `，保留 ${[...keep].join(' + ')}` : ''}）`,
    remove: () => {
      for (const e of removable) {
        fs.rmSync(path.join(dir, e.name), { recursive: true, force: true });
      }
      if (fs.readdirSync(dir).length === 0) fs.rmdirSync(dir);
    },
    manual: KEEP_CREDS
      ? `在 ${dir} 里删掉除 ${CREDS.join(' / ')} 以外的所有东西`
      : `rm -rf "${dir}"`,
  });
}

// 5) 代码目录（只提示，不删）
items.push({
  kind: '代码目录',
  detail: `${ROOT}（**不自动删**，请你自己确认后删）`,
  remove: null,
});

console.log(`\n${YES ? '卸载' : '卸载预演（加 --yes 才真删）'}：\n`);
let n = 0;
for (const it of items) {
  n += 1;
  const mark = it.remove ? (YES ? '  [删]' : '  [将删]') : '  [保留]';
  console.log(`${n}. ${mark} ${it.kind}`);
  console.log(`       ${it.detail}`);
  if (!it.remove && it.kind !== '代码目录') console.log(`       手动：${it.manual}`);
}

if (!YES) {
  console.log('\n以上只是预演。确认无误后：node scripts/uninstall.mjs --yes');
  console.log('想保留登录态与推送配置：加 --keep-creds\n');
  process.exit(0);
}

console.log('');
let failed = 0;
for (const it of items) {
  if (!it.remove) continue;
  try {
    it.remove();
    console.log(`✓ ${it.kind} 已处理`);
  } catch (e) {
    failed += 1;
    console.log(`✗ ${it.kind} 失败：${String(e.message || e).slice(0, 160)}`);
    console.log(`   可以手动：${it.manual}`);
  }
}
console.log(failed ? `\n${failed} 项没成，按上面的手动命令补一次。` : '\n✓ 卸载完成。代码目录没动。');
process.exit(failed ? 1 : 0);
