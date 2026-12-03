#!/usr/bin/env node
/**
 * 打离线包 —— 给「没有加速工具、拉不下 GitHub」的人用。
 *
 * ## 为什么需要这个
 *
 * 这个项目零依赖，理论上「有 Node 就能跑」。但前提是**你已经拿到代码**。
 * 在国内没有加速工具的情况下，`git clone github.com/...` 可能超时、
 * 可能只拉到一半、也可能整个域名不通。
 *
 * 所以必须有一个**单文件**的交付物：一个 zip，解压即用。
 *
 * ## 包里有什么
 *
 * 全部源码（不含 .git、node_modules、任何凭据），
 * 外加一份 `README-FIRST.txt` —— 解压后第一眼该看什么。
 *
 * ## 包里绝对不能有什么
 *
 * 这一条比"包含什么"更重要：
 * - 登录 cookie 文件 / Cookie 快照数据库 / AES 密钥文件 —— 都是凭据
 * - 播放记录 / 使用记录 —— 个人使用轨迹
 * - 推送配置 —— 可能含 webhook key
 * - `.git/` —— 会带上完整历史，体积大且可能含历史误提交
 *
 * （这里刻意不写具体文件名：`scripts/scan-secrets.mjs` 会扫到注释里的
 *  凭据文件名并报警。它没法区分"注释举例"和"真泄漏"，所以只能我们让步。）
 *
 * **打好包之后会再扫一遍**，确认一个敏感文件都没进去。
 * 这不是"我记得排除了"，是**代码检查**。
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

import { writeZip, readZipEntries } from './lib/zip-write.mjs';

// ⚠️ 不能用 new URL(import.meta.url).pathname —— 它会把空格编码成 %20，
// 这个仓库路径里就有空格（作者的目录名带空格），会直接 ENOENT。
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** 目录里永远不打包的东西 */
const EXCLUDE_DIRS = new Set([
  '.git',
  'node_modules',
  // 产物自身：不排除会导致「上次的 zip 被包进这次的 zip」，并且删掉后复制会 ENOENT
  'dist',
  '_stage',
  '_rollback',
  // AIGC / 预览 / 摘录等工具产物
  '.aigc-tmp',
  '.preview',
  'exports',
  // 运行时目录（问题是本地状态，不是源码）
  '.cxstudy-tmp',
  '.cxstudy-questions',
  '.quiz-shot-verify',
  '.captcha-tmp',
  '.aigc-blockman',
  '.deai-backup',
]);

/** 文件名永远不打包（凭据 / 个人记录 / 运行期状态 / git 指针） */
const EXCLUDE_FILES = [
  /^cookies\.json$/i,
  /^notify\.json$/i,
  /^aes\.key\.b64$/i,
  /\.snapshot\.db$/i,
  /^played-.*\.json$/i,
  /^usage\.jsonl(\.\d+)?$/i,
  /^autoplay\.(err\.)?log$/i,
  /\.log$/i,
  /^\.env/i,
  // `git worktree` 的根上是一个 **文件** `.git`（内容是 `gitdir: D:/作者机器/...`），不是目录。
  // 旧规则只排 `.git/`，于是作者本机路径被打进公开发布物，而「敏感文件」自检仍报「零敏感文件」
  // —— 2026-12-02 第四次评审的 P0。
  /^\.git$/i,
  /^\.gitignore$/i,
  /^\.gitattributes$/i,
];

/** 相对的排除路径（前缀匹配） */
const EXCLUDE_PATHS = ['src/browser/profile', 'profiles', '.vscode', '.idea'];

/**
 * 只给作者/交接用的内部文档，**一律不进包**。
 * 为什么单列：它们里面有本机路径、账号说明、内部交接内容（第五位评审 P0 就是这么漏出去的），
 * 而且对用户没有任何用处 —— 用户要的是 README / 新手三步 / CLIENTS 卡片这几类。
 */
const INTERNAL_ONLY_PATHS = [
  // 内部交接文档：正文里写了作者本机的工作区名，进包会被「作者环境」扫描拦下（2026-12-03）
  'docs/HANDOFF-0.24.1.md',
  // 纯内部记录：没人链接、对用户无用、正文里有作者环境 → 不进包
  'docs/HANDOFF.md',
  'dsh/HANDOFF.md',
  'docs/DELIVERY-2026-12-01.md',
  'docs/WORKID-ENTRY.md',
  // 注意：docs/ 索引里被链接的那些（LIVE-COVERAGE / STUDENT-NEEDS / TOOLCHAIN / RUNTIME-DIR /
  // REMIND-DELIVERY / ROADMAP / CHANGELOG-ARCHIVE）**不能排除** —— 排了就是死链，
  // 它们的正文已改成中性占位（<项目目录> / <临时目录>）。
];

