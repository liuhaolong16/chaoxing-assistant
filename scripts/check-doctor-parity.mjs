#!/usr/bin/env node
/**
 * CLI 与 MCP 的「能力自检」行必须对齐。
 *
 * 为什么：同一件事（`cxa doctor` / `cx_doctor`）在两个入口各写一份行清单，**已经漏过两次**：
 *   - 版本对齐先做进 CLI，MCP 那边没有 → AI 看不到「你说有这功能我这没有」的解释
 *   - host / extension 同理
 * 人不会每次都想起「还有另一个入口」，所以让机器比。
 *
 * **两种模式，证据等级不同（汇报里会写明用的是哪种）**：
 *   live（默认）—— 两边都**真跑一次**，从输出里取行 id。这是跨边界事实：
 *     「行写进代码里」和「行真的会出现在输出里」是两件事（分支写错、异常早退都会让后者为假）。
 *     离线可跑：没登录/cookie 过期时两边都会是 skip 行，**id 集合不变**。
 *   static（`--static` 或 live 失败时降级）—— 只比对源码里 `add('<id>'` 的字面量。
 *     这是源码自证，只能拦「少写一行」，拦不住「写了但走不到」。
 *     降级会显形打印，不静默当成通过。
 *
 * CLI 独有项必须进白名单并写理由，而且要在 MCP 的 description 里写明差别 ——
 * 否则 AI 会把「没这一行」读成「这一项没问题」。
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const AS_JSON = process.argv.includes('--json');
const FORCE_STATIC = process.argv.includes('--static');

/**
 * CLI 独有、且**有正当理由**的行。
 * 注意：`auth` 是通过 `add(g.id, …)` 动态加的（跑 gates 拿回来），源码扫不到——这是预期，
 * 但 live 模式能扫到（它真的出现在输出里）。
 */
const CLI_ONLY = [
  { id: 'extalive', why: '扩展心跳要读本机证据文件；MCP 侧不报，已在 cx_doctor 的 description 写明' },
  { id: 'today', why: '今日聚合要开浏览器；MCP 侧有独立工具 cx_today，doctor 不重复探' },
  { id: 'pbl', why: '分组任务要开浏览器；MCP 侧有独立工具 cx_pbl' },
  { id: 'inbox', why: '站内信要开浏览器；MCP 侧有独立工具 cx_inbox' },
];
const allow = new Set(CLI_ONLY.map((x) => x.id));

const idsFromText = (text) => new Set([...text.matchAll(/add\(\s*'([a-z_]+)'/g)].map((m) => m[1]));

function sliceOf(text, startMarker, endMarkers) {
  const at = text.indexOf(startMarker);
  if (at < 0) return '';
  let end = text.length;
  for (const m of endMarkers) {
    const i = text.indexOf(m, at + startMarker.length);
    if (i >= 0 && i < end) end = i;
  }
  return text.slice(at, end);
}

/** 静态：扫两处源码的 add('<id>' 字面量。 */
function staticMode() {
  const cli = fs.readFileSync(path.join(ROOT, 'src', 'cli.mjs'), 'utf8');
  const mcp = fs.readFileSync(path.join(ROOT, 'mcp', 'server.mjs'), 'utf8');
  for (const file of ['src/cli.mjs', 'mcp/server.mjs']) {
    const r = spawnSync(process.execPath, ['--check', path.join(ROOT, file)], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`${file} 语法错误，无法比对：${(r.stderr || '').split('\n')[0]}`);
  }
  return {
    mode: 'static',
    cli: idsFromText(sliceOf(cli, 'async function cmdDoctor', ['\nasync function '])),
    mcp: idsFromText(sliceOf(mcp, '  cx_doctor: {', ['\n  cx_'])),
  };
}

/** live：真跑 `cxa doctor --json`，取 rows[].id。 */
function liveCliIds() {
  const r = spawnSync(process.execPath, ['src/cli.mjs', 'doctor', '--json'], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 120000,
  });
  const out = `${r.stdout || ''}`.trim();
  const line = out.split('\n').reverse().find((l) => l.trim().startsWith('{'));
  if (!line) throw new Error(`cxa doctor --json 没有输出 JSON（exit ${r.status}）`);
  const j = JSON.parse(line);
  if (!Array.isArray(j.rows) || !j.rows.length) throw new Error('cxa doctor --json 的 rows 为空');
  return new Set(j.rows.map((x) => x.id));
}

/** live：走 MCP stdio 真调一次 cx_doctor。 */
function liveMcpIds() {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, ['mcp/server.mjs'], { cwd: ROOT, stdio: ['pipe', 'pipe', 'pipe'] });
    let buf = '';
    const timer = setTimeout(() => {
      p.kill();
      reject(new Error('MCP 调用超时（60s）'));
    }, 60000);
    const send = (o) => p.stdin.write(`${JSON.stringify(o)}\n`);
    p.stdout.on('data', (d) => {
      buf += d.toString();
      for (const line of buf.split('\n')) {
        if (!line.trim().startsWith('{')) continue;
        let j;
        try {
          j = JSON.parse(line);
        } catch {
          continue;
        }
        if (j.id !== 2) continue;
        clearTimeout(timer);
        p.kill();
        try {
          const payload = JSON.parse(j.result.content[0].text);
          if (!Array.isArray(payload.rows) || !payload.rows.length) throw new Error('cx_doctor 的 rows 为空');
          resolve(new Set(payload.rows.map((x) => x.id)));
        } catch (e) {
          reject(new Error(`cx_doctor 返回不可解析：${e.message}`));
        }
      }
    });
    p.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'parity', version: '1' } } });
    setTimeout(() => send({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'cx_doctor', arguments: {} } }), 300);
  });
}

let result;
if (FORCE_STATIC) {
  result = staticMode();
} else {
  try {
    const [cli, mcp] = await Promise.all([liveCliIds(), liveMcpIds()]);
    result = { mode: 'live', cli, mcp };
  } catch (e) {
    result = { ...staticMode(), mode: 'static', degradedFrom: e.message };
  }
}

const { cli, mcp } = result;
const onlyCli = [...cli].filter((id) => !mcp.has(id) && !allow.has(id));
const onlyMcp = [...mcp].filter((id) => !cli.has(id));
const ok = onlyCli.length === 0 && onlyMcp.length === 0;

if (AS_JSON) {
  console.log(
    JSON.stringify(
      { ok, mode: result.mode, degradedFrom: result.degradedFrom || null, cli: [...cli].sort(), mcp: [...mcp].sort(), onlyCli, onlyMcp, cliOnlyAllowed: [...allow] },
      null,
      2,
    ),
  );
} else {
  const modeLabel = result.mode === 'live' ? 'live：两边各真跑一次' : `static：只比源码字面量${result.degradedFrom ? `（live 降级：${result.degradedFrom}）` : '（--static 指定）'}`;
  console.log(`[${modeLabel}]`);
  console.log(`CLI doctor ${cli.size} 行 / MCP cx_doctor ${mcp.size} 行（允许 CLI 独有 ${allow.size} 行）`);
  if (onlyCli.length) {
    console.log(`\n✗ 这些行只有 CLI 有，AI 走 MCP 看不到：${onlyCli.join('、')}`);
    console.log('  要么补进 cx_doctor，要么加进本脚本的 CLI_ONLY 并在 description 里写明差别。');
  }
  if (onlyMcp.length) console.log(`\n✗ 这些行只有 MCP 有（CLI 侧没同款）：${onlyMcp.join('、')}`);
  if (ok) console.log('✓ 两个入口的能力自检行一致（CLI 独有项都有说明）');
}

process.exit(ok ? 0 : 1);
