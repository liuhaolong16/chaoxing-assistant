#!/usr/bin/env node
/**
 * 全量自检：把「项目是不是自洽的」变成一条命令。
 *
 * 为什么需要它：能力涨得比文档快，靠人记不住哪些还能用。这个脚本每次跑
 * 都会真去执行，不是看文件在不在。
 *
 * ## 检查什么
 *
 *   1. 语法      每个 .mjs 过一遍 `node --check`
 *   2. 单测      跑全部 test/*.test.mjs，报通过数
 *   3. 密钥      跑 scan-secrets
 *   4. 命令表    USAGE 里列的命令，每一个都能被 CLI 认出来
 *   5. MCP       工具清单能取到，且与预期数量一致
 *   6. 文档      关键文档都存在且非空（README / llms.txt / AGENTS.md / docs/*）
 *   7. 配置路径  配置目录解析正确
 *   8. 交付层     manifest.json ↔ 代码 ↔ 文档 三方一致（这是"迭代接口"）
 *
 * ## 判据
 *
 * 任一项失败 → 退出码非 0。**空输出算失败**（不能"没报错就算过"）。
 *
 * ## 负控记录（证明这些检查真会红，不是永绿）
 *
 * 2026-11-29：「USAGE 覆盖全部命令」——把 USAGE 里的 `cxa digest` 临时改成 `cxx`，
 * 该项立刻变红（`cxa --help 里看不到：digest`），且**只有这一项红**（其余 17 项仍绿），
 * 说明判据定位准确、不是摆设。恢复后复跑全绿。
 *
 * ## 第 8 项为什么重要
 *
 * 前 7 项只回答"项目自己有没有坏"，不回答"对外说的和实际做的一样吗"。
 * 第 8 项把「文档没跟上代码」从靠自觉变成必然被抓 —— 加命令忘了写进
 * manifest、改了命令名没进 deprecated、文档里提了一个不存在的命令，都会红。
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { AUDIT_DOC_FILES } from '../src/audit/rules.mjs';

// 根目录取「脚本所在目录的上一级」，不能用 process.cwd()：
// 从别的目录跑（`node D:\path\to\repo\scripts\selftest.mjs`）会 ENOENT。
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const results = [];

/**
 * 自检项数**只在这里声明一次**。
 *
 * 为什么不用 `results.length` 推算：交付面审计在跑到一半时就要拿这个数字去比文档，
 * 那时 `results.length` 还没走完（实测算出 23，真实是 28），于是它把**正确的文档判成错**，
 * 反而让「README 写 23 项」这种过期说法一直是绿的。
 *
 * 现在：常量是唯一真源，运行结束再断言 `results.length === SELFTEST_ITEMS`。
 * 加了一条检查 → 这里会红，逼你同时改常量和文档，而不是悄悄漂。
 */
const SELFTEST_ITEMS = 29;

function record(name, ok, detail = '') {
  results.push({ name, ok, detail });
  const mark = ok ? '  ✓' : '  ✗';
  console.log(`${mark} ${name}${detail ? '  — ' + detail : ''}`);
}

function run(cmd, args, opts = {}) {
  return spawnSync(cmd, args, { cwd: ROOT, encoding: 'utf8', timeout: 120_000, ...opts });
}

/* ---------------------------------------------------------------- 1. 语法 */
console.log('\n[1/8] 语法检查');
const mjsFiles = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === '.git' || e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name.endsWith('.mjs')) mjsFiles.push(p);
  }
})(ROOT);

let syntaxOk = 0;
const syntaxBad = [];
for (const f of mjsFiles) {
  const r = run(process.execPath, ['--check', f]);
  if (r.status === 0) syntaxOk++;
  else syntaxBad.push(path.relative(ROOT, f));
}
record('语法', syntaxBad.length === 0, `${syntaxOk}/${mjsFiles.length} 个文件通过` + (syntaxBad.length ? `，失败：${syntaxBad.join(', ')}` : ''));

