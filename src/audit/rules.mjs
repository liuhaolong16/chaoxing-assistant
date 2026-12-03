/**
 * 交付面审计 —— 纯函数，无 I/O、无副作用，可单测。
 *
 * ## 为什么需要它
 *
 * `scripts/selftest.mjs` 的第 8 阶段只查了 4 件事（命令集合、工具集合、
 * 文档提到的命令是否存在、版本号）。但还有一类漂移它抓不到：
 *
 * **文档里写的数字**。
 *
 *   说「16 个命令」→ 实际 16 ✓
 *   说「248 条单测」→ 实际 248 ✓
 *   说「12 项自检」→ 实际 12 ✓
 *
 * 这些数字每加一个命令、每加一条测试就会过期。2026-11-28 这轮就手工改过
 * 147→248 —— 靠人记必然再漂。
 *
 * **数字对不上就是文档在骗人**，比没有文档更糟：用户会按错误的预期去用。
 *
 * ## 三态原则
 *
 * 每条判据返回 `'pass' | 'fail' | 'skip'`，**不把"判不了"塞进 pass**：
 * - 文档里没写这个数字 → `skip`（不是 pass，也不是 fail）
 * - 写了且相等 → `pass`
 * - 写了但不相等 → `fail`
 *
 * `skip` 不计入通过。这与项目「失败要显形」的约定一致。
 */

/* ------------------------------------------------------------------ */
/* 数字审计                                                            */
/* ------------------------------------------------------------------ */

/**
 * 文档里用来描述「规模」的句式 → 对应的实际值该叫什么。
 *
 * 每条规则：怎么在文本里找到这个数字 + 它应该等于 `actual` 的哪个字段。
 */
/**
 * 对外发布物清单 —— `cxa audit` 与 `scripts/selftest.mjs` 的唯一真源。
 *
 * 2026-11-28 修复：此前存在三套不一致的白名单 ——
 *   src/cli.mjs 的审计入口 9 份、scripts/selftest.mjs 的交付面审计 5 份、
 *   selftest 的「文档命令存在性」检查 4 份。导流文件再次漂移时 selftest 会假绿。
 * 规则：凡新增对外发布的 .md/.txt，必须登记到本数组，两处入口自动同步。
 */
export const AUDIT_DOC_FILES = [
  'QUICKSTART.md',
  'AGENT-CONTRACT.md',
  'AGENTS.md',
  'dsh/skills/cxstudy/SKILL.md',
  'llms.txt',
  'README.md',
  'DISCLAIMER.md',
  'CLAUDE.md',
  '.cursorrules',
  'GEMINI.md',
  'docs/AI-CLIENT-INTEGRATION.md',
  'docs/README.md',
  'docs/STATUS.md',
  // 2026-12-02 补：这几份也在讲「多少条单测 / 多少项自检」，但一直在审计白名单外，
  // 于是它们写着 821 / 832 条单测（实际 837）也没人管。实测就抓到 4 处。
  'CONTRIBUTING.md',
  'docs/INSTALL-WITHOUT-GH.md',
  'docs/TROUBLESHOOTING.md',
  // **docs/RELEASE-NOTES-0.23.0.md 故意不收**：它是 0.23.0 发布时的历史快照，
  // 当时的 910 条单测是真值；把它按当前条数审计只会逼着改历史。
  // 2026-12-02 全仓自查再补：这两份在讲「仓库现状」，一直在白名单外，
  // 于是自检从 28 漂到 29 时它们照样写着 28 没人管。
  // **`docs/HANDOFF.md` 故意不收**：它是 2026-12-01 的交接快照（43 命令 / 807 单测都是当时的真值），
  // 把它塞进白名单只会逼着人去改历史——历史文档的正确做法是标明「这是快照」。
  'docs/RELEASE.md',
  'docs/STATUS-SNAPSHOT.md',
  'manifest.json',
];

