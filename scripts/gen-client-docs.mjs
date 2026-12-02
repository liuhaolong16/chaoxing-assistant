#!/usr/bin/env node
/**
 * 从 `src/mcp-config.mjs` **生成**每个 AI 客户端的接入文档（docs/AI-CLIENTS/*.md）。
 *
 * 为什么生成而不是手写：配置片段里最容易漂的就是字段名与路径。手写的文档在
 * `cxa mcp-config` 改了之后不会跟着变，用户照着贴就不生效 —— 而这种错「看起来"很像对的」，
 * 极难发现。这里让文档与代码同源，并加 `--check`：不一致就红。
 *
 * 另一条硬要求：**生成的文档不许出现本机绝对路径**。
 * 路径一旦写死，文档就只在这台机器上成立（用户照抄会指向不存在的目录）。
 * 所以这里先把 node 与仓库路径换成占位符，再**断言**全文不含盘符路径；
 * 断言失败直接退出，不写盘。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { CLIENTS, buildMcpConfig } from '../src/mcp-config.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = path.join(ROOT, 'docs', 'AI-CLIENTS');
const CHECK = process.argv.includes('--check');

const NODE_PLACEHOLDER = 'node';
const REPO_PLACEHOLDER = '<安装目录>';

/** 把本机路径换成占位符（递归，字符串与数组都下沉）。 */
function sanitize(value) {
  if (typeof value === 'string') {
    let s = value;
    if (s === process.execPath || /[\\/]node(\.exe)?$/i.test(s)) s = NODE_PLACEHOLDER;
    s = s.split(ROOT).join(REPO_PLACEHOLDER);
    s = s.split(ROOT.replace(/\\/g, '/')).join(REPO_PLACEHOLDER);
    // 路径占位符后面统一用正斜杠：Windows 的 Node 也认 `/`，
    // 而反斜杠贴到 macOS/Linux 的配置里就是错的 —— 文档必须两端都能用。
    if (s.includes(REPO_PLACEHOLDER)) s = s.replace(/\\/g, '/');
    return s;
  }
  if (Array.isArray(value)) return value.map(sanitize);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = sanitize(v);
    return out;
  }
  return value;
}

/**
 * 绝对路径残留检测：盘符路径、/Users/、/home/ 都算绑死本机。
 *
 * **`%APPDATA%` / `%LOCALAPPDATA%` 不算** —— 它们是 Windows 的环境变量占位符，
 * 恰恰是「可移植写法」本身。第一版把它们也禁了，结果 claude-desktop 的
 * 「配置放在 %APPDATA%\Claude\…」被判成违规 —— 判据把正确写法判成错，是判据错了。
 */
const ABS_PATH = /(?:[A-Za-z]:\\|\/Users\/|\/home\/|\/root\/)/;

const CHECKLIST = [
  '把上面的 JSON 按你的客户端要求保存（位置见「配置文件」一节）',
  '**完全退出**客户端再重开 —— 大多数客户端只在启动时读配置，改完不重启等于没改',
  '问它一句「用 cx_status 看一下我的登录态」；能调出工具名就说明接上了',
  '调不动时先跑 `node <安装目录>/mcp/server.mjs` —— 它立刻退出并打印用法，说明进程能起来',
];

const TROUBLES = [
  ['客户端里看不到工具', '配置没被读到（路径不对/没重启），或客户端版本不支持 MCP'],
  ['工具在但一调就失败', '多半是登录态没了：先跑 `cxa auth status`，再跑 `cxa setup`'],
  ['提示找不到 node', '客户端可能用了精简 PATH：把 `command` 改成 node 的绝对路径'],
  ['Windows 下路径带空格', 'JSON 里用正斜杠或双反斜杠；不要用 `shell: true` 拼命令'],
];