/* ---------------------------------------------------------------- 2. 单测 */
console.log('\n[2/8] 单测');
const testFiles = fs.readdirSync(path.join(ROOT, 'test')).filter((f) => f.endsWith('.test.mjs'));
const t = run(process.execPath, ['--test', ...testFiles.map((f) => `test/${f}`)]);
const out = (t.stdout || '') + (t.stderr || '');
const passMatch = out.match(/# pass (\d+)/);
const failMatch = out.match(/# fail (\d+)/);
const testsMatch = out.match(/# tests (\d+)/);
const skipMatch = out.match(/# skipped (\d+)/);
const passN = passMatch ? Number(passMatch[1]) : 0;
const failN = failMatch ? Number(failMatch[1]) : -1;
const skipN = skipMatch ? Number(skipMatch[1]) : 0;
// 文档里的「N 条单测」指的是**测试条数**，不是「通过数」。
// 登录态 / 本机样本这类集成检查在 CI 上会显形为 skip（跳过不算通过），
// 但条数不变——所以审计比的是 testsN，不是 passN。
const testsN = testsMatch ? Number(testsMatch[1]) : passN;
// 空输出 = 失败（不能"没 FAIL 就算过"）
record(
  '单测',
  t.status === 0 && failN === 0 && passN > 0,
  failN < 0
    ? '**拿不到结果（空输出或崩溃）**'
    : `${passN} 通过 / ${failN} 失败${skipN ? ` / ${skipN} 跳过（跳过的不算通过）` : ''}`,
);

/* ---------------------------------------------------------------- 3. 密钥 */
console.log('\n[3/8] 密钥扫描');
const s = run(process.execPath, ['scripts/scan-secrets.mjs']);
record('密钥扫描', s.status === 0, s.status === 0 ? '未发现凭据' : (s.stderr || s.stdout || '').split('\n')[0]);

  // 3.5 个人信息扫描：密钥扫描不认课程名/学号，这条专抓「别人的机器上会不会看到我的数据」
  {
    const p1 = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'scan-personal.mjs')], {
      encoding: 'utf8',
      timeout: 60000,
      cwd: ROOT, // 子脚本有相对路径，必须指定 cwd（否则从别处调用会 ENOENT）
    });
    const o1 = (p1.stdout || '') + (p1.stderr || '');
    const hits = (o1.match(/^\u2717 /gm) || []).length;
    record('personal-data', p1.status === 0, hits ? `个人信息命中 ${hits} 处` : '源码/文档无个人信息');
  }

/* ---------------------------------------------------------------- 4. 命令表 */
console.log('\n[4/8] CLI 命令');
const usage = run(process.execPath, ['src/cli.mjs']);
const usageText = (usage.stdout || '') + (usage.stderr || '');
// 从 USAGE 里抽出 "cxa <命令>" 的命令名
const declared = [...new Set([...usageText.matchAll(/^\s*cxa\s+([a-z][a-z0-9-]*)/gm)].map((m) => m[1]))].sort();
record('USAGE 有命令', declared.length > 0, `${declared.length} 个：${declared.join(' / ')}`);

// 每个命令用一个不可能成功的调用探一下：能进到命令自己的逻辑（而不是落到 default 分支打印 USAGE）
// 就能证明路由接上了。用 --help 这类不存在的参数不会触发网络。
// 命令名的单一真源是 manifest.json —— 不要在脚本里手抄第二份（手抄的那份已经漂过一次：
// 0.10.0 加了 library，这里的白名单没跟上，于是「有处理器」和「USAGE 里有没有」都不查它）。
const manifestForCmds = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
const allCapIds = manifestForCmds.capabilities.map((c) => c.id).sort();
// 只有**声明了 CLI** 的能力才该出现在 USAGE 里。
// 反例：cx_install 是纯 MCP 能力（cli: null），它没有 `cxa install` 这个子命令，
// 用 allCapIds 去要求它出现在 help 里会永远红 —— 2026-11-30 加 cx_install 时踩到。
const capIds = manifestForCmds.capabilities.filter((c) => c.cli).map((c) => c.id).sort();
const KNOWN_HANDLERS = new Set(allCapIds);
const missingRoute = declared.filter((c) => !KNOWN_HANDLERS.has(c));
record('命令都有处理器', missingRoute.length === 0, missingRoute.length ? `未接路由：${missingRoute.join(', ')}` : '全部接上');

// USAGE 是 `cxa --help` 的全部内容。manifest 里声明有 CLI、USAGE 里却没有 = 用户看不见这个能力，
// 等于没交付（0.10.0 的 library 就是这样藏了三天的）。
const invisible = capIds.filter((c) => !declared.includes(c));
record(
  'USAGE 覆盖全部命令',
  invisible.length === 0,
  invisible.length
    ? `cxa --help 里看不到：${invisible.join(', ')}`
    : `${capIds.length} 个 CLI 能力都在（另有 ${allCapIds.length - capIds.length} 个纯 MCP 能力，本就不在 help 里）`,
);

/* ---------------------------------------------------------------- 5. MCP */
console.log('\n[5/8] MCP 工具');
const init = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'selftest', version: '1' } } });
const listReq = JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
const mcp = run(process.execPath, ['mcp/server.mjs'], { input: `${init}\n${listReq}\n` });
const mcpOut = (mcp.stdout || '').split('\n').filter(Boolean);
let toolNames = [];
for (const line of mcpOut) {
  try {
    const j = JSON.parse(line);
    if (j.id === 2 && j.result && j.result.tools) toolNames = j.result.tools.map((x) => x.name);
  } catch {
    /* 非 JSON 行（比如 ready 提示）跳过 */
  }
}
// 加 MCP 工具时必须改这里。
// 不改成动态长度：期望值写死才能抓到「工具被误删」—— 动态取的话少一个也看不出来。
//   2026-11-29 从 20 加到 21（加的 cx_handout）
//   2026-11-30 从 21 加到 22（加的 cx_install —— 这是**标准变化**：真多了一个工具）
//   2026-12-01 从 22 加到 24（加的 cx_dash；22→23 那次漏改了，本轮一并补上）
//   2026-12-01 加 cx_wrongs → 25
const EXPECTED_TOOLS = 29;
record(
  'MCP 工具',
  toolNames.length === EXPECTED_TOOLS,
  `${toolNames.length} 个（预期 ${EXPECTED_TOOLS}）：${toolNames.join(' / ') || '(没取到)'}`,
);