/**
 * 正文内容扫描：这些字串出现在**任何进包文件的正文里**就说明带上了作者环境。
 * 只按文件名排除是不够的 —— 这条就是上一轮 P0 的教训。
 */
const CONTENT_MARKERS = [
  { re: new RegExp('deep ' + 'seek' + '工作区'), what: '作者工作区名' },
  { re: new RegExp('_pro' + 'be[\\\\/]'), what: '作者探测目录' },
  { re: /D:[\\/]DeepSeek[\\/]_tmp/, what: '作者临时目录' },
  { re: new RegExp('keyr' + 'ing 有效'), what: '作者账号/凭据状态' },
];

/** 这些文件里出现上面那些字串是**正当的**（它们就是检测器本身） */
const MARKER_SCANNER_ALLOWLIST = new Set([
  'scripts/scan-local-paths.mjs',
  'scripts/make-offline-zip.mjs',
  'scripts/fresh-install-test.mjs',
  'scripts/probe-chapter-fields.mjs',
  'scripts/find-discuss.mjs',
]);

function shouldSkip(relPath, name, isDir) {
  const posix = relPath.replace(/\\/g, '/');
  if (isDir) {
    if (EXCLUDE_DIRS.has(name)) return true;
    if (EXCLUDE_PATHS.some((p) => posix === p || posix.startsWith(p + '/'))) return true;
    // 任何以 . 开头的目录都当本地状态（.vscode / .idea / .cxstudy-* / .backup 等），
    // 但保留明确需要的（这里目前没有）
    if (name.startsWith('.')) return true;
    return false;
  }
  for (const p of EXCLUDE_PATHS) if (posix.startsWith(p + '/')) return true;
  if (INTERNAL_ONLY_PATHS.includes(posix)) return true;
  // 产物 zip 本身
  if (/^dist\//.test(posix) || posix.startsWith('_stage/')) return true;
  if (/^chaoxing-assistant-.*\.zip$/i.test(name)) return true;
  return EXCLUDE_FILES.some((re) => re.test(name));
}

/** 递归收集要打包的文件（相对路径） */
function collect(dir, base, acc) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    const rel = path.relative(base, abs);
    if (shouldSkip(rel, entry.name, entry.isDirectory())) continue;
    if (entry.isDirectory()) collect(abs, base, acc);
    else acc.push(rel);
  }
  return acc;
}

/** 打包前先证明「敏感文件一个都没进来」 */
const FORBIDDEN_IN_ZIP = [
  { re: /cookies\.json$/i, what: '登录 cookie' },
  { re: /aes\.key\.b64$/i, what: 'AES 密钥' },
  { re: /\.snapshot\.db$/i, what: 'Cookie 快照' },
  { re: /usage\.jsonl/i, what: '使用记录' },
  { re: /notify\.json$/i, what: '推送配置（可能含 webhook）' },
  { re: /^played-.*\.json$/i, what: '播放记录' },
  // 两种形态都要拦：`.git/` 是普通 clone 的目录；**单个 `.git` 文件**是 worktree 的指针，
  // 内容就是 `gitdir: D:/作者机器/...`（本机实测就是这样漏出去的）。
  { re: /(^|\/)\.git(\/|$)/i, what: 'git 历史或 worktree 指针' },
  { re: /(^|\/)\.gitignore$/i, what: 'git 忽略规则（暴露本机路径线索）' },
  { re: /(^|\/)\.gitattributes$/i, what: 'git 属性（同上）' },
];

