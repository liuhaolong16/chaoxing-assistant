/**
 * 把「给 AI 读」的几份文件拼成**一个自包含单文件**，方便直接丢给豆包/千问/任意聊天 AI。
 *
 * 为什么拼而不是手写一份新的：
 *   手写等于造第四份重复文档，源一改就漂移。
 *   这里只做**纯拼接**（SKILL.md + AGENT-CONTRACT.md + ERROR-SOLUTIONS.md），
 *   所以内容永远和仓库里的真源一致，不需要额外维护。
 *
 * 产物放 dist/（已 gitignore）——它是**交付物**，不是仓库文档，不参与数字一致性门。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** 项目根——从脚本自身位置算，不写死本机路径（写死会在别人机器上直接崩） */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'dist');

const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const pkg = JSON.parse(read('package.json'));
const manifest = JSON.parse(read('manifest.json'));

const cliCount = manifest.capabilities.filter((c) => c.cli).length;
const mcpCount = manifest.capabilities.filter((c) => c.mcp).length;

/** SKILL.md 去掉 YAML front-matter（那是给技能加载器看的，聊天 AI 不需要） */
function stripFrontMatter(md) {
  if (!md.startsWith('---')) return md;
  const end = md.indexOf('\n---', 3);
  return end >= 0 ? md.slice(end + 4).replace(/^\s+/, '') : md;
}

const header = `# 超星学习通小助手 · 给 AI 的完整说明书

> 这是一份**自包含**文件：读它就够了，不需要再找别的文件。
> 项目：\`cxstudy-toolkit\` v${pkg.version} · 命令行 \`cxa\` · ${cliCount} 条命令 / ${mcpCount} 个 MCP 工具 · 零第三方依赖 · Node ≥ 22
> 仓库：${pkg.repository?.url?.replace(/^git\+|\.git$/g, '') || 'https://github.com/liuhaolong16/chaoxing-assistant'}

## 你要先搞清楚的一件事

这个工具是**跑在用户电脑上的命令行程序**，不是一个网页服务。

所以：

- **如果你（AI）能执行命令**（比如豆包"工作任务"连着用户电脑、或用本机的 DSH/Claude Code/Codex）→
  你可以用下方所有 \`cxa\` 命令**直接干活**。优先加 \`--json\`，拿结构化结果。
- **如果你只能聊天**（手机 App / 网页对话）→
  **你不能替他执行**。此时你的角色是：把对应用户需求的那条命令**原样给他**，让他自己粘贴运行。
  不要假装你跑了，不要说"我已经帮你查到了"。

## 装（一次性）

### 0. 先判断你在哪台机器

- 你能看到用户解压出来的包目录（例如 \`D:\\...\\chaoxing-assistant-${pkg.version}\`）→ 在用户本机，继续。
- 你只拿到聊天里的附件、看不到本机磁盘 → 你在云电脑/沙箱，**停**。
  先让用户在工作任务 → 云电脑 → 添加本地电脑，切到本机，再解压、再跑。
- 不要在云电脑里装：那里没有用户的 Chrome 登录态，浏览器动作会被拒绝。

解压后先跑下面这条（还没装 \`cxa\` 也能跑，用来判定本机环境）：

\`\`\`bash
node src\\cli.mjs doctor
\`\`\`

### 1. 装（不要用 npm registry 的旧版）

**不要运行 \`npm i -g cxstudy-toolkit\`**：registry 当前是 **0.13.0**，不是本包版本。
用下面任一条：

\`\`\`bash
# Windows：解压后双击 install.cmd（会先跑 check-env.cmd）
# 或在本目录装：
npm i -g .

# 零安装（推荐先试，不改全局 PATH）：
node src\\cli.mjs --version
node src\\cli.mjs auth login
node src\\cli.mjs courses
\`\`\`

装完核版本：\`cxa --version\` 必须等于本文件顶部版本；不等就是装到旧包，**停**。

### 2. 装完第一件事

\`\`\`bash
cxa setup          # 向导：环境 → 登录 → 验证
cxa auth status    # 90% 的「没数据」是登录态过期
cxa check          # 5 道判据门，红项带证据
\`\`\`

**注意**：需要 Node.js ≥ 22。\`cxa\` 与旧别名 \`cxstudy\` 等价。

---

# 第一部分 · 技能说明（什么该用、什么不该用、怎么选、坏了怎么查）

`;

const contractIntro = `

---

# 第二部分 · 契约（边界 / 决策树 / 五个坑 / 数字口径）

`;

const errorsIntro = `

---

# 第三部分 · 错误解决方案库（按症状查 + 历史坑档案）

> 遇到报错先在这里按“现象”找；找不到再看第一部分的「坏了怎么查」。
> **skip 不是通过，count:0 不等于没有，HTTP 200 不等于成功。**

`;

const footer = `

---

# 附 · 数字口径（不要编）

| 指标 | 值 |
|---|---|
| CLI 命令 | ${cliCount} |
| MCP 工具 | ${mcpCount} |
| 单测 | 见仓库 \`npm test\` 实跑输出（不要在对话里报具体条数，除非刚跑过） |

**这份文件由 \`scripts/make-ai-bundle.mjs\` 从 \`dsh/skills/cxstudy/SKILL.md\`、\`AGENT-CONTRACT.md\` 与 \`docs/ERROR-SOLUTIONS.md\` 拼接生成**，
不手改；源文件更新后重跑脚本即可。
`;

const body = [
  header.trimEnd(),
  stripFrontMatter(read('dsh/skills/cxstudy/SKILL.md')).trim(),
  contractIntro.trim(),
  read('AGENT-CONTRACT.md').trim(),
  errorsIntro.trim(),
  // 说明书是单文件，去掉相对链接（否则 dist 里的 md 会被文档断链门判红）
  read('docs/ERROR-SOLUTIONS.md')
    .replace(/\[([^\]]+)\]\(([^)]+\.md)(#[^)]*)?\)/g, '$1（仓库 $2）')
    .trim(),
  footer.trim(),
].join('\n\n');

fs.mkdirSync(OUT, { recursive: true });
const outFile = path.join(OUT, '给AI的-cxstudy-说明书.md');
fs.writeFileSync(outFile, `${body}\n`, 'utf8');

console.log(`已生成：${outFile}`);
console.log(`  ${body.length} 字符 / ${body.split('\n').length} 行`);
console.log(`  拼了：SKILL.md（${read('dsh/skills/cxstudy/SKILL.md').length} 字）+ AGENT-CONTRACT.md（${read('AGENT-CONTRACT.md').length} 字）+ ERROR-SOLUTIONS.md（${read('docs/ERROR-SOLUTIONS.md').length} 字）`);