/* ---------------------------------------------------------------- 6. 文档 */
console.log('\n[6/8] 文档');
const REQUIRED_DOCS = [
  // 入口：新人/AI 只读这一份就够（尺寸由 auditEntryDocs 卡住）
  'QUICKSTART.md',
  'README.md',
  'llms.txt',
  'AGENTS.md',
  'DISCLAIMER.md',
  // 交付层：AI 客户端靠这些接入
  'AGENT-CONTRACT.md',
  'manifest.json',
  'dsh/skills/cxstudy/SKILL.md',
  'docs/ARCHITECTURE.md',
  'docs/API.md',
  'docs/AI-CLIENT-INTEGRATION.md',
  // 错误库：拿到包的人/AI 按症状查，缺了就是“别人遇到问题只能翻聊天记录”
  'docs/ERROR-SOLUTIONS.md',
];
const missingDocs = [];
const emptyDocs = [];
for (const d of REQUIRED_DOCS) {
  const p = path.join(ROOT, d);
  if (!fs.existsSync(p)) missingDocs.push(d);
  else if (fs.statSync(p).size < 100) emptyDocs.push(d);
}
record(
  '文档齐全',
  missingDocs.length === 0 && emptyDocs.length === 0,
  [missingDocs.length ? `缺：${missingDocs.join(', ')}` : '', emptyDocs.length ? `内容过短：${emptyDocs.join(', ')}` : ''].filter(Boolean).join('；') || `${REQUIRED_DOCS.length} 个都在`,
);

/* ---------------------------------------------------------------- 7. 配置路径 */
console.log('\n[7/8] 配置路径');
const pth = run(process.execPath, ['--input-type=module', '-e', "import('./src/paths.mjs').then(m=>console.log(m.homeDir()))"]);
const homeDir = (pth.stdout || '').trim();
record('配置目录可解析', !!homeDir, homeDir || '(解析失败)');

/* ------------------------------------------------- 8. 交付层一致性（迭代接口） */
console.log('\n[8/8] 交付层一致性');