function renderClient(c) {
  const built = buildMcpConfig(c.id, {});
  const config = sanitize(built.config);
  const json = JSON.stringify(config, null, 2);

  const lines = [];
  lines.push(`# ${c.label}`);
  lines.push('');
  lines.push(`> 由 \`scripts/gen-client-docs.mjs\` 从 \`src/mcp-config.mjs\` 生成，**不要手改**。`);
  lines.push(`> 改了配置形状就重新生成：\`node scripts/gen-client-docs.mjs\``);
  lines.push('');
  lines.push(`- 客户端 id：\`${c.id}\``);
  lines.push(`- 配置形状：\`${c.shape}\``);
  lines.push(`- 配置文件：${c.file}`);
  lines.push(`- 位置：${c.where}`);
  lines.push('');
  lines.push('## 配置片段');
  lines.push('');
  lines.push('```json');
  lines.push(json);
  lines.push('```');
  lines.push('');
  if (built.note) {
    lines.push(`> ${built.note}`);
    lines.push('');
  }
  lines.push('## 怎么验证');
  lines.push('');
  for (const s of CHECKLIST) lines.push(`- ${s}`);
  lines.push('');
  lines.push('## 接上了但用不对？');
  lines.push('');
  lines.push('| 现象 | 多半是 |');
  lines.push('|---|---|');
  for (const [a, b] of TROUBLES) lines.push(`| ${a} | ${b} |`);
  lines.push('');
  // 「这个客户端压根不支持 MCP」时的退路。与 `cxa ai-card` 同源：这里只给入口，不抄全文——
  // 抄一份就会随安装位置漂移（本仓已经因为「文档写死本机路径」踩过坑）。
  lines.push('## 这个客户端不支持 MCP？');
  lines.push('');
  lines.push('跑 `cxa ai-card`（或点启动器里的「复制给 AI 的一段话」），把打印出的整段中文');
  lines.push('粘进它的聊天框。那段话里有本机路径、版本、能问什么，以及「它连不上时会明说」的约定。');
  lines.push('');
  lines.push('## 这个客户端适合干什么');
  lines.push('');
  lines.push(whatFor(c.id));
  lines.push('');
  return lines.join('\n');
}

function whatFor(id) {
  switch (id) {
    case 'doubao':
      return [
        '豆包的强项不是 MCP，而是**远程操控你的电脑**（云电脑 → 添加本地电脑）。',
        '所以对它别配 MCP，直接让它在那台电脑上跑命令：',
        '',
        '```',
        'cxa today --json      # 今天有什么课、什么作业',
        'cxa plan --days 7     # 未来一周',
        '```',
        '',
        '它自己会读输出、自己决定下一步 —— 这就是「用户 AI 的主观能动性」：',
        '我们只提供**带 --json 的确定性命令**，不替它编排流程。',
      ].join('\n');
    case 'workbuddy':
    case 'qwen':
      return [
        '这类客户端的 MCP 字段名各家不同，所以这里只给**通用 stdio 描述符**',
        '（`command` + `args`），你按界面上的字段一一对应填进去即可。',
        '',
        '如果它支持「导入 JSON」，直接把上面的片段贴进去更快。',
      ].join('\n');
    default:
      return [
        '支持完整 MCP，是首选接入方式：29 个工具都能直接调，',
        '不用记命令、不用看 `--help`。',
      ].join('\n');
  }
}

function renderIndex() {
  const lines = [];
  lines.push('# 接入你的 AI（客户端清单）');
  lines.push('');
  lines.push('> 由 `scripts/gen-client-docs.mjs` 生成，**不要手改**。');
  lines.push('');
  lines.push('三种接法，按你的客户端选：');
  lines.push('');
  lines.push('| 接法 | 适合 | 怎么做 |');
  lines.push('|---|---|---|');
  lines.push('| **MCP**（首选） | Claude Desktop / Cursor / VS Code | 贴配置 → 重启 → 直接对话 |');
  lines.push('| **通用 stdio** | WorkBuddy / 千问 / 任意支持 MCP 的客户端 | 填 command + args |');
  lines.push('| **远程操控本机** | 豆包 | 让它在你电脑上跑 `cxa ... --json` |');
  lines.push('');
  lines.push('## 客户端一览');
  lines.push('');
  lines.push('| 客户端 | id | 形状 | 文档 |');
  lines.push('|---|---|---|---|');
  for (const c of CLIENTS) {
    lines.push(`| ${c.label} | \`${c.id}\` | \`${c.shape}\` | [${c.id}.md](${c.id}.md) |`);
  }
  lines.push('');
  lines.push('一条命令拿到上面任何一个的配置：');
  lines.push('');
  lines.push('```bash');
  lines.push('cxa mcp-config --client claude-desktop     # 打印 JSON');
  lines.push('cxa mcp-config --all                       # 看全部客户端状态');
  lines.push('```');
  lines.push('');
  return lines.join('\n');
}

