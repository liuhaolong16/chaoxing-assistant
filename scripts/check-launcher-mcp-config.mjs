#!/usr/bin/env node
/**
 * 启动器「复制 MCP 注册 JSON」与 `cxa mcp-config` 必须是同一份内容。
 *
 * 为什么：桌面客户端的 `McpConfigJson()` 用 C# **自己拼了一份 JSON**，而 CLI 用
 * `src/mcp-config.mjs` 生成。这是同一件事的两份实现 —— 一旦 CLI 改了
 * （比如服务名从 `cxstudy` 改成别的、或参数从 `server.mjs` 换成入口脚本），
 * 用户在客户端里复制的就是**过时/不生效**的配置，而且失败时没人会想到去看 C#。
 *
 * 这一版不改 GUI（改 C# 无法在本机可视验证，风险大于收益），改成**让漂移会红**：
 *   - C# 侧：从源码里取出三个字面量 —— 顶层键（mcpServers）、服务名（cxstudy）、
 *     服务脚本相对路径（mcp/server.mjs）
 *   - CLI 侧：真跑 `cxa mcp-config --client claude-desktop --json`，取实际输出的同三项
 *   - 三项必须一致：键名相同、服务名相同、脚本后缀相同（分隔符归一后比较）
 *
 * **分级**：C# 那三项来自源码字面量（源码自证）；CLI 侧是真跑出来的（跨边界事实）。
 * 所以本门只能证明「两边写的是同一套名字/路径」，**不能证明 GUI 里那份 JSON 真能跑通**。
 * 要证明后者得在装好的客户端里真点一次 —— 那需要人在场。
 *
 * 用法：node scripts/check-launcher-mcp-config.mjs [--json]
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const AS_JSON = process.argv.includes('--json');

const norm = (p) => String(p).replace(/\\/g, '/').replace(/\/+$/, '');
/**
 * 只比**最后两段**（`mcp/server.mjs`）。
 * 两边的根目录本来就不同：C# 在安装目录下拼 `toolkit/…`，CLI 在仓库里是 `<仓库名>/…`。
 * 拿三段比会把「同一个文件、不同前缀」判成不一致 —— 第一版就是这么误报的。
 */
const tail2 = (p) => norm(p).split('/').filter(Boolean).slice(-2).join('/');

function fromCSharp() {
  const cs = fs.readFileSync(path.join(ROOT, 'launcher', 'FeatureCenter.cs'), 'utf8');
  // 必须只在 McpConfigJson() 这个方法体里找 —— 同一个文件里还有别的 Path.Combine
  // （比如拼 cli.mjs 去跑命令）。第一版取全文件第一个匹配，直接抓到了 cli.mjs，误报成不一致。
  const at = cs.indexOf('string McpConfigJson()');
  if (at < 0) throw new Error('FeatureCenter.cs 里找不到 McpConfigJson() 方法');
  const body = cs.slice(at, cs.indexOf('JavaScriptSerializer', at));
  const top = body.match(/d\["([A-Za-z]+)"\]\s*=\s*all/);
  const srvKey = body.match(/all\["([a-z_]+)"\]\s*=\s*srv/);
  const script = body.match(/Path\.Combine\(appDir,\s*"([a-z]+)",\s*"([a-z]+)",\s*"([a-z.]+)"\)/);
  if (!top || !srvKey || !script) {
    throw new Error('在 McpConfigJson() 里找不到三个字面量（顶层键 / 服务名 / 脚本路径）——结构变了，请同步更新本脚本');
  }
  return { top: top[1], serverKey: srvKey[1], script: `${script[1]}/${script[2]}/${script[3]}` };
}

function fromCli() {
  const r = spawnSync(process.execPath, ['src/cli.mjs', 'mcp-config', '--client', 'claude-desktop', '--json'], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 60000,
  });
  if (r.status !== 0) throw new Error(`cxa mcp-config 退出码 ${r.status}：${(r.stderr || r.stdout || '').slice(-200)}`);
  const j = JSON.parse(r.stdout);
  const top = Object.keys(j)[0];
  const servers = j[top] || {};
  const serverKey = Object.keys(servers)[0];
  const args = (servers[serverKey] || {}).args || [];
  const script = args.length ? norm(args[args.length - 1]).split('/').slice(-3).join('/') : '';
  return { top, serverKey, script };
}

let cs;
let cli;
try {
  cs = fromCSharp();
  cli = fromCli();
} catch (e) {
  console.log(`✗ 无法比对：${e.message}`);
  process.exit(1);
}

const problems = [];
if (cs.top !== cli.top) problems.push(`顶层键：C# 是 "${cs.top}"，CLI 实际输出 "${cli.top}"`);
if (cs.serverKey !== cli.serverKey) problems.push(`服务名：C# 是 "${cs.serverKey}"，CLI 实际输出 "${cli.serverKey}"`);
if (tail2(cs.script) !== tail2(cli.script)) {
  problems.push(`服务脚本：C# 指向 "${cs.script}"，CLI 指向 "${cli.script}"（最后两段应是同一个文件）`);
}

const ok = problems.length === 0;
if (AS_JSON) {
  console.log(JSON.stringify({ ok, csharp: cs, cli, problems }, null, 2));
} else {
  console.log(`C# 侧：${cs.top}.${cs.serverKey} → ${cs.script}`);
  console.log(`CLI 侧：${cli.top}.${cli.serverKey} → ${cli.script}`);
  if (ok) {
    console.log('✓ 启动器复制的 MCP 配置与 cxa mcp-config 是同一套（键名 / 服务名 / 脚本）');
  } else {
    console.log('\n✗ 两边已经不一致（用户在客户端里复制的会与 CLI 生成的不同）：');
    for (const p of problems) console.log(`  ${p}`);
    console.log('\n  改 C# 的 McpConfigJson() 对齐 CLI，或让 C# 直接调用 `cxa mcp-config`。');
  }
}

process.exit(ok ? 0 : 1);