const manifestPath = path.join(ROOT, 'manifest.json');
let manifest = null;
try {
  manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
} catch (e) {
  record('manifest 可解析', false, e.message);
  console.log('\n' + '='.repeat(60));
  console.log('✗ 自检失败：manifest.json 读不动，后续一致性检查无法进行');
  process.exit(1);
}

/** 从 `src/cli.mjs` 里抽 `case 'xxx':` 的子命令名（源码是唯一事实源） */
const cliSrc = fs.readFileSync(path.join(ROOT, 'src/cli.mjs'), 'utf8');
const cliCases = [...new Set([...cliSrc.matchAll(/case\s+'([a-z][a-z0-9-]*)'\s*:/g)].map((m) => m[1]))].sort();

/** manifest 里声明的 CLI 子命令（从 `"cxa courses"` 这类字符串取第一个词） */
const manifestCli = [
  ...new Set(
    manifest.capabilities
      .map((c) => c.cli)
      .filter(Boolean)
      .map((s) => s.replace(/^cxa\s+/, '').trim().split(/\s+/)[0]),
  ),
].sort();

// (8a) manifest ↔ CLI 源码：双向要相等，缺一边都红
{
  const onlyInManifest = manifestCli.filter((c) => !cliCases.includes(c));
  const onlyInCode = cliCases.filter((c) => !manifestCli.includes(c));
  record(
    'manifest ↔ CLI 命令',
    onlyInManifest.length === 0 && onlyInCode.length === 0,
    [
      onlyInManifest.length ? `manifest 有但代码没有：${onlyInManifest.join(', ')}` : '',
      onlyInCode.length ? `代码有但 manifest 没登记：${onlyInCode.join(', ')}` : '',
    ]
      .filter(Boolean)
      .join('；') || `${manifestCli.length} 个命令两边一致`,
  );
}

// (8b) manifest ↔ MCP 实际运行时工具名（用第 5 阶段真跑出来的，不用正则）
{
  const manifestMcp = [...new Set(manifest.capabilities.map((c) => c.mcp).filter(Boolean))].sort();
  const onlyInManifest = manifestMcp.filter((c) => !toolNames.includes(c));
  const onlyInCode = toolNames.filter((c) => !manifestMcp.includes(c));
  record(
    'manifest ↔ MCP 工具',
    onlyInManifest.length === 0 && onlyInCode.length === 0,
    [
      onlyInManifest.length ? `manifest 有但运行时没有：${onlyInManifest.join(', ')}` : '',
      onlyInCode.length ? `运行时有的没登记：${onlyInCode.join(', ')}` : '',
    ]
      .filter(Boolean)
      .join('；') || `${manifestMcp.length} 个工具两边一致`,
  );
}

// (8c) 文档里提到的 `cxa <子命令>` 必须都真实存在（防止文档教用户跑不存在的命令）
{
  const docsToScan = AUDIT_DOC_FILES;
  const mentioned = new Set();
  for (const f of docsToScan) {
    const p = path.join(ROOT, f);
    if (!fs.existsSync(p)) continue;
    for (const m of fs.readFileSync(p, 'utf8').matchAll(/\bcxa\s+([a-z][a-z0-9-]*)/g)) {
      mentioned.add(m[1]);
    }
  }
  const bogus = [...mentioned].filter((c) => !cliCases.includes(c)).sort();
  record(
    '文档里的命令都真实存在',
    bogus.length === 0,
    bogus.length ? `文档提到了不存在的命令：${bogus.join(', ')}` : `${mentioned.size} 个命令名都能对上`,
  );
}

// (8d) manifest.pkgVersion 必须等于 package.json 的 version（两处版本号漂移最常见）
{
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  record(
    '版本号一致',
    manifest.pkgVersion === pkg.version,
    manifest.pkgVersion === pkg.version
      ? `package.json 与 manifest 都是 ${pkg.version}`
      : `漂移了：package.json=${pkg.version}，manifest=${manifest.pkgVersion}`,
  );
}

