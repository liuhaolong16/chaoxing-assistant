#!/usr/bin/env node
/**
 * 一条命令跑完「发布前必须全绿」的全部判据。
 *
 * 为什么需要它：CI 曾经在**本地全绿**的情况下连续红了四次 —— 因为 `pack-check` 只写在
 * `.github/workflows/ci.yml` 里，不在 `selftest` 里。本地跑 28 项全绿、CI 却红，谁都发现不了。
 *
 * 所以现在：**门只写一份**（这个文件），CI 直接调 `npm run verify:all`。
 * 想在 CI 加门 → 加到这里；想只跑一部分 → `--list` 看步骤名再 `--only <名>`。
 *
 * 纪律：任一步非 0 立即停；**空输出算失败**（不能"没报错就算过"）。
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();

/**
 * 步骤表。加门只改这里。
 * `input` 用来把一段脚本喂给 node 的 stdin（走 spawnSync 而不是 shell，避免 Windows 引号问题）。
 */
// 内容类判据必须打印 `GATE <name> PASS|FAIL`（scripts/lib/gate-verdict.mjs）。
// 理由：只验「退出码 0 + 有输出」的话，一段「打印假绿、什么都不查」的脚本也能过（已实测）。
const REQUIRED_VERDICT = new Set([
  'links',
  'doc-flags',
  'mcp-boundary',
  'url-pathname',
  'doc-pins',
  'defaults',
  'remind-defaults',
  'local-paths',
  'layering',
]);

const STEPS = [
  // 内含：228 个文件语法 / 807 单测 / 密钥扫描 / USAGE 路由 / MCP 工具数 / 文档齐备 / 交付层一致性
  { name: 'selftest', title: '全量自检（含单测与交付层一致性）', args: ['scripts/selftest.mjs'] },
  { name: 'links', title: '文档断链', args: ['scripts/check-links.mjs'] },
  { name: 'secrets', title: '凭据与个人信息扫描', args: ['scripts/scan-secrets.mjs'] },
  { name: 'repo-url', title: '仓库地址一致', args: ['scripts/check-repo-url.mjs'] },
  { name: 'pack', title: 'npm 打包预检（体积/白名单/必需文件）', args: ['scripts/pack-check.mjs'] },
  // 真当一次陌生人：npm pack → npm i -g --prefix → 跑装好的 CLI；离线包解压 → 跑。
  // 这条是「拿到就能用」唯一的机器证明（本机永远不会暴露 npm 停旧版这类问题）。
  { name: 'fresh-install', title: '陌生人安装：npm 与离线包两条路各跑一次', args: ['scripts/fresh-install-test.mjs'] },
  { name: 'offline-zip', title: '离线包构建并复验（分隔符/敏感文件/必需条目）', args: ['scripts/make-offline-zip.mjs', '--check'] },
  // 架构：HTTP 层不许依赖 CDP、引擎不许依赖脚本、MCP 不许套 CLI
  { name: 'layering', title: '分层门（4 条依赖规则，0 违例）', args: ['scripts/layering-check.mjs'] },
  // 客户端接入文档必须是**代码生成的**：手写会漂，漂了用户照着贴就不生效
  { name: 'client-docs', title: 'AI 客户端文档与 mcp-config 一致（无本机路径）', args: ['scripts/gen-client-docs.mjs', '--check'] },
  // llms.txt 是 AI 的索引页：它指的文件必须存在，「包内」的说法必须与 ship-docs 一致。
  // 这四份死链（docs/功能清单.md 等）存在了很久没被发现，因为反引号里的路径不受断链门管。
  { name: 'llms-refs', title: 'llms.txt 指向的路径都存在，且「包内」说法与发货白名单一致', args: ['scripts/check-llms-refs.mjs'] },
  // 「别人拿到就能用」的前提：代码里没有写死维护者的机器路径
  { name: 'local-paths', title: '代码里没有写死本机路径（注释不算）', args: ['scripts/scan-local-paths.mjs'] },
  // 默认值一致性（2026-12-02 第九位评审点名的「假门」：manifest 写 2x、代码是 1x，门却全绿）
  // 文档里钉死的版本 == package.json（用户照抄的第一条命令，装错版本=装错产品）
  // 把 URL.pathname 当本地路径 → 路径含空格/中文时 ENOENT（2026-12-02 实测过一次）
  { name: 'url-pathname', title: '没有把 URL.pathname 当本地路径', args: ['scripts/check-url-pathname.mjs'] },
  { name: 'doc-pins', title: '文档里的版本 pin 与 package.json 一致', args: ['scripts/check-doc-pins.mjs'] },
  { name: 'defaults', title: '代码默认值 = manifest/help 的断言（改一个数字就会红）', args: ['scripts/check-defaults.mjs'] },
  // 提醒默认值（0.23.6 的 07:30/每小时/窗口30 让 14:00 的课 13:30 才推）：
  // 从三处代码取值，反查 15 份用户可见文档与 --schedule 配方，带负控单测
  { name: 'remind-defaults', title: '提醒默认值 07:00/30/70 在代码与文档间一致', args: ['scripts/check-remind-defaults.mjs'] },
  // 文档里的参数必须真存在：`live-matrix` 只管子命令，不管 --flag
  { name: 'doc-flags', title: '文档里的命令行参数都真实存在', args: ['scripts/verify-doc-flags.mjs'] },
  // A 档宿主只读 tools/list：每个 MCP 工具的描述都得写清「什么时候别用」
  { name: 'mcp-boundary', title: '每个 MCP 工具都写了「什么时候别用」', args: ['scripts/check-mcp-boundary.mjs'] },
  // 同一件事两个入口（CLI / MCP）各写一份行清单，已经漏过两次 → 让机器比
  { name: 'doctor-parity', title: 'CLI 与 MCP 的能力自检行一致', args: ['scripts/check-doctor-parity.mjs'] },
  // 桌面客户端自己拼了一份 MCP JSON（第二份实现）→ 与 CLI 生成的比名字/路径
  { name: 'launcher-mcp', title: '启动器复制的 MCP 配置与 cxa mcp-config 一致', args: ['scripts/check-launcher-mcp-config.mjs'] },
  // 失败要按协议显形：MCP 客户端读 isError，不读正文里的 JSON。
  // 2026-12-02 第二次外部评审实测：缺参时错误藏在 content 里、isError 缺失 → 客户端判成功。
  { name: 'mcp-errors', title: 'MCP 工具失败时回 isError（不是把错误藏在正文里）', args: ['scripts/probe-mcp-errors.mjs'] },
  // 「这条命令怎么用」是用户最常见的求助动作，它不该触发真实副作用。
  { name: 'help', title: 'cxa <cmd> --help 只打用法、不执行动作', args: ['scripts/probe-help.mjs'] },
  // 同一能力两个入口必须给同一个答案（第三次评审实测 exams 两入口相反）。
  // 2026-12-02 修了探针自身两处假红：initialize 回执被计数、以及拿条数比「文档写明的子集」。
  { name: 'parity', title: 'CLI 与 MCP 对同一能力给出同一答案', args: ['scripts/probe-parity.mjs'] },
];

