import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GATE = path.join(ROOT, 'scripts', 'check-remind-defaults.mjs');
// --root 让门读一份镜像，负控不碰真实文件。镜像放在**发布树之外**（同在 D 盘）：
// 放仓库内会被 git status / 文件扫描看见，测试中断还会留下脏目录。
const TMP_ROOT = path.resolve(ROOT, '..', '_tmp-cxstudy-tests');
const MIRROR = ['scripts', 'src', 'docs', 'QUICKSTART.md'];

/**
 * 逐文件递归复制。
 *
 * 为什么不用 `fs.cpSync`：在 Windows 上镜像整棵 `scripts/` 时，cpSync 曾把进程直接打死
 * （exit 0xC0000005 = -1073741819，**零输出**，连 catch 都进不去），换目录/换树都复现不稳定；
 * 同一批文件用 copyFileSync 逐个复制、或用 robocopy，均正常。
 * 这不是产品缺陷（测试基建），但会让 `npm test` 整个红，所以这里绕开它。
 */
function copyTree(src, dst) {
  const st = fs.statSync(src);
  if (st.isDirectory()) {
    fs.mkdirSync(dst, { recursive: true });
    for (const e of fs.readdirSync(src)) copyTree(path.join(src, e), path.join(dst, e));
  } else {
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
  }
}

function withMirror(fn) {
  fs.mkdirSync(TMP_ROOT, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(TMP_ROOT, 'remind-gate-'));
  try {
    for (const rel of MIRROR) {
      const src = path.join(ROOT, rel);
      if (fs.existsSync(src)) copyTree(src, path.join(tmp, rel));
    }
    return fn(tmp);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

function runGate(root) {
  return spawnSync(process.execPath, [GATE, '--root', root], { encoding: 'utf8' });
}

function patch(tmp, rel, from, to) {
  const p = path.join(tmp, rel);
  const original = fs.readFileSync(p, 'utf8');
  assert.ok(original.includes(from), `夹具里应有 ${from}`);
  fs.writeFileSync(p, original.replace(from, to), 'utf8');
  return () => fs.writeFileSync(p, original, 'utf8');
}

test('提醒默认值门：当前仓库应全绿且给出结论行', () => {
  const r = runGate(ROOT);
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  assert.match(r.stderr, /GATE remind-defaults PASS/);
  assert.match(r.stdout, /07:00 起 \/ 每 30 分钟 \/ 到 19:30 \/ 窗口 70 分钟/);
});

test('提醒默认值门：三种漂移都会红并点名', () => {
  withMirror((tmp) => {
    // a) 用户可见文档把窗口写回旧值 30
    let restore = patch(tmp, 'docs/REMIND-SCHEDULE.md', '--window 70', '--window 30');
    let r = runGate(tmp);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /GATE remind-defaults FAIL/);
    assert.match(r.stdout, /代码默认 70/);
    assert.match(r.stdout, /docs\/REMIND-SCHEDULE\.md/);
    restore();

    // b) 安装脚本起点回退到 07:30 —— 与 --schedule 配方不一致，文档也会跟着报
    restore = patch(tmp, 'scripts/install-remind.mjs', "arg('from', '07:00')", "arg('from', '07:30')");
    r = runGate(tmp);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /起点：安装脚本 = --schedule 配方/);
    restore();

    // c) 正则抓不到代码里的默认值 —— 判不了必须算 FAIL，不能静默跳过
    restore = patch(tmp, 'scripts/install-remind.mjs', "from: arg('from', '07:00')", 'from: resolveStart()');
    r = runGate(tmp);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /install\.from/);
    assert.match(r.stdout, /正则没匹配到/);
    restore();
  });
});