// (8f) MCP 层触发边界：write 类与易误用工具必须有反向约束
//
// **为什么只查这几个**：其余是纯只读，误用代价低（最多多跑一次）。
// 改多了会让 description 变长、稀释信号 —— 这里刻意不是"全部 10 个都要"。
{
  const mcpSrcBoundary = fs.readFileSync(path.join(ROOT, 'mcp/server.mjs'), 'utf8');
  const mustHaveBoundary = [
    ['cx_play', '写类：会真实播放并写学习记录'],
    ['cx_materials', '下载会写磁盘'],
  ];
  const bad = [];
  for (const [tool, why] of mustHaveBoundary) {
    const idx = mcpSrcBoundary.indexOf(tool + ': {');
    if (idx < 0) {
      bad.push(tool + ' 找不到定义');
      continue;
    }
    const chunk = mcpSrcBoundary.slice(idx, idx + 900);
    if (!/不用于|不要用它|必须.{0,8}确认|执行前必须/.test(chunk)) {
      bad.push(tool + '（' + why + '）没写反向约束');
    }
  }
  record(
    'MCP 工具写了反向约束',
    bad.length === 0,
    bad.length ? bad.join('；') : mustHaveBoundary.length + ' 个高风险工具都有「什么时候别用」',
  );
}

// (8g) Skill 层触发边界：frontmatter 必须有反例
// router 只看 frontmatter，正文里的「不用于」对它无效。
{
  const skillPath = path.join(ROOT, 'dsh/skills/cxstudy/SKILL.md');
  if (!fs.existsSync(skillPath)) {
    record('Skill description 含反例', false, 'SKILL.md 不存在');
  } else {
    const skill = fs.readFileSync(skillPath, 'utf8');
    const front = skill.match(/^---[\s\S]*?---/);
    const hasNeg = front && /不用于/.test(front[0]);
    record(
      'Skill description 含反例',
      !!hasNeg,
      hasNeg ? 'frontmatter 里有「不用于」' : 'frontmatter 缺「不用于」——router 看不到正文里的反例',
    );
  }
}

// (8h) 接口层：manifest 每条能力必须有 inputs 与 returns

  // ===== 交付层第 9 条：工作流表的入口必须真实存在 =====
  //
  // 工作流表（manifest.workflows）是人读的约定，但它列的命令/工具如果
  // 不存在，那条约定就是空话。这里机械比对：allowed 里每个 cxa <词> / cx_<名>
  // 都必须能在 CLI case 或 MCP tools 里找到。
  try {
    const wfManifest = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8"));
    const wfs = Array.isArray(wfManifest.workflows) ? wfManifest.workflows : [];
    const missing = [];
    for (const wf of wfs) {
      for (const entry of Array.isArray(wf.allowed) ? wf.allowed : []) {
        const cli = String(entry).match(/^cxa\s+(\S+)/);
        if (cli) {
          if (!cliCases.includes(cli[1])) missing.push(`${wf.id}: ${entry}`);
          continue;
        }
        const mcp = String(entry).match(/^(cx_\w+)/);
        if (mcp) {
          if (!toolNames.includes(mcp[1])) missing.push(`${wf.id}: ${entry}`);
        }
      }
    }
    if (!wfs.length) {
      record("工作流表", false, "manifest.workflows 缺失或为空 —— 约定没落地");
    } else if (missing.length) {
      record("工作流表", false, `workflows 的入口不存在：${missing.join(" / ")}`);
    } else {
      const w = wfs.filter((x) => x.writes).length;
      record("工作流表", true, `${wfs.length} 条工作流，allowed 里的入口都真实存在（${w} 条会写平台状态）`);
    }
  } catch (e) {
    record("工作流表", false, "解析 manifest.workflows 失败：" + (e && e.message ? e.message : String(e)));
  }

{
  const manifestIo = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  const missingIo = manifestIo.capabilities.filter((c) => !c.inputs || !c.returns);
  record(
    '能力都写了 inputs/returns',
    missingIo.length === 0,
    missingIo.length
      ? '缺字段：' + missingIo.map((c) => c.id).join('、')
      : manifestIo.capabilities.length + ' 条都有入参/返回约定',
  );

  // kind：AI 客户端靠它判断「这条会改平台状态吗」——缺了就只能猜。
  // 2026-12-02 第二次外部评审指出：第 8 阶段只校验 inputs/returns，
  // 于是 `agent` 一条缺 kind 也没红（其余 45 条都有）。
  const KINDS = new Set(['setup', 'read', 'write']);
  const badKind = manifestIo.capabilities.filter((c) => !KINDS.has(c.kind));
  record(
    '每个能力都标了 kind（read/write/setup）',
    badKind.length === 0,
    badKind.length
      ? '缺 kind 或不认识的取值：' + badKind.map((c) => `${c.id}${c.kind ? `(${c.kind})` : ''}`).join('、')
      : manifestIo.capabilities.length + ' 条都有 kind',
  );
}

