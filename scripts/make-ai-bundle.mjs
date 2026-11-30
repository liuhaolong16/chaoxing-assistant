/**
 * 把「给 AI 读」的几份文件拼成**一个自包含单文件**，方便直接丢给豆包/千问/任意聊天 AI。
 *
 * 为什么拼而不是手写一份新的：
 *   手写等于造第四份重复文档，源一改就漂移。
 *   这里只做**纯拼接**（SKILL.md + AGENT-CONTRACT.md），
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

\`\`\`bash
# 有 npm：
npm i -g cxstudy-toolkit

# 没有 npm / 在国内拉不下来：用离线包
#   解压后双击 install.cmd，或 bash install.sh

# 装完第一件事（90% 的问题都是登录态）：
cxa setup          # 向导：环境 → 登录 → 验证
cxa auth status    # 任何时候异常，先跑这条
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

const footer = `

---

# 附 · 数字口径（不要编）

| 指标 | 值 |
|---|---|
| CLI 命令 | ${cliCount} |
| MCP 工具 | ${mcpCount} |
| 单测 | 见仓库 \`npm test\` 实跑输出（不要在对话里报具体条数，除非刚跑过） |

**这份文件由 \`scripts/make-ai-bundle.mjs\` 从 \`dsh/skills/cxstudy/SKILL.md\` 与 \`AGENT-CONTRACT.md\` 拼接生成**，
不手改；源文件更新后重跑脚本即可。
`;

const body = [
  header.trimEnd(),
  stripFrontMatter(read('dsh/skills/cxstudy/SKILL.md')).trim(),
  contractIntro.trim(),
  read('AGENT-CONTRACT.md').trim(),
  footer.trim(),
].join('\n\n');

fs.mkdirSync(OUT, { recursive: true });
const outFile = path.join(OUT, '给AI的-cxstudy-说明书.md');
fs.writeFileSync(outFile, `${body}\n`, 'utf8');

console.log(`已生成：${outFile}`);
console.log(`  ${body.length} 字符 / ${body.split('\n').length} 行`);
console.log(`  拼了：SKILL.md（${read('dsh/skills/cxstudy/SKILL.md').length} 字）+ AGENT-CONTRACT.md（${read('AGENT-CONTRACT.md').length} 字）`);