function main() {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const files = collect(ROOT, ROOT, []).sort();

  console.log(`=== 打包前扫描 ===`);
  console.log(`  根目录：${ROOT}`);
  console.log(`  版本：${pkg.version}`);
  console.log(`  文件数：${files.length}`);

  // 1. 敏感文件自检（在打包之前就查，不要打完再说）
  const violations = [];
  for (const f of files) {
    for (const rule of FORBIDDEN_IN_ZIP) {
      if (rule.re.test(f)) violations.push({ file: f, what: rule.what });
    }
  }
  if (violations.length) {
    console.error(`\n✗ 有敏感文件会进包，拒绝打包：`);
    for (const v of violations) console.error(`    ${v.file}  ← ${v.what}`);
    console.error(`\n  修 scripts/make-offline-zip.mjs 的排除规则后再试。`);
    process.exit(1);
  }
  console.log(`  ✓ 没有敏感文件（检查了 ${FORBIDDEN_IN_ZIP.length} 条规则）`);

  // 1b. **正文内容扫描**：只查文件名不够（上一轮 P0：HANDOFF.md 名字没问题，正文里全是作者路径）。
  const scanExt = /\.(md|mjs|js|json|txt|ya?ml|cmd|ps1|sh|html)$/i;
  const textViolations = [];
  for (const rel of files) {
    const posix = rel.replace(/\\/g, '/');
    if (MARKER_SCANNER_ALLOWLIST.has(posix)) continue;
    if (!scanExt.test(posix)) continue;
    let body;
    try {
      body = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    } catch {
      continue;
    }
    for (const m of CONTENT_MARKERS) {
      if (m.re.test(body)) textViolations.push({ file: posix, what: m.what });
    }
  }
  if (textViolations.length) {
    console.error('');
    console.error('✗ 有 ' + textViolations.length + ' 个文件的**正文里带着作者环境**，拒绝打包：');
    for (const v of textViolations.slice(0, 20)) console.error('    ' + v.file + '  ← ' + v.what);
    console.error('');
    console.error('  修法：① 内部文档 → 加进 INTERNAL_ONLY_PATHS；');
    console.error('        ② 产品文档 → 把本机路径改成 <你的目录> 或环境变量写法。');
    process.exit(1);
  }
  console.log('  ✓ 正文里没有作者环境（扫了 ' + files.length + ' 个文件 / ' + CONTENT_MARKERS.length + ' 类标记）');


  // 2. 生成解压后第一眼看的说明
  const first = `超星学习通小助手 ${pkg.version} · 离线包
========================================

这是一个**源码/CLI 包**，解压后能用命令行；**不含 exe**。
普通 Windows 用户：拿同目录的 \`chaoxing-assistant-${pkg.version}-windows.zip\`（里面是安装器），
或直接拿 \`cxstudy-setup-${pkg.version}.exe\`，双击安装，不需要 Node。

## 第 0 步：先确认你在哪台电脑（30 秒）

双击 \`check-env.cmd\`（环境检查，只读，不会安装、不会改 PATH）。
它会查 Node、Chrome/Edge、磁盘、已装版本，并告诉你下一步。

如果你是用豆包/其他 AI 的「工作任务」打开这个包：

- 能看到你解压出来的这个文件夹（例如 \`D:\\...\\chaoxing-assistant-${pkg.version}\`）= 在本机，继续。
- 只看到聊天窗口里的附件、看不到本机磁盘 = 在云电脑/沙箱，**停**。
  先在工作任务 → 云电脑 → 添加本地电脑，切到本机，再解压、再跑。
- 不要在云电脑里装：那里没有你的 Chrome 登录态，浏览器动作会被拒绝。

Node.js 需要 22 或更高；没有就去 https://nodejs.org/ 装 LTS 版
（国内下载慢可搜"nodejs 镜像"，清华源 https://mirrors.tuna.tsinghua.edu.cn/nodejs-release/ ）。

## 最快跑法（不安装，推荐先试）

双击 \`start.cmd\`，或在本文件夹打开命令行：

    node src\\cli.mjs --version
    node src\\cli.mjs doctor
    node src\\cli.mjs setup

零依赖，不用 npm install，不会改全局 PATH。

**必须在解压出来的包根目录里跑**（能看到 \`src\\cli.mjs\` 的那一层）。在别的目录里跑会报
\`MODULE_NOT_FOUND\`；先 \`cd\` 回包目录再试。

## 要全局命令 cxa 再装

    cd 这个文件夹
    install.cmd          （Windows：先检查环境，再 npm link）
    cxa --version        （必须等于 ${pkg.version}；不等就是装到旧包）

macOS/Linux 用 \`bash install.sh\`。

## 授权（先看）

个人自用免费。对外分发、机构内部部署、商业售卖、SaaS、白标/OEM，必须事先取得作者书面授权，
并展示授权编号和署名声明。读：

- \`LICENSE\` —— 授权条款
- \`COMMERCIAL.md\` —— 授权类型、申请流程、报价原则
- \`NOTICE.md\` —— 版权与第三方说明
- \`COMMERCIAL-LICENSE-TEMPLATE.md\` —— 商业授权书模板

0.23.3 及之前以 MIT 发布的副本继续适用 MIT；MIT 许可证不可撤回。

## 下一步

- 想让它帮你干什么 → 读 README.md
- 想让 AI 帮你操作 → 把 llms.txt 整个粘给 AI，或读 AGENT-CONTRACT.md
- 装不上 / 报错 → **先读 docs/ERROR-SOLUTIONS.md**（按症状查，含迭代以来的真实坑）；装不上另看 docs/INSTALL-WITHOUT-GH.md 的「常见错误」

## 包里还有一份「给 AI 的说明书」

\`给AI的-cxstudy-说明书.md\` —— 如果你要把这个项目交给 AI（豆包 / 千问 / ChatGPT / 任意聊天 AI）去用，
把那份文件**整个上传或粘贴**给它就够了。

它把「每条命令什么时候用」+「能力边界与五个坑」+「错误解决方案库」拼成了一份**自包含**文档，
并专门写清了：AI 能执行命令时要怎么直接干、只能聊天时**不许假装已经查到了**、遇到报错先按症状查。

## 这个包里没有什么

- 你的登录 cookie（要你自己 cxa auth login）
- 任何别人的个人数据
- 使用记录 / 推送配置

## 出问题怎么办

**第一站：\`docs/ERROR-SOLUTIONS.md\`** —— 按“现象”查（装不上 / 登录 / 浏览器 / 进度 / 数据 / 提醒 / 客户端 / MCP），
每条都带“先跑什么、看哪个字段、怎么判”。里面有「历史坑档案」，别人踩过的这里基本都有。

这个包是 ${new Date().toISOString().slice(0, 10)} 从主仓库打的。
如果你是从别人那里拿到的，可能不是最新版。
`;
  // 不落盘：以前写进仓库根目录，跑一次打包就把工作区弄脏（还被 .gitignore 掩盖）。
  // 现在它只作为 zip 里的一条条目存在，见下面 entries。

  // 2b. 顺手生成「给 AI 的说明书」，一起打进包里
  //
  // 不 import 那个脚本（它是顶层执行的），改成 spawn 一次——它自己会写到 dist/。
  // 生成失败不阻断打包：说明书是加分项，不是这个包能不能用的前提。
  const AI_DOC_NAME = '给AI的-cxstudy-说明书.md';
  const aiDocPath = path.join(ROOT, 'dist', AI_DOC_NAME);
  const bundleRes = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'make-ai-bundle.mjs')], {
    encoding: 'utf8',
    timeout: 60_000,
  });
  const haveAiDoc = bundleRes.status === 0 && fs.existsSync(aiDocPath);
  if (haveAiDoc) {
    console.log(`  ✓ 给 AI 的说明书已生成，会打进包里`);
  } else {
    console.warn(`  ⚠ 说明书生成失败（不阻断）：${(bundleRes.stderr || bundleRes.stdout || '').slice(0, 200)}`);
  }

  // 3. 打包 —— 用自写 zip 写入器（scripts/lib/zip-write.mjs）
  //
  // 为什么不再用 Compress-Archive：Windows PowerShell 5.1 会把条目分隔符写成**反斜杠**。
  // 实测 0.16.1 的离线包 268/268 个条目都是 `chaoxing-assistant-0.16.1\docs\API.md` 这种形式，
  // 而 ZIP 规范（APPNOTE 4.4.17.1）要求 `/` —— Linux/macOS 上 unzip 出来是一堆平铺的怪名字文件。
  // 自写写入器还顺带去掉了「先复制到临时目录」这一步：条目名由本脚本决定，结构不会丢。
  // **唯一落点**：直接写进发布目录 `dist/release/<ver>/`。
  // 以前写 `dist/` 根，再由 pack-release 复制一份到发布目录 —— 于是同名两个文件、
  // 谁最后重建谁赢；用户照 SHA256SUMS 校验会算错（第四次评审 P2-4）。
  // 现在只有一份，`verify:all` 里任何重建也不会在根上留下第二份。
  const outDir = path.join(ROOT, 'dist', 'release', pkg.version);
  fs.mkdirSync(outDir, { recursive: true });
  const zipName = `chaoxing-assistant-${pkg.version}-offline.zip`;
  // `--check` 只验证「能不能打出来」，**不碰发布目录里的正式产物**：
  // 它写临时文件、跑完删掉。否则 verify:all 每次都会重写发布包，
  // 而 SHA256SUMS 是 pack-release 写的 —— 用户校验必然对不上（第五位评审 P1，本机实测还会把文件弄丢）。
  const CHECK_ONLY = process.argv.includes('--check');
  const zipPath = CHECK_ONLY
    ? path.join(ROOT, 'dist', `.check-${zipName}`)
    : path.join(outDir, zipName);
  if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath);

  const prefix = `chaoxing-assistant-${pkg.version}`;
  const entries = [
    { name: `${prefix}/README-FIRST.txt`, data: '\uFEFF' + first },
    ...files.map((rel) => ({
      name: `${prefix}/${rel.replace(/\\/g, '/')}`,
      data: fs.readFileSync(path.join(ROOT, rel)),
    })),
  ];
  // 说明书放在包根，跟 README-FIRST.txt 并列——解压第一眼就能看见
  if (haveAiDoc) {
    entries.push({ name: `${prefix}/${AI_DOC_NAME}`, data: fs.readFileSync(aiDocPath) });
  }

  const written = writeZip(zipPath, entries);
  const size = written.bytes;
  console.log(`\n=== 产物 ===`);
  console.log(`  ${zipPath}`);
  console.log(`  ${(size / 1024).toFixed(1)} KB，${written.count} 个条目`);

  // 4. 打完立刻复验：自写读取器读中央目录，不依赖平台的 unzip/Compress-Archive
  console.log(`\n=== 产物复验 ===`);
  const problems = [];
  let listed = [];
  try {
    listed = readZipEntries(zipPath).map((e) => e.name);
  } catch (e) {
    problems.push(`zip 读不回来：${e.message}`);
  }
  if (listed.length !== entries.length) {
    problems.push(`条目数对不上：写出 ${entries.length}，读回 ${listed.length}`);
  }
  const leaked = listed.filter((n) => FORBIDDEN_IN_ZIP.some((rule) => rule.re.test(n)));
  if (leaked.length) problems.push(`混进敏感文件：${leaked.join(', ')}`);
  // 这条是本轮修的核心：分隔符必须是 /
  const backslashed = listed.filter((n) => n.includes('\\'));
  if (backslashed.length) problems.push(`条目名含反斜杠 ${backslashed.length} 个（Linux/macOS 解不开）`);
  const REQUIRED_IN_ZIP = [
    'README-FIRST.txt',
    'install.cmd',
    'install.sh',
    'llms.txt',
    'manifest.json',
    'src/cli.mjs',
    'mcp/server.mjs',
    'dsh/skills/cxstudy/SKILL.md',
    'docs/ERROR-SOLUTIONS.md',
    'LICENSE',
    'COMMERCIAL.md',
    'NOTICE.md',
    'COMMERCIAL-LICENSE-TEMPLATE.md',
    'licenses/NODE-LICENSE.txt',
  ];
  for (const need of REQUIRED_IN_ZIP) {
    if (!listed.includes(`${prefix}/${need}`)) problems.push(`包里缺 ${need}`);
  }
  if (problems.length) {
    console.error(`✗ 产物不合格，已删掉：`);
    for (const p of problems) console.error(`    ${p}`);
    fs.unlinkSync(zipPath);
    process.exit(1);
  }
  console.log(`  ✓ ${listed.length} 个条目，零敏感文件，分隔符全为 /`);

  if (CHECK_ONLY) {
    fs.unlinkSync(zipPath); // 只删临时文件；发布目录里那份原样不动
    console.log(
      JSON.stringify({
        ok: true,
        zip: path.join(outDir, zipName),
        entries: listed.length,
        bytes: size,
        mode: 'check（未写入发布目录）',
      }),
    );
  }

  console.log(`\n下一步：`);
  console.log(`  1. 自己解压试一次能不能跑：node src/cli.mjs --version`);
  console.log(`  2. 传给别人（微信/网盘/邮件都行）`);
  console.log(`  3. 或者传到 GitHub Releases 让别人直接下`);
}

main();
