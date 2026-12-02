#!/usr/bin/env node
/**
 * CLI 与 MCP 的「能力自检」行必须对齐（漂移检测门）。
 *
 * 为什么：同一件事（`cxa doctor` / `cx_doctor`）在两个入口各写一份行清单，已经漏过两次：
 *   - 版本对齐先做进 CLI，MCP 那边没有 → AI 看不到「你说有这功能我这没有」的解释
 *   - host / extension 同理
 * 人类不会每次都想起「还有另一个入口」，所以让机器比。
 *
 * **分级说清楚**：这是**源码自证**（比对两处 `add('<id>'` 的字面量集合），
 * 只能拦住「少写一行」这类漂移，**不能证明两行的判据一致**（那要靠真跑两边的输出）。
 * 所以它进 verify:all 的定位是「漂移检测」，不是「功能正确性」。
 *
 * 允许 CLI 独有：少数行依赖 CLI 侧的能力（例如读本机心跳证据），
 * 但**必须在 MCP 的工具 description 里写明**，否则 AI 会误以为「没这行 = 没问题」。
 * 这个「写明」由 check-mcp-boundary 的文案审查兜不住，靠人看；门只保证集合关系。
 *
 * 用法：node scripts/check-doctor-parity.mjs [--json]
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const AS_JSON = process.argv.includes('--json');

/**
 * CLI 独有、且**有正当理由**的行。每条都必须写清为什么，并且要在 MCP 的
 * description 里让 AI 知道差别，否则「没这一行」会被读成「这一项没问题」。
 *
 * 注意：`auth` / `env` 这类行是通过 `add(g.id, …)` 动态加的（跑 gates 拿回来），
 * 字面量扫不到，所以不在集合里——这是预期行为，不是漏。
 */
const CLI_ONLY = [
  { id: 'extalive', why: '扩展心跳要读本机证据文件；MCP 侧不报，已在 cx_doctor 的 description 写明' },
  { id: 'today', why: '今日聚合要开浏览器；MCP 侧有独立工具 cx_today，doctor 不重复探' },
  { id: 'pbl', why: '分组任务要开浏览器；MCP 侧有独立工具 cx_pbl' },
  { id: 'inbox', why: '站内信要开浏览器；MCP 侧有独立工具 cx_inbox' },
];

function idsIn(text) {
  return new Set([...text.matchAll(/add\(\s*'([a-z_]+)'/g)].map((m) => m[1]));
}

function slice(text, startMarker, endMarkers) {
  const at = text.indexOf(startMarker);
  if (at < 0) return '';
  let end = text.length;
  for (const m of endMarkers) {
    const i = text.indexOf(m, at + startMarker.length);
    if (i >= 0 && i < end) end = i;
  }
  return text.slice(at, end);
}

const cli = fs.readFileSync(path.join(ROOT, 'src', 'cli.mjs'), 'utf8');
const mcp = fs.readFileSync(path.join(ROOT, 'mcp', 'server.mjs'), 'utf8');

// 先确认两个文件语法没问题 —— 这条是本门实测补的：
// 负控时把 `add('host'` 改坏，文件已经语法错误，但本门只做字面量比对，照样报绿。
// 「被扫的文件本身坏了」必须先红，否则门会在最该说话的时候闭嘴。
for (const [label, file] of [
  ['src/cli.mjs', 'src/cli.mjs'],
  ['mcp/server.mjs', 'mcp/server.mjs'],
]) {
  const r = spawnSync(process.execPath, ['--check', path.join(ROOT, file)], { encoding: 'utf8' });
  if (r.status !== 0) {
    console.log(`✗ ${label} 语法错误，无法做行对齐比对：`);
    console.log(`  ${(r.stderr || '').split('\n').slice(0, 3).join('\n  ')}`);
    process.exit(1);
  }
}

const cliRows = idsIn(slice(cli, 'async function cmdDoctor', ['\nasync function ']));
const mcpRows = idsIn(slice(mcp, '  cx_doctor: {', ['\n  cx_']));
const allow = new Set(CLI_ONLY.map((x) => x.id));

const onlyCli = [...cliRows].filter((id) => !mcpRows.has(id) && !allow.has(id));
const onlyMcp = [...mcpRows].filter((id) => !cliRows.has(id));
const ok = onlyCli.length === 0 && onlyMcp.length === 0;

if (AS_JSON) {
  console.log(
    JSON.stringify(
      { ok, cli: [...cliRows].sort(), mcp: [...mcpRows].sort(), onlyCli, onlyMcp, cliOnlyAllowed: [...allow] },
      null,
      2,
    ),
  );
} else {
  console.log(`CLI doctor ${cliRows.size} 行 / MCP cx_doctor ${mcpRows.size} 行（允许 CLI 独有 ${allow.size} 行）`);
  if (onlyCli.length) {
    console.log(`\n✗ 这些行只有 CLI 有，AI 走 MCP 看不到：${onlyCli.join('、')}`);
    console.log('  要么补进 cx_doctor，要么加进本脚本的 CLI_ONLY 并在 description 里写明差别。');
  }
  if (onlyMcp.length) {
    console.log(`\n✗ 这些行只有 MCP 有（CLI 侧没同款）：${onlyMcp.join('、')}`);
  }
  if (ok) console.log('✓ 两个入口的能力自检行一致（CLI 独有项都有说明）');
}

process.exit(ok ? 0 : 1);