export const NUMBER_RULES = [
  {
    id: 'cli-commands',
    // 「16 个命令」「14 个子命令」「N 条 CLI 命令」
    pattern: /(\d{1,3})\s*(?:个|条)\s*(?:子)?命令|命令\s*\|\s*\*{0,2}(\d{1,3})\*{0,2}\s*\|/g,
    actualKey: 'cliCommands',
    label: 'CLI 命令数',
  },
  {
    id: 'mcp-tools',
    // 「10 个 MCP 工具」「MCP 工具 10 个」
    pattern: /(\d{1,3})\s*个\s*MCP\s*工具/gi,
    actualKey: 'mcpTools',
    label: 'MCP 工具数',
  },
  {
    id: 'mcp-tools-plain',
    // 「配好后的 23 个工具：」—— 省略了「MCP」二字，是文档里最常见的写法，
    // 而 mcp-tools 只认紧邻的「N 个 MCP 工具」，于是这类写法长期免检。
    // 2026-12-02 外部评审实证：README 三处、AI-CLIENT-INTEGRATION 一处全写成 23/21，
    // 交付面审计照样绿。
    // 只扫「当前对外文档」，避免把历史报告（写着 11 / 6 个工具那些）判红。
    pattern: /(\d{1,3})\s*个\s*工具/g,
    actualKey: 'mcpTools',
    label: 'MCP 工具数（省略 MCP 的写法）',
    onlyFiles: [
      'llms.txt',
      'README.md',
      'AGENTS.md',
      'QUICKSTART.md',
      'CONTRIBUTING.md',
      'docs/STATUS.md',
      'docs/AI-安装引导.md',
      'docs/AI-CLIENT-INTEGRATION.md',
      'docs/AI-NATIVE.md',
      'docs/FEATURE-MATRIX.md',
      'docs/TROUBLESHOOTING.md',
      'docs/RELEASE.md',
    ],
  },
  {
    id: 'selftest-items-comma',
    // 「（21 项，cwd=toolkit…）」—— 括号里跟逗号，省略了「自检」二字。
    // selftest-items 要求「N 项自检」紧邻，这种写法同样长期免检。
    pattern: /(\d{1,3})\s*项[，,]/g,
    actualKey: 'selftestItems',
    label: '自检项数（省略「自检」的写法）',
    onlyFiles: [
      'llms.txt',
      'README.md',
      'AGENTS.md',
      'QUICKSTART.md',
      'CONTRIBUTING.md',
      'docs/STATUS.md',
      'docs/AI-安装引导.md',
      'docs/AI-CLIENT-INTEGRATION.md',
      'docs/FEATURE-MATRIX.md',
      'docs/TROUBLESHOOTING.md',
      'docs/RELEASE.md',
    ],
  },
  {
    id: 'unit-tests',
    // 「248 条单测」「248 条测试」
    pattern: /(\d{1,4})\s*(?:条|个)\s*(?:单测|单元测试|测试)/g,
    actualKey: 'unitTests',
    label: '单测条数',
  },
  {
    id: 'selftest-items',
    // 「12 项自检」
    pattern: /(\d{1,3})\s*项\s*自检/g,
    actualKey: 'selftestItems',
    label: '自检项数',
  },
  {
    id: 'selftest-items-bold',
    // 「检查 **28 项**：」「自检 **28 项** 全绿」「| 自检 | 28 项 |」
    // 2026-12-02 全仓自查发现：这类「加粗/表格里只写 N 项」的写法前面几条规则都抓不到，
    // 于是文档从 28 漂到 29 时审计照样全绿（同一个坑已经踩过三次：
    // 「N 个工具」省略 MCP、「N 项，」、现在是加粗 N 项）。
    pattern: /\*\*(\d{1,3})\s*项\*\*|\|\s*自检\s*\|\s*(\d{1,3})\s*项\s*\|/g,
    convert: (m) => Number(m[1] ?? m[2]),
    actualKey: 'selftestItems',
    label: '自检项数（加粗/表格写法）',
    onlyFiles: [
      'llms.txt',
      'README.md',
      'AGENTS.md',
      'QUICKSTART.md',
      'CONTRIBUTING.md',
      'docs/STATUS.md',
      'docs/STATUS-SNAPSHOT.md',
      'docs/HANDOFF.md',
      'docs/RELEASE.md',
      'docs/AI-安装引导.md',
      'docs/AI-CLIENT-INTEGRATION.md',
      'docs/FEATURE-MATRIX.md',
      'docs/TROUBLESHOOTING.md',
    ],
  },
  {
    id: 'offline-zip-size',
    // 「打一个 **365 KB** 的离线包」——这是**对外承诺的下载体积**。
    // 2026-12-02 第二次外部评审指出：8 条数字规则里没有体积，于是「365 KB」与实际 1.6 MB
    // 差了 4.4 倍，23 项审计照样全绿。教训：审计覆盖的是「你想得到的数字」，
    // 不是「对外承诺的数字」——加规则前先问「我们对外承诺过哪些量」。
    // 单位换算：KB → MB；体积会随内容增减，所以给 25% 容差（其余规则一律严格相等）。
    // 注意 markdown 的星号：「打一个 **365 KB** 的离线包」中间隔着 `**`，
    // 第一版正则漏了它 → 命不中 → 规则静默 skip（这种「规则没命中」正是审计最擅长的假绿）。
    pattern: /(\d+(?:\.\d+)?)\s*(KB|MB)\*{0,2}\s*的离线包/g,
    convert: (m) => (String(m[2]).toUpperCase() === 'KB' ? Number(m[1]) / 1024 : Number(m[1])),
    actualKey: 'offlineZipMb',
    tolerance: 0.25,
    label: '离线包体积（MB）',
  },
  {
    id: 'verify-steps',
    // 「verify:all 14 步」/「发版门 | 14 步」
    //
    // 为什么需要：`verify:all` 的步数在 8→13→14 之间涨过三回，每次都要**手工**去各文档改，
    // 而 audit 只覆盖「命令数/工具数/单测数/自检项数」四项，步数从来没被机检。
    // 2026-12-02 实测一次抓到 3 份文档同时写着旧步数（AGENTS / CONTRIBUTING / RELEASE-NOTES）。
    // 只认「verify:all」或「发版门」**附近**的「N 步」，避免把「第 3 步」「四步」这类叙述误判成步数。
    pattern: /(?:verify:all|发版门)[^\n]{0,40}?(\d{1,2})\s*步/g,
    actualKey: 'verifySteps',
    label: '发版门步数',
  },
  {
    id: 'selftest-items-paren',
    // 「28 项（含交付层一致性门）」—— 省略了「自检」二字，是文档里的常见写法。
    //
    // 这条是**补漏**，不是新功能：2026-12-02 实测，README / AGENT-CONTRACT / SKILL.md
    // 三处还写着「21 项（含交付层一致性门）」，而 selftest 的交付面审计是绿的 ——
    // 因为它只认「N 项自检」这种紧邻写法，表格里那句「21 项（含…）」它扫不到。
    // 是 `cxa heal --with-tests` 先发现的（它另有专门的配方）。
    // 判据漏掉一种常见写法，等于对那种写法长期免检。
    // 实测文案是「自检**第 28 项**（交付层一致性门）」，没有「含」字也不是「项自检」。
    // 所以这里放宽到「N 项（交付层… / 含…）」两种写法 —— 宁可多认，也不要对常见写法免检。
    pattern: /(\d{1,3})\s*项(?=[（(](?:含|交付层))/g,
    actualKey: 'selftestItems',
    label: '自检项数（N 项（含…）写法）',
  },
];

/**
 * 从若干文档里抽出每个规则命中的数字。
 *
 * 返回 **每一条命中**（不是每组取一个）——同一份文档里可能多处提到同一个数字，
 * 任何一处过期都该被抓到，而不是只看第一处。
 *
 * @param {Array<{file:string, text:string}>} docs
 * @returns {Array<{ruleId:string, label:string, file:string, value:number, raw:string, index:number}>}
 */
export function extractNumbers(docs) {
  const hits = [];
  for (const doc of docs || []) {
    const text = String(doc.text || '');
    for (const rule of NUMBER_RULES) {
      // onlyFiles：只对「当前对外文档」生效，历史报告里的旧数字不参与判定
      if (rule.onlyFiles && !rule.onlyFiles.includes(doc.file)) continue;
      // 每次调用都重置 lastIndex（正则带 g，复用要先清零）
      rule.pattern.lastIndex = 0;
      let m;
      while ((m = rule.pattern.exec(text)) !== null) {
        hits.push({
          ruleId: rule.id,
          label: rule.label,
          file: doc.file,
          // convert：带单位换算的规则（如「365 KB 的离线包」→ MB）
          // 多捕获组：正则同时认两种写法（`46 个命令` / `| CLI 命令 | **46** |`），
          // 取**第一个非 undefined 的分组**。只用 m[1] 时表格式命中的是 undefined →
          // Number(undefined)=NaN → 明明写对了也报「写成别的」（本机实测，2026-12-02）。
          value:
            typeof rule.convert === 'function'
              ? rule.convert(m)
              : Number(m.slice(1).find((v) => v !== undefined)),
          raw: m[0],
          index: m.index,
        });
        // 防零宽匹配死循环
        if (m.index === rule.pattern.lastIndex) rule.pattern.lastIndex++;
      }
    }
  }
  return hits;
}

/**
 * 比对文档里的数字与实际值。
 *
 * @param {Array<{file:string, text:string}>} docs
 * @param {Object} actual  实际值，键见 NUMBER_RULES 的 actualKey
 * @returns {{results:Array, pass:number, fail:number, skip:number}}
 */
export function auditNumbers(docs, actual) {
  const actualMap = actual || {};
  const hits = extractNumbers(docs);

  // 按 ruleId 分组，每个规则产出一条结果
  const byRule = new Map();
  for (const rule of NUMBER_RULES) byRule.set(rule.id, []);
  for (const h of hits) byRule.get(h.ruleId).push(h);

  const results = [];
  for (const rule of NUMBER_RULES) {
    const list = byRule.get(rule.id);
    const expected = actualMap[rule.actualKey];

    if (!list.length) {
      results.push({
        ruleId: rule.id,
        label: rule.label,
        verdict: 'skip',
        detail: '文档里没有提到这个数字',
      });
      continue;
    }
    if (typeof expected !== 'number' || Number.isNaN(expected)) {
      results.push({
        ruleId: rule.id,
        label: rule.label,
        verdict: 'skip',
        detail: `拿不到实际值（${rule.actualKey}）`,
      });
      continue;
    }

    const wrong = list.filter((h) =>
      // 允许量级类数字有容差（体积会随内容增减）；其余一律严格相等
      typeof rule.tolerance === 'number'
        ? Math.abs(h.value - expected) / Math.max(expected, 1e-9) > rule.tolerance
        : h.value !== expected,
    );
    if (wrong.length) {
      results.push({
        ruleId: rule.id,
        label: rule.label,
        verdict: 'fail',
        detail:
          `实际是 ${expected}，但有 ${wrong.length} 处写成别的：` +
          wrong.map((w) => `${w.file}「${w.raw}」`).join('、'),
        wrong,
        expected,
      });
    } else {
      results.push({
        ruleId: rule.id,
        label: rule.label,
        verdict: 'pass',
        detail: `${list.length} 处都写对了（${expected}）`,
      });
    }
  }

  return summarizeVerdicts(results);
}

/* ------------------------------------------------------------------ */
/* 清单一致性                                                          */
/* ------------------------------------------------------------------ */

/**
 * `manifest.json` 与实现的双向比对。
 *
 * 与 selftest 里那段逻辑同源，但抽成纯函数后可以单测、也能被 `cxa audit` 复用。
 *
 * @param {Object} manifest
 * @param {string[]} cliCases    源码里 `case 'xxx':` 抽出的子命令
 * @param {string[]} mcpTools    运行时 `tools/list` 返回的工具名
 */
export function auditManifest(manifest, cliCases, mcpTools) {
  const caps = (manifest && Array.isArray(manifest.capabilities)) ? manifest.capabilities : [];
  const results = [];

  // CLI
  const manifestCli = [
    ...new Set(
      caps
        .map((c) => c.cli)
        .filter(Boolean)
        .map((s) => String(s).replace(/^cxa\s+/, '').trim().split(/\s+/)[0]),
    ),
  ];
  const cliOnlyInManifest = manifestCli.filter((c) => !(cliCases || []).includes(c));
  const cliOnlyInCode = (cliCases || []).filter((c) => !manifestCli.includes(c));
  results.push({
    ruleId: 'manifest-cli',
    label: 'manifest ↔ CLI 命令',
    verdict: cliOnlyInManifest.length || cliOnlyInCode.length ? 'fail' : 'pass',
    detail:
      [
        cliOnlyInManifest.length ? `manifest 有但代码没有：${cliOnlyInManifest.join(', ')}` : '',
        cliOnlyInCode.length ? `代码有但 manifest 没登记：${cliOnlyInCode.join(', ')}` : '',
      ]
        .filter(Boolean)
        .join('；') || `${manifestCli.length} 个命令两边一致`,
  });

  // MCP
  const manifestMcp = [...new Set(caps.map((c) => c.mcp).filter(Boolean))];
  const mcpOnlyInManifest = manifestMcp.filter((t) => !(mcpTools || []).includes(t));
  const mcpOnlyInCode = (mcpTools || []).filter((t) => !manifestMcp.includes(t));
  results.push({
    ruleId: 'manifest-mcp',
    label: 'manifest ↔ MCP 工具',
    verdict: mcpOnlyInManifest.length || mcpOnlyInCode.length ? 'fail' : 'pass',
    detail:
      [
        mcpOnlyInManifest.length ? `manifest 有但运行时没有：${mcpOnlyInManifest.join(', ')}` : '',
        mcpOnlyInCode.length ? `运行时有的没登记：${mcpOnlyInCode.join(', ')}` : '',
      ]
        .filter(Boolean)
        .join('；') || `${manifestMcp.length} 个工具两边一致`,
  });

  // kind 合法性（拼错 kind 会让 AI 误判"能不能自己跑"）
  const validKinds = new Set(['read', 'write', 'setup']);
  const badKind = caps.filter((c) => c.kind && !validKinds.has(c.kind));
  results.push({
    ruleId: 'manifest-kind',
    label: 'manifest 的 kind 取值合法',
    verdict: badKind.length ? 'fail' : 'pass',
    detail: badKind.length
      ? `非法 kind：${badKind.map((c) => `${c.id}=${c.kind}`).join(', ')}（只能 read/write/setup）`
      : `${caps.filter((c) => c.kind).length} 条都有合法 kind`,
  });

  // 每条能力必须有 id 与 summary（缺了 AI 无法判断该不该用）
  const noId = caps.filter((c) => !c.id);
  const noSummary = caps.filter((c) => !c.summary || String(c.summary).trim().length < 4);
  results.push({
    ruleId: 'manifest-fields',
    label: 'manifest 每条都有 id 与 summary',
    verdict: noId.length || noSummary.length ? 'fail' : 'pass',
    detail:
      [
        noId.length ? `${noId.length} 条缺 id` : '',
        noSummary.length ? `${noSummary.length} 条缺 summary` : '',
      ]
        .filter(Boolean)
        .join('；') || `${caps.length} 条字段齐全`,
  });

  return summarizeVerdicts(results);
}

/* ------------------------------------------------------------------ */
/* 集合覆盖：Skill 文档有没有把每个能力都写上                          */
/* ------------------------------------------------------------------ */

/**
 * 「总数对」不等于「每个都对」。
 *
 * 2026-11-28 实测：`quiz` 作为第 20 个命令上线后，`SKILL.md` 里**一个字都没有**，
 * 而「数字一致性」那组只比「20 个命令」这个总数，照样报 ✓ ——
 * 这叫「总数掩盖缺项」，和「装了等于白装」同族。
 *
 * 这两条查的是**集合覆盖**：manifest 登记的每个命令 / 工具，
 * 都必须在操作手册里出现过（否则 AI 根本不知道有这个能力）。
 */
function auditSkillCoverage(docs, manifest) {
  const results = [];
  const caps = (manifest && Array.isArray(manifest.capabilities) ? manifest.capabilities : []).filter(Boolean);

  const skillDoc = (docs || []).find((d) => /SKILL\.md$/i.test(String(d.file || '')));
  if (!skillDoc) {
    for (const [ruleId, label] of [
      ['skill-covers-commands', 'SKILL.md 提到每个 CLI 命令'],
      ['skill-covers-mcp', 'SKILL.md 提到每个 MCP 工具'],
    ]) {
      results.push({ ruleId, label, verdict: 'skip', detail: '文档集里找不到 SKILL.md' });
    }
    return summarizeVerdicts(results);
  }

  const text = String(skillDoc.text || '');

  // ---- CLI 命令 ----
  const cliNames = [
    ...new Set(
      caps
        .map((c) => c.cli)
        .filter(Boolean)
        .map((s) => String(s).replace(/^cxa\s+/, '').trim().split(/\s+/)[0])
        .filter(Boolean),
    ),
  ];
  // 词边界：避免 `cxa courses` 误命中 `cxa course`
  const missingCli = cliNames.filter((n) => !new RegExp(`cxa\\s+${n}(?![\\w-])`).test(text));
  results.push({
    ruleId: 'skill-covers-commands',
    label: 'SKILL.md 提到每个 CLI 命令',
    verdict: missingCli.length ? 'fail' : 'pass',
    detail: missingCli.length
      ? `SKILL.md 没提到：${missingCli.join(', ')}（命令存在但手册没写，AI 不会用）`
      : `${cliNames.length} 个命令都在 SKILL.md 出现过`,
  });

  // ---- MCP 工具 ----
  const mcpNames = [...new Set(caps.map((c) => c.mcp).filter(Boolean))];
  if (!mcpNames.length) {
    results.push({
      ruleId: 'skill-covers-mcp',
      label: 'SKILL.md 提到每个 MCP 工具',
      verdict: 'skip',
      detail: 'manifest 没登记任何 MCP 工具',
    });
  } else {
    const missingMcp = mcpNames.filter((n) => !new RegExp(`\\b${n}(?![\\w-])`).test(text));
    results.push({
      ruleId: 'skill-covers-mcp',
      label: 'SKILL.md 提到每个 MCP 工具',
      verdict: missingMcp.length ? 'fail' : 'pass',
      detail: missingMcp.length
        ? `SKILL.md 没提到：${missingMcp.join(', ')}`
        : `${mcpNames.length} 个 MCP 工具都在 SKILL.md 出现过`,
    });
  }

  return summarizeVerdicts(results);
}

/* ------------------------------------------------------------------ */
/* 过时结论                                                            */
/* ------------------------------------------------------------------ */

/**
 * 已知的「过时说法」黑名单。
 *
 * 这些都是**实测被推翻过**的结论，散布在各文档里。留着会直接误导用户，
 * 所以每加一条就登记在这里，让审计去扫。
 *
 * 注意：`allowFiles` 里的文件跳过检查 —— CHANGELOG 记录的是**历史**，
 * 写「旧版本说 X」是正确叙事，不是过时结论。
 */
export const STALE_CLAIMS = [
  {
    id: 'cli-no-credit',
    // 覆盖三种说法：①「CLI 播放不认账」②「用 CLI 播放不会认账」③「必须(装|用|使用)扩展才能记账」
    pattern:
      /(?:CLI\s*播放|用\s*CLI\s*播放).{0,12}(?:不(?:会)?认账|不记账)|必须(?:装|用|使用|依靠|借助).{0,8}浏览器扩展.{0,8}记账/,
    why: '2026-11-28 已验证：四条件链成立时 CLI 能记账，扩展只是等价路径',
    allowFiles: ['CHANGELOG.md'],
  },
  {
    id: 'cli-no-credit-soft',
    // 2026-11-28 补：旧正则只匹配「不认账 / 不记账」硬说法，漏掉
    // 「CLI 播放通常不会被记账；要记账请用 extension/」这类软说法，
    // 导致 src/gates/index.mjs 的过时文案长存且 audit 全绿。
    pattern:
      /CLI\s*播放[^。；\n]{0,24}(?:不会|不|没能)\s*(?:被)?\s*记账|要记账请用\s*extension/i,
    why: 'CLI 播放记账取决于四条件链；extension 是等价路径，不是唯一路径',
    allowFiles: ['CHANGELOG.md'],
  },
  {
    // 第十一位评审发现：英文段落照样在说「CLI 不记账」，而旧规则只认中文。
    id: 'cli-no-credit-en',
    pattern: /\bCLI\b[^.]{0,80}\b(?:does\s+not|doesn't|do\s+not|won't)\s+(?:get\s+)?credit/i,
    why: '2026-11-28 已验证 CLI 能记账；英文段落同样不能写反',
    allowFiles: ['CHANGELOG.md'],
  },
  {
    // 「计数通常不会变化 / 计数可能变化」这类**软断言**也在传递旧结论。
    id: 'cli-count-unchanged',
    pattern: /计数[^。；\n]{0,12}(?:通常|一般|通常都)?\s*(?:不会|不)\s*变化/,
    why: 'CLI 播放计数可以变化（38→43）；写「不会变化」会把读者引向扩展唯一论',
    allowFiles: ['CHANGELOG.md'],
  },
  {
    id: 'no-focus-evidence',
    pattern: /不生成\s*复习重点/,
    why: '已改为给「分级证据包」（作业/教案/习题/视频时长），并明确不替 AI 下结论',
    allowFiles: ['CHANGELOG.md'],
  },
  {
    id: 'old-command-count',
    pattern: /14\s*(?:个|条)\s*(?:子)?命令/,
    why: '实际 16 个（info / pan 是后加的）',
    allowFiles: ['CHANGELOG.md'],
  },
  {
    id: 'old-test-count',
    pattern: /147\s*(?:条|个)\s*(?:单测|单元测试|测试)/,
    why: '单测已从 147 条涨到 248 条，旧数字会让用户低估覆盖面',
    allowFiles: ['CHANGELOG.md'],
  },
];

/**
 * 扫过时结论。
 *
 * @param {Array<{file:string, text:string}>} docs
 * @param {Array} [claims] 默认用 STALE_CLAIMS
 */
export function auditStaleClaims(docs, claims) {
  const list = claims || STALE_CLAIMS;
  const results = [];

  for (const claim of list) {
    const offenders = [];
    for (const doc of docs || []) {
      if ((claim.allowFiles || []).includes(doc.file)) continue;
      const text = String(doc.text || '');
      claim.pattern.lastIndex = 0;
      const m = claim.pattern.exec(text);
      if (m) offenders.push({ file: doc.file, raw: m[0] });
    }
    results.push({
      ruleId: `stale:${claim.id}`,
      label: `过时结论「${claim.why.slice(0, 24)}…」`,
      verdict: offenders.length ? 'fail' : 'pass',
      detail: offenders.length
        ? `${offenders.map((o) => `${o.file}「${o.raw}」`).join('、')} —— ${claim.why}`
        : '没有文档残留这个说法',
      offenders,
    });
  }

  return summarizeVerdicts(results);
}

/* ------------------------------------------------------------------ */
/* 版本一致性                                                          */
/* ------------------------------------------------------------------ */

/**
 * `manifest.pkgVersion` 必须等于 `package.json` 的 version。
 *
 * 判据单独成组而不是塞进清单一致性，因为它是**两个文件之间**的关系，
 * 与"能力清单↔实现"不同类。`--fix` 也只修这一条（有唯一正确答案）。
 */
export function auditVersions(manifest, pkgVersion) {
  const manifestVersion = manifest ? manifest.pkgVersion : null;
  const results = [];

  if (!pkgVersion) {
    results.push({
      ruleId: 'version-sync',
      label: '版本号一致',
      verdict: 'skip',
      detail: '拿不到 package.json 的 version',
    });
  } else if (!manifestVersion) {
    results.push({
      ruleId: 'version-sync',
      label: '版本号一致',
      verdict: 'fail',
      detail: `manifest.pkgVersion 缺失，package.json 是 ${pkgVersion}`,
    });
  } else if (String(manifestVersion) !== String(pkgVersion)) {
    results.push({
      ruleId: 'version-sync',
      label: '版本号一致',
      verdict: 'fail',
      detail: `漂移了：package.json=${pkgVersion}，manifest=${manifestVersion}（--fix 可修）`,
      fixable: true,
    });
  } else {
    results.push({
      ruleId: 'version-sync',
      label: '版本号一致',
      verdict: 'pass',
      detail: `两处都是 ${pkgVersion}`,
    });
  }

  return summarizeVerdicts(results);
}

/* ------------------------------------------------------------------ */
/* 入口文档：QUICKSTART 必须短（防止"入口又膨胀回 95KB"）               */
/* ------------------------------------------------------------------ */

/** QUICKSTART 的硬上限：超过就等于「没有入口」，新人/AI 又得先读一整套 */
export const QUICKSTART_LIMITS = { maxChars: 3000, maxLines: 70 };

/**
 * 为什么要有这条：这个项目以前的入口是 5 份文档共 ~95KB，新人/AI 都得先读完才敢动。
 * 没人卡着入口就会再长回去——所以把「短」做成会红的判据。
 */
export function auditEntryDocs(docs) {
  const results = [];
  const qs = (docs || []).find((d) => d.file === 'QUICKSTART.md');

  if (!qs) {
    results.push({
      ruleId: 'quickstart-exists',
      label: 'QUICKSTART.md 存在',
      verdict: 'fail',
      detail: '入口文档缺失——新人/AI 没有唯一入口',
    });
    return summarizeVerdicts(results);
  }

  const text = String(qs.text || '');
  const chars = text.length;
  const lines = text.split('\n').length;
  const tooLong = [];
  if (chars > QUICKSTART_LIMITS.maxChars) tooLong.push(`${chars} 字符 > ${QUICKSTART_LIMITS.maxChars}`);
  if (lines > QUICKSTART_LIMITS.maxLines) tooLong.push(`${lines} 行 > ${QUICKSTART_LIMITS.maxLines}`);

  results.push({
    ruleId: 'quickstart-size',
    label: 'QUICKSTART 够短',
    verdict: tooLong.length ? 'fail' : 'pass',
    detail: tooLong.length
      ? `入口膨胀了：${tooLong.join('，')}——把细节挪进 docs/，这里只留命令`
      : `${chars} 字符 / ${lines} 行（上限 ${QUICKSTART_LIMITS.maxChars} / ${QUICKSTART_LIMITS.maxLines}）`,
  });

  // 入口必须指向「下一步」：登录（恒必需）、向导（第一步）、刷课（主功能）
  // 两种写法都认："cxa setup" 与 "node src/cli.mjs setup"（刚 clone 时还没有 cxa）
  const mustMention = [
    { word: 'auth', why: '登录是唯一必需的一步' },
    { word: 'setup', why: '向导是新人第一步' },
    { word: 'play', why: '最主要功能（刷课过任务点）不能漏' },
  ];
  const missing = mustMention.filter(
    (m) => !new RegExp(`(?:\\bcxa\\s+|src[\\\\/]cli\\.mjs\\s+)${m.word}\\b`).test(text),
  );
  results.push({
    ruleId: 'quickstart-content',
    label: 'QUICKSTART 覆盖主线',
    verdict: missing.length ? 'fail' : 'pass',
    detail: missing.length
      ? `少了：${missing.map((m) => `cxa ${m.word}（${m.why}）`).join('；')}`
      : '登录 / 向导 / 刷课三条主线都在',
  });

  return summarizeVerdicts(results);
}

/**
 * SKILL 的硬上限。
 *
 * 为什么要有：SKILL.md 是「模型每次都要读的手册」，不是文档仓库。
 * 435 行时它把模型早知道的通用步骤也写了进去；脱水到 220 行后要防止它长回去。
 * 上限取 300 行 / 9000 字符——当前 220 行留约 36% 余量：既有约束，又不会改一句就红。
 */
export const SKILL_LIMITS = { maxChars: 9000, maxLines: 300 };

/**
 * Skill 长度门。三态：
 *   pass = 在限内 / fail = 超限 / **skip = 读不到（判不了，不冒充通过）**。
 */
export function auditSkillSize(docs) {
  const skill = (docs || []).find((d) => d.file === 'dsh/skills/cxstudy/SKILL.md');
  if (!skill) {
    return summarizeVerdicts([
      {
        ruleId: 'skill-size',
        label: 'SKILL 够短',
        verdict: 'skip',
        detail: 'AUDIT_DOC_FILES 里没读到 SKILL.md——判不了（不是通过）',
      },
    ]);
  }

  const text = String(skill.text || '');
  const chars = text.length;
  const lines = text.split('\n').length;
  const tooLong = [];
  if (chars > SKILL_LIMITS.maxChars) tooLong.push(`${chars} 字符 > ${SKILL_LIMITS.maxChars}`);
  if (lines > SKILL_LIMITS.maxLines) tooLong.push(`${lines} 行 > ${SKILL_LIMITS.maxLines}`);

  return summarizeVerdicts([
    {
      ruleId: 'skill-size',
      label: 'SKILL 够短',
      verdict: tooLong.length ? 'fail' : 'pass',
      detail: tooLong.length
        ? `手册膨胀了：${tooLong.join('，')}——先删「模型早知道的通用步骤」，只留它不知道的（私有边界 / 实测结论 / 坑）`
        : `${lines} 行 / ${chars} 字符（上限 ${SKILL_LIMITS.maxLines} / ${SKILL_LIMITS.maxChars}）`,
    },
  ]);
}

/* ------------------------------------------------------------------ */
/* 汇总                                                                */
/* ------------------------------------------------------------------ */

function summarizeVerdicts(results) {
  const pass = results.filter((r) => r.verdict === 'pass').length;
  const fail = results.filter((r) => r.verdict === 'fail').length;
  const skip = results.filter((r) => r.verdict === 'skip').length;
  return { results, pass, fail, skip };
}

/**
 * 把三类审计合起来跑，返回统一结构。
 *
 * @param {Object} input
 * @param {Array<{file:string,text:string}>} input.docs
 * @param {Object} input.manifest
 * @param {string[]} input.cliCases
 * @param {string[]} input.mcpTools
 * @param {Object} input.actual    {cliCommands, mcpTools, unitTests, selftestItems}
 */
export function auditAll(input) {
  const { docs = [], manifest = null, cliCases = [], mcpTools = [], actual = {}, pkgVersion = null } = input || {};

  const groups = [
    { name: '数字一致性', ...auditNumbers(docs, actual) },
    { name: '清单一致性', ...auditManifest(manifest, cliCases, mcpTools) },
    { name: 'Skill 覆盖', ...auditSkillCoverage(docs, manifest) },
    { name: '版本一致性', ...auditVersions(manifest, pkgVersion) },
    { name: '过时结论', ...auditStaleClaims(docs) },
    { name: '入口文档', ...auditEntryDocs(docs) },
    { name: 'Skill 长度', ...auditSkillSize(docs) },
  ];

  const total = groups.reduce(
    (acc, g) => ({
      pass: acc.pass + g.pass,
      fail: acc.fail + g.fail,
      skip: acc.skip + g.skip,
    }),
    { pass: 0, fail: 0, skip: 0 },
  );

  return { groups, ...total };
}

/**
 * 把审计结果渲染成人读的 Markdown。
 *
 * `skip` 单独列出、不算通过 —— 项目约定「判不了要显形，不能降级成绿」。
 */
export function renderAuditReport(audit, opts) {
  const title = (opts && opts.title) || '交付面审计';
  const lines = [`# ${title}`, ''];

  lines.push(`**通过 ${audit.pass} · 失败 ${audit.fail} · 跳过 ${audit.skip}**`);
  lines.push('');
  if (audit.fail > 0) {
    lines.push('> ⚠️ 有失败项。**跳过的项不算通过**，它们只是当前判不了。');
    lines.push('');
  } else if (audit.skip > 0) {
    // 纯 skip 的情况也要说明，否则看报告的人会以为 skip 是绿
    lines.push('> **跳过的项不算通过**：它们只是当前判不了（文档没提 / 拿不到实际值）。');
    lines.push('');
  }

  for (const g of audit.groups) {
    lines.push(`## ${g.name}（通过 ${g.pass} / 失败 ${g.fail} / 跳过 ${g.skip}）`);
    lines.push('');
    lines.push('| 判据 | 结果 | 说明 |');
    lines.push('|---|---|---|');
    const mark = { pass: '✓', fail: '✗', skip: '—' };
    for (const r of g.results) {
      const detail = String(r.detail || '').replace(/\|/g, '\\|');
      lines.push(`| ${r.label} | ${mark[r.verdict]} | ${detail} |`);
    }
    lines.push('');
  }

  return lines.join('\n');
}