/* ---------------------------------------------------------------- 9. USAGE 参数接线 */
// 必须在 (8e) 交付面审计之前跑：审计用 results.length + 1 推算「实际自检项数」，
// 晚于它会少算一项（2026-11-29 实际踩到：README 写 19，审计说实际 18）。
{
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'probe-usage-args.mjs')], {
    encoding: 'utf8',
    timeout: 60000,
  });
  const out = ((r.stdout || '') + (r.stderr || '')).trim();
  const last = out.split(/\r?\n/).filter(Boolean).pop() || '(无输出)';
  record('USAGE 参数接线', r.status === 0, r.status === 0 ? last : out.slice(0, 300));
}

/* ---------------------------------------------------------------- 10. 文档断链 */
// 同样放在 (8e) 之前：审计用 results.length + 1 数项数，晚于它会少算。
{
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'check-links.mjs'), ROOT], {
    encoding: 'utf8',
    timeout: 60000,
  });
  const out = ((r.stdout || '') + (r.stderr || '')).trim();
  const last = out.split(/\r?\n/).filter(Boolean).pop() || '(无输出)';
  record('文档断链', r.status === 0, r.status === 0 ? last : out.slice(0, 400));
}

/* ---------------------------------------------------------------- 12. 桌面客户端源齐备 */
// 0.17.0 起 launcher/ 是仓库一等公民（Launcher.cs / Installer.cs / build-launcher.mjs）。
// 这里只做**静态**检查（不编译——csc 会花几十秒，且 CI 上未必有 .NET 4.x）；
// 真正的产出门在 scripts/build-launcher.mjs 里（体积 / 内嵌条目 / BUILD-INFO / exe 中文）。
// 缺省判失败：launcher/ 整个不见了也红，不写成「没有就跳过」——那等于默默取消这条门。
{
  const L = path.join(ROOT, 'launcher');
  const need = [
    'Launcher.cs',
    'Installer.cs',
    'README.md',
    path.join('assets', 'install-launcher.cmd'),
    path.join('assets', 'uninstall-launcher.cmd'),
    path.join('..', 'scripts', 'build-launcher.mjs'),
  ];
  const missing = [];
  for (const rel of need) {
    const p = path.join(L, rel);
    if (!fs.existsSync(p) || fs.statSync(p).size === 0) missing.push(rel);
  }
  // .cs 必须带 UTF-8 BOM：csc 对无 BOM 源按系统代码页解释，中文有风险
  // （实测本机去 /codepage 也没复现乱码，所以这是预防；但 BOM 是零成本的确定性做法）
  const noBom = [];
  for (const f of ['Launcher.cs', 'Installer.cs']) {
    const p = path.join(L, f);
    if (!fs.existsSync(p)) continue;
    const b = fs.readFileSync(p);
    if (b.slice(0, 3).toString('hex') !== 'efbbbf') noBom.push(f);
  }
  const ok = missing.length === 0 && noBom.length === 0;
  const parts = [];
  if (missing.length) parts.push(`缺 ${missing.join('、')}`);
  if (noBom.length) parts.push(`无 UTF-8 BOM: ${noBom.join('、')}`);
  record('桌面客户端源齐备', ok, ok ? `${need.length} 个文件齐、.cs 均带 BOM` : parts.join('；'));
}