function main() {
  const files = new Map();
  files.set(path.join(OUT_DIR, 'README.md'), renderIndex());
  for (const c of CLIENTS) files.set(path.join(OUT_DIR, `${c.id}.md`), renderClient(c));

  // 先自检：生成的正文里不许有本机绝对路径
  for (const [file, text] of files) {
    const m = text.match(ABS_PATH);
    if (m) {
      console.error(`✗ 生成的文档含本机绝对路径（${m[0]}）：${path.relative(ROOT, file)}`);
      console.error('  文档一旦绑死本机路径，别人照抄就会指向不存在的目录。请检查 sanitize()。');
      process.exit(1);
    }
  }

  const drift = [];
  for (const [file, text] of files) {
    const old = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
    if (old !== text) drift.push({ file, isNew: old === null });
  }

  /**
   * 第二层：把文档里的 JSON 块**按它声称的形状真的校验一遍**。
   *
   * 它能抓的是「文档被贴坏 / JSON 块缺字段 / 中间被截断」这类问题。
   * **它抓不到「形状本身选错了」**——因为形状声明就写在代码里，代码与文档可以错成一样。
   * 那一类由 `test/mcp-config-shape.test.mjs` 管：那里写的是各客户端**官方文档**规定的形状
   * （外部期望），代码一旦改错就红。两层各管一段，别指望一个门包打天下。
   */
  function shapeProblems(client, text) {
    const errs = [];
    const m = text.match(/```json\n([\s\S]*?)```/);
    if (!m) return [`${client.id}：文档里没有 json 配置块`];
    let json;
    try {
      json = JSON.parse(m[1]);
    } catch (e) {
      return [`${client.id}：json 配置块解析失败（${e.message}）`];
    }
    const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

    if (client.shape === 'servers') {
      if (!has(json, 'servers')) errs.push(`${client.id}：形状应是 servers，但顶层没有 servers 键`);
      else {
        const entry = Object.values(json.servers)[0] || {};
        if (entry.type !== 'stdio') errs.push(`${client.id}：servers 里每项必须带 type:"stdio"（实际 ${JSON.stringify(entry.type)}）`);
        if (typeof entry.command !== 'string' || !entry.command) errs.push(`${client.id}：servers 项缺 command`);
        if (!Array.isArray(entry.args)) errs.push(`${client.id}：servers 项缺 args 数组`);
      }
      if (has(json, 'mcpServers')) errs.push(`${client.id}：不该出现 mcpServers（那是别的客户端的形状）`);
    } else if (client.shape === 'mcpServers') {
      if (!has(json, 'mcpServers')) errs.push(`${client.id}：形状应是 mcpServers，但顶层没有该键`);
      else {
        const entry = Object.values(json.mcpServers)[0] || {};
        if (typeof entry.command !== 'string' || !entry.command) errs.push(`${client.id}：mcpServers 项缺 command`);
        if (!Array.isArray(entry.args)) errs.push(`${client.id}：mcpServers 项缺 args 数组`);
      }
      if (has(json, 'servers')) errs.push(`${client.id}：不该出现 servers（那是 VS Code 的形状）`);
    } else if (client.shape === 'stdio') {
      if (typeof json.command !== 'string' || !json.command) errs.push(`${client.id}：stdio 描述符缺 command`);
      if (!Array.isArray(json.args)) errs.push(`${client.id}：stdio 描述符缺 args 数组`);
    } else {
      errs.push(`${client.id}：未知形状 ${client.shape}`);
    }
    return errs;
  }
  const shapeAll = [];
  for (const c of CLIENTS) {
    const text = files.get(path.join(OUT_DIR, `${c.id}.md`)) || '';
    shapeAll.push(...shapeProblems(c, text));
  }

  if (CHECK && shapeAll.length) {
    console.log(`✗ 客户端文档的配置形状不对 ${shapeAll.length} 处：`);
    for (const e of shapeAll) console.log(`  ${e}`);
    console.log('\n  这类错不会被「生成物与磁盘一致」发现 —— 两边错的是一样的。');
    process.exit(1);
  }

  if (CHECK) {
    if (drift.length) {
      console.log(`✗ 客户端文档与代码不一致 ${drift.length} 处：`);
      for (const d of drift) console.log(`  ${d.isNew ? '缺文件' : '内容不同'}：${path.relative(ROOT, d.file)}`);
      console.log('\n  改完 src/mcp-config.mjs 后重跑：node scripts/gen-client-docs.mjs');
      process.exit(1);
    }
    console.log(`✓ 客户端文档与代码一致（${files.size} 份，无本机路径）`);
    return;
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });
  for (const [file, text] of files) fs.writeFileSync(file, text, 'utf8');
  console.log(`✓ 生成 ${files.size} 份客户端文档 → docs/AI-CLIENTS/`);
  for (const d of drift) console.log(`  ${d.isNew ? '新建' : '更新'}：${path.relative(ROOT, d.file)}`);
}

main();
