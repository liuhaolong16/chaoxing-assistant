/** 签名流水线的静态判据：防「CI 写了签名但没 verify」「没证书也算通过」。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// `.github/` 是点目录，`make-offline-zip` 一律不收点目录（那是防本地状态 `.vscode` / `.cxstudy-*` 的规则）。
// 离线包里因此没有 CI 文件 —— 而本文件在**模块层**就读它，于是「包内自检」直接 ENOENT 崩掉，
// 表现为「包的 29 项自检不是绿的」（2026-12-03 实测）。正确做法是：文件不在就 **skip**（判不了），
// 而不是崩、也不是假装通过。完整检出里它照常真跑，负控仍在。
const hasCi = fs.existsSync(path.join(ROOT, '.github', 'workflows', 'windows-launcher.yml'));
const build = fs.readFileSync(path.join(ROOT, 'scripts', 'build-launcher.mjs'), 'utf8');
const sign = fs.readFileSync(path.join(ROOT, 'scripts', 'sign-windows.ps1'), 'utf8');
const wf = hasCi ? fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'windows-launcher.yml'), 'utf8') : '';
const SKIP_CI = { skip: '不在完整检出里（离线包不收 .github/），CI 那几条判不了' };

function assertSigningPipeline(b, s, w) {
  assert.match(b, /sign-windows\.ps1/, '构建脚本必须调用签名脚本');
  assert.match(b, /CXSTUDY_SIGN_PFX/, '必须从环境变量读证书路径，不能写死');
  assert.match(b, /未签名/, '没证书时必须明确输出「未签名」，不能静默通过');
  assert.match(b, /SHA256SUMS\.txt/, '签名后要重算哈希清单');
  assert.match(s, /signtool/, '签名脚本必须用 signtool');
  assert.match(s, /verify\s+\/pa/, '签名后必须 verify /pa');
  assert.match(w, /windows-latest/, '必须有 Windows 构建 runner');
  assert.match(w, /CXSTUDY_SIGN_PFX_BASE64/, 'CI 必须从 Secret 注入 PFX');
  assert.match(w, /upload-artifact/, '构建产物必须上传为 artifact');
}

test('签名流程：构建调用、verify、CI Windows job 与 artifact 都在', SKIP_CI, () => {
  assertSigningPipeline(build, sign, wf);
});

test('负控：没有 verify 的签名脚本必须被同一断言拒绝', () => {
  assert.throws(() => assertSigningPipeline(build, 'signtool sign', wf), /verify/);
});

test('负控：没有 certificate Secret 的 workflow 必须被同一断言拒绝', () => {
  assert.throws(() => assertSigningPipeline(build, sign, 'runs-on: windows-latest'), /PFX/);
});