// 每个能力的 since 不能大于 package.version——2026-11-29 实测踩到过：
// 10 个命令标了 since: 0.13.0，而包版本一直停在 0.12.0，指向了不存在的版本，之前没有任何门抓它。
{
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const cmp = (a, b) => {
    const pa = String(a).split('.').map(Number);
    const pb = String(b).split('.').map(Number);
    for (let i = 0; i < 3; i += 1) {
      const d = (pa[i] || 0) - (pb[i] || 0);
      if (d !== 0) return d;
    }
    return 0;
  };
  const caps = manifest.capabilities || [];
  const bad = caps.filter((c) => c.since && cmp(c.since, pkg.version) > 0);
  record(
    'manifest since ≤ 版本',
    bad.length === 0,
    bad.length
      ? `这些能力的 since 大于 ${pkg.version}：${bad.map((c) => `${c.id}@${c.since}`).join('、')}`
      : `${caps.length} 条能力的 since 都不超过 ${pkg.version}`,
  );
}

// (8e) 交付面审计：文档里的**数字**、清单、过时结论
//
// 与 `cxa audit` 用同一套纯函数（src/audit/rules.mjs），区别是这里能填真实数字
// （单测条数与自检项数在本进程里本来就有），所以不会 skip。
{
  const DOC_FILES = AUDIT_DOC_FILES;
  const docs = [];
  for (const f of DOC_FILES) {
    const p = path.join(ROOT, f);
    if (fs.existsSync(p)) docs.push({ file: f, text: fs.readFileSync(p, 'utf8') });
  }
  // USAGE 也是对外说的话
  const usagePart = cliSrc.match(/const USAGE = `([\s\S]*?)`;/);
  if (usagePart) docs.push({ file: 'src/cli.mjs (USAGE)', text: usagePart[1] });

  const mcpSrc2 = fs.readFileSync(path.join(ROOT, 'mcp/server.mjs'), 'utf8');
  const mcpToolNames = [...new Set([...mcpSrc2.matchAll(/\b(cx_[a-z]+)\s*:/g)].map((m) => m[1]))];

  // Windows 上 `D:\...` 不是合法 ESM URL，必须转 file://
  const { pathToFileURL } = await import('node:url');
  const { auditAll } = await import(pathToFileURL(path.join(ROOT, 'src/audit/rules.mjs')).href);
  const pkgVersion = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
  // verify:all 的步数：从 scripts/verify-all.mjs 的 STEPS 数组里数，不手写常数
  // （手写常数正是这几年「13 步 / 8 步 / 14 步」各写一遍的根源）
  const verifyAllSrc = fs.readFileSync(path.join(ROOT, 'scripts/verify-all.mjs'), 'utf8');
  const stepsBlock = verifyAllSrc.slice(verifyAllSrc.indexOf('const STEPS = ['), verifyAllSrc.indexOf('];', verifyAllSrc.indexOf('const STEPS = [')) + 2);
  const verifySteps = (stepsBlock.match(/\{\s*name:\s*'/g) || []).length;

  const a = auditAll({
    docs,
    manifest,
    cliCases,
    mcpTools: mcpToolNames,
    pkgVersion,
    actual: {
      cliCommands: cliCases.length,
      mcpTools: mcpToolNames.length,
      unitTests: testsN, // 第 2 阶段真跑出来的**条数**（skip 不影响条数）
      selftestItems: SELFTEST_ITEMS,
      verifySteps,
      // 离线包体积：拿 dist 里**最新那份**实际字节数当期望值（不是文档里写的数字）。
      // 没有离线包时给 undefined → 该规则显形为 skip，不冒充通过。
      ...(() => {
        try {
          const dir = path.join(ROOT, 'dist');
          const walk = (d) =>
        fs
          .readdirSync(d, { withFileTypes: true })
          .flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
      const zips = walk(dir)
        .filter((p) => /-offline\.zip$/i.test(p))
        .map((p) => ({ f: p, t: fs.statSync(p).mtimeMs }))
        .sort((a, b) => b.t - a.t);
          if (!zips.length) return {};
          const bytes = fs.statSync(zips[0].f).size;
          return { offlineZipMb: Math.round((bytes / 1024 / 1024) * 100) / 100 };
        } catch {
          return {};
        }
      })(),
    },
  });

  // 8.9 客户端覆盖：manifest 的每个能力都要在客户端点得到（下拉框/主窗口/功能中心）
  // 判据是**可失败的**：新增能力忘了加按钮，这条就红。
  {
    const cov = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'gui-coverage.mjs')], {
      encoding: 'utf8',
      timeout: 30000,
      cwd: ROOT, // 同上
    });
    const out = (cov.stdout || '') + (cov.stderr || '');
    const m = out.match(/客户端覆盖\s+(\d+)\s*[|｜]\s*未覆盖\s+(\d+)/);
    const coveredN = m ? Number(m[1]) : null;
    const missingN = m ? Number(m[2]) : null;
    // 空输出/解析不出 = 失败（不允许「没 FAIL 就算过」）
    const ok = cov.status === 0 && coveredN !== null && missingN === 0;
    record(
      'gui-coverage',
      Boolean(ok),
      coveredN === null
        ? '客户端覆盖：读不到结果（' + out.slice(0, 120).replace(/\s+/g, ' ') + '）'
        : `客户端覆盖：${coveredN} 个 / 未覆盖 ${missingN} 个`,
    );
  }

  // 8.10 文档 vs 实现：docs 里说「无 xxx.mjs」而它其实存在 → 红（改文档，不改实现）
  {
    const r2 = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'doc-claims.mjs')], {
      encoding: 'utf8',
      timeout: 30000,
    });
    const out2 = (r2.stdout || '') + (r2.stderr || '');
    const stale = /文档过期\s+(\d+)\s+处/.exec(out2);
    const ok2 = r2.status === 0 && !stale;
    record('doc-claims', ok2, stale ? `文档过期 ${stale[1]} 处（说没有、其实有）` : '文档断言与 src/api 一致');
  }

  // 已验证链路清单 vs 真实命令：文档写了 cxa xxx，就必须真有这条命令
  {
    const p = run('node', [path.join(ROOT, 'scripts', 'live-matrix-check.mjs')]);
    record('live-matrix', p.status === 0, p.status === 0 ? '文档里的 cxa 命令全部存在' : (p.out || p.err || '检查失败'));
  }

  // 一页快照（人看的那页）里的版本必须等于 package.json —— 人读的页最容易过期
  {
    const p = run('node', [path.join(ROOT, 'scripts', 'snapshot-version-check.mjs')]);
    record('snapshot-version', p.status === 0, p.status === 0 ? '一页快照版本与实际一致' : (p.out || p.err || '检查失败'));
  }

  // 参数必须有人看得到：只在解析处出现 = 谁都不知道它存在
  {
    const p = run('node', [path.join(ROOT, 'scripts', 'undocumented-args.mjs')]);
    record('args-documented', p.status === 0, p.status === 0 ? '全部 CLI 参数都有说明' : (p.out || p.err || '检查失败'));
  }

  const failedItems = a.groups.flatMap((g) => g.results).filter((r) => r.verdict === 'fail');
  record(
    '交付面审计',
    failedItems.length === 0,
    failedItems.length
      ? failedItems.map((f) => `${f.label}：${f.detail}`).join(' / ')
      : `通过 ${a.pass}，跳过 ${a.skip}${a.skip ? '（跳过的不算通过）' : ''}`,
  );
}

/* ---------------------------------------------------------------- 汇总 */
console.log('\n' + '='.repeat(60));
const failed = results.filter((r) => !r.ok);
if (failed.length) {
  console.log(`✗ 自检失败 ${failed.length}/${results.length} 项：`);
  for (const f of failed) console.log(`   - ${f.name}: ${f.detail}`);
  process.exit(1);
}

// 项数漂移：声明值与实跑值不等就红。
// 这不是「多一条检查」——它是元判据：防止 SELFTEST_ITEMS 与文档里那句「N 项自检」悄悄过期。
if (results.length !== SELFTEST_ITEMS) {
  console.log(`✗ 自检项数漂移：SELFTEST_ITEMS 声明 ${SELFTEST_ITEMS} 项，实际跑了 ${results.length} 项。`);
  console.log(`  改法：把 scripts/selftest.mjs 的 SELFTEST_ITEMS 改成 ${results.length}，`);
  console.log(`        并同步文档里写的「${SELFTEST_ITEMS} 项自检」（交付面审计会逐处比对）。`);
  process.exit(1);
}

console.log(`✓ 自检全绿（${results.length} 项）`);
process.exit(0);