const argv = process.argv.slice(2);
if (argv.includes('--list')) {
  for (const s of STEPS) console.log(`${s.name.padEnd(12)} ${s.title}`);
  process.exit(0);
}

const onlyIdx = argv.indexOf('--only');
const only = onlyIdx >= 0 ? argv[onlyIdx + 1] : null;
const steps = only ? STEPS.filter((s) => s.name === only) : STEPS;

if (only && steps.length === 0) {
  console.error(`✗ 没有名为 "${only}" 的步骤。可用：${STEPS.map((s) => s.name).join(', ')}`);
  process.exit(2);
}

// 前置：所有步骤脚本必须存在。缺脚本 = 红（不是 skip）——
// 「文件不在所以跳过了」正是把 CI 弄绿过的那种假绿。
const missing = steps
  .map((s) => s.args[0])
  .filter((rel) => !fs.existsSync(path.join(ROOT, rel)));
if (missing.length) {
  console.error(`✗ 步骤脚本不存在：${missing.join(', ')}`);
  process.exit(2);
}

console.log(`verify:all · ${steps.length} 步 · ${new Date().toISOString()}\n`);

const results = [];
const t0 = Date.now();

for (const step of steps) {
  const started = Date.now();
  process.stdout.write(`\n===== [${step.name}] ${step.title} =====\n`);
  const r = spawnSync(process.execPath, step.args, {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 15 * 60 * 1000,
    env: process.env,
  });
  const out = `${r.stdout || ''}${r.stderr || ''}`;
  const secs = ((Date.now() - started) / 1000).toFixed(1);

  // 判据：退出码 0 且**有输出**。空输出算失败（脚本崩了也可能出现空 stdout + 0）。
  let ok = r.status === 0 && out.trim().length > 0;
// 内容类判据还要「有结论」：缺 `GATE <name> PASS` 视为没给结论 → 失败（不是「有输出就算过」）
if (ok && REQUIRED_VERDICT.has(step.name)) {
  const hasVerdict = out.includes(`GATE ${step.name} PASS`);
  if (!hasVerdict) ok = false;
}
  if (out.trim()) process.stdout.write(out.endsWith('\n') ? out : out + '\n');
if (r.status === 0 && REQUIRED_VERDICT.has(step.name) && !out.includes(`GATE ${step.name} PASS`)) {
  console.log(`✗ [${step.name}] 没有给结论行（GATE ${step.name} PASS|FAIL）—— 按失败算，别把「有输出」当「有结论」`);
}

  results.push({ name: step.name, ok, secs, code: r.status });
  if (!ok) {
    const why = r.error ? String(r.error.message) : r.status === 0 ? '输出为空（按失败算）' : `退出码 ${r.status}`;
    console.error(`\n✗ [${step.name}] ${why} —— 后续步骤不再执行`);
    break;
  }
}

const failed = results.filter((r) => !r.ok);
const total = ((Date.now() - t0) / 1000).toFixed(1);

console.log('\n================ 汇总 ================');
for (const r of results) console.log(`${r.ok ? '✓' : '✗'} ${r.name.padEnd(12)} ${r.secs}s`);
console.log(
  `\n${failed.length ? '✗ 有红项' : '✓ 全绿'}：${results.length - failed.length}/${results.length} 步，${total}s`,
);

process.exit(failed.length ? 1 : 0);
