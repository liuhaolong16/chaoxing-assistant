import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SERVER = path.join(ROOT, 'mcp', 'server.mjs');

/**
 * 「run() 读的参数」必须出现在同一工具的 inputSchema.properties 里。
 *
 * 为什么需要这条：cx_quiz 曾在 run() 里要求 `args.confirmSubmit`，
 * 而 schema 没声明它 —— 按 schema 填参数的调用方**永远过不去**，
 * 且没有任何测试覆盖（第十一位评审实测发现）。
 * 这类「契约与实现不一致」靠读代码发现不了，只能扫地。
 */
function scanUndeclared(src) {
  const starts = [...src.matchAll(/^\s{2,4}(cx_[a-z_]+):\s*\{/gm)].map((m) => ({
    name: m[1],
    at: m.index,
  }));
  const bad = [];
  for (let i = 0; i < starts.length; i += 1) {
    const end = i + 1 < starts.length ? starts[i + 1].at : src.length;
    const block = src.slice(starts[i].at, end);

    const propsStart = block.indexOf('properties:');
    if (propsStart < 0) continue;
    const propsEnd = block.indexOf('required:', propsStart);
    const propsText = block.slice(propsStart, propsEnd > 0 ? propsEnd : propsStart + 3000);
    const declared = new Set(
      [...propsText.matchAll(/^\s{6,10}([a-zA-Z_][a-zA-Z0-9_]*):\s*\{/gm)].map((m) => m[1]),
    );

    const runAt = block.indexOf('async run(args)');
    if (runAt < 0) continue;
    const used = new Set(
      [...block.slice(runAt).matchAll(/\bargs\.([a-zA-Z_][a-zA-Z0-9_]*)/g)].map((m) => m[1]),
    );

    const missing = [...used].filter((u) => !declared.has(u));
    if (missing.length) bad.push({ tool: starts[i].name, missing });
  }
  return { count: starts.length, bad };
}

test('正控：真实 server.mjs 里每个 args.X 都已声明', () => {
  const { count, bad } = scanUndeclared(fs.readFileSync(SERVER, 'utf8'));
  assert.ok(count >= 25, `应当扫到 25+ 个工具，实际 ${count}`);
  assert.deepEqual(
    bad,
    [],
    `有工具读了未声明的参数：\n${bad.map((b) => `  ${b.tool}: ${b.missing.join(', ')}`).join('\n')}`,
  );
});

test('负控：造一个「run 读了但 schema 没声明」的工具，扫描必须点出来', () => {
  const fixture = `
const tools = {
  cx_probe: {
    description: 'probe',
    inputSchema: {
      type: 'object',
      properties: {
        knownArg: { type: 'string' },
      },
      required: [],
    },
    async run(args) {
      return args.knownArg + String(args.secretUndeclared);
    },
  },
};
`;
  const { bad } = scanUndeclared(fixture);
  assert.equal(bad.length, 1, '必须点出 1 处');
  assert.equal(bad[0].tool, 'cx_probe');
  assert.deepEqual(bad[0].missing, ['secretUndeclared']);
});
