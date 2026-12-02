import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI = path.join(ROOT, 'src', 'cli.mjs');

/** 从派发器取命令清单（真相源：`case 'x':`）。 */
export function commandsFromSource(src) {
  return [...new Set([...src.matchAll(/case\s+'([a-z][a-z0-9-]*)':/g)].map((m) => m[1]))];
}

/**
 * 命令是否被**当成条目列出**（行首是 `cxa <cmd>`）。
 *
 * 第一版写成「help 里出现过这个词」，负控证明它是弱门：
 * 把 `cxa watch start` 整行删掉，因为别处还提到 watch，测试照样绿。
 * 所以必须要求「出现在行首的用法行」，而不是任意提及。
 */
export function listedAsCommand(help, cmd) {
  const re = new RegExp(`^\\s*cxa\\s+${cmd}(?:\\s|\\[|$)`, 'm');
  return re.test(help);
}

test('正控：每个 `case` 命令都作为条目出现在 `cxa help` 里', () => {
  const cmds = commandsFromSource(fs.readFileSync(CLI, 'utf8'));
  assert.ok(cmds.length >= 40, `命令数应 ≥40，实际 ${cmds.length}`);

  const r = spawnSync(process.execPath, [CLI, 'help'], { encoding: 'utf8', cwd: ROOT });
  const help = `${r.stdout || ''}${r.stderr || ''}`;
  assert.ok(help.length > 500, 'help 输出太短，可能命令坏了');
  assert.equal(r.status, 0, `cxa help 应 exit 0，实际 ${r.status}`);

  const missing = cmds.filter((c) => !listedAsCommand(help, c));
  assert.deepEqual(missing, [], `这些命令在 help 里没有条目：${missing.join(', ')}`);
});

test('负控：删掉某个命令的条目行，必须被判出来', () => {
  const help = 'cxa dash [...]\ncxa handout [...]\n';
  assert.equal(listedAsCommand(help, 'watch'), false, '没有 watch 条目就该判红');
  assert.equal(listedAsCommand(help, 'dash'), true);
});

test('负控：只在描述里提到不算条目（首版弱门就是这么漏的）', () => {
  const help = 'cxa play [...]   与 cxa watch start 分工不同\n';
  assert.equal(listedAsCommand(help, 'watch'), false, '描述里提到 ≠ 有条目');
});

test('负控：名字是别的词的子串时不算命中', () => {
  const help = 'cxa dashboard [...]\n';
  assert.equal(listedAsCommand(help, 'dash'), false, 'dashboard 不应让 dash 判为已列出');
});
