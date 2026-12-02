import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultRoots, scanExtensionStatus, formatStatus } from '../src/browser/extstatus.mjs';

/**
 * 「判不了」不能显示成「没装」。
 *
 * 2026-12-02 第二次外部评审实测：`defaultRoots()` 在非 Windows 上直接返回 `[]`，
 * 于是 `found=[]` → `verdict='absent'` → 打印「✗ 没装」并 exit 1。
 * 已装的用户会被告知「没装」，还拿到错误的修法（去重装）。
 *
 * 注意两点（这轮我自己踩了）：
 *  - scanExtensionStatus 是**同步**函数，不要 await
 *  - verdict 在 `result.summary.verdict` 上，不是顶层
 */

test('没有任何可扫目录时，verdict 必须是 unsupported（不是 absent）', () => {
  const s = scanExtensionStatus({ roots: [], extName: '超星自动连播' });
  assert.equal(s.summary.verdict, 'unsupported', '没有可扫目录 = 判不了，不能判成「没装」');
  const text = formatStatus(s);
  assert.match(text, /暂不支持自动检测/);
  assert.doesNotMatch(text, /✗ 没装/, 'unsupported 时不许打「没装」');
});

test('扫了但没有 → 仍然是 absent（这个才是真的没装）', () => {
  const s = scanExtensionStatus({
    roots: [{ browser: 'Chrome', dir: 'D:\\definitely-not-exists\\User Data' }],
    extName: '超星自动连播',
  });
  assert.equal(s.summary.verdict, 'absent');
  assert.match(formatStatus(s), /没装/);
});

test('本平台至少给出一个候选目录（不再只有 Windows）', () => {
  const roots = defaultRoots({ LOCALAPPDATA: 'C:\\Users\\x\\AppData\\Local', HOME: '/home/x' });
  assert.ok(Array.isArray(roots));
  assert.ok(roots.length > 0, `本平台 ${process.platform} 应至少有一个候选目录`);
  for (const r of roots) {
    assert.equal(typeof r.browser, 'string');
    assert.equal(typeof r.dir, 'string');
  }
});

test('非 Windows 的候选目录走 ~/.config 或 ~/Library，不是 AppData', () => {
  const roots = defaultRoots({ HOME: '/home/x' });
  const joined = roots.map((r) => r.dir).join(' | ');
  if (process.platform === 'linux') {
    assert.ok(roots.length > 0);
    assert.match(joined, /\.config/);
  }
  if (process.platform === 'darwin') {
    assert.ok(roots.length > 0);
    assert.match(joined, /Library\/Application Support/);
  }
  if (process.platform === 'win32') {
    // Windows 上没给 LOCALAPPDATA → 没有可扫目录 → 上层会判 unsupported（而不是瞎猜路径）
    assert.deepEqual(roots, []);
  }
});
