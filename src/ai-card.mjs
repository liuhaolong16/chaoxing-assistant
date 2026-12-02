/**
 * 「把这段话发给你的 AI」—— 给**AI 小白**的那一步。
 *
 * 为什么需要：项目已经能接进 8 个客户端（`cxa mcp-config --client <id>`），
 * 但那条路要求用户会找配置文件、会粘贴 JSON。一个只会用豆包/千问聊天的人，
 * 卡在「我该给 AI 说什么」这一格上——而这一步本来可以由程序替他写。
 *
 * 产出是一段**可以直接复制粘贴**的中文，里面带真实的本机路径与命令，
 * 以及「它连不上时会明说」的预期管理，免得用户把「没连上」当成「软件坏了」。
 */
import path from 'node:path';
import fs from 'node:fs';

/**
 * @param {{root?:string, cxa?:string, version?:string, installed?:boolean}} opts
 * @returns {{ok:true, text:string, lines:string[]}}
 */
export function buildAiCard(opts = {}) {
  const root = opts.root || process.cwd();
  const pkgPath = path.join(root, 'package.json');
  let version = opts.version || '';
  if (!version) {
    try {
      version = JSON.parse(fs.readFileSync(pkgPath, 'utf8')).version || '';
    } catch {
      version = '';
    }
  }
  const cli = opts.cxa || (opts.installed ? 'cxa' : `node "${path.join(root, 'src', 'cli.mjs')}"`);
  const mcp = `node "${path.join(root, 'mcp', 'server.mjs')}"`;

  const lines = [
    '我在本机装了一个「超星学习通小助手」（命令行工具），请你（AI）通过它帮我处理学习通的事。',
    '',
    `它的位置：${root}`,
    version ? `版本：${version}` : '',
    `怎么调用（在命令行里跑）：${cli}`,
    `如果要接成 MCP 工具：${mcp}`,
    '',
    '你能让我做的（用大白话问我就行，我会去跑对应命令）：',
    '  · 我有哪些课 / 这学期上什么课',
    '  · 某门课还差多少任务点（说课程的名字就行，说简称我也认）',
    '  · 今天有什么课 / 下节课在哪 / 帮我排一下最近的安排',
    '  · 什么时候考试 / 考试安排',
    '  · 这门课的课件、资料在哪，能不能下载',
    '  · 挂后台把这门课的剩余视频过掉（会先告诉我大概多久）',
    '  · 上课提醒 / 作业截止提醒',
    '',
    '几个必须知道的事实（免得你答错）：',
    '  1. 它只用**本机真实 Chrome/Edge** 打开学习通，不开虚机、不在沙箱里跑。',
    '  2. 视频「播了但进度没涨」通常是浏览器扩展没装/没开——扩展负责判断视频是否真的在播。',
    '  3. 有些课在课表里有、但学习通**没有课程空间**（线下课）。这时查不到章节是正常的，',
    '     它会把「课表里有这门课」直接告诉我，不会假装找不到。',
    '  4. 它**连不上时会明说**（比如「会话失效，请先 auth login」），不会假装成功。',
    '     看到这类话，请你把它原话告诉我，不要自己编一个结果。',
    '',
    '不做什么：不代写作业、不在考试中答题、不伪造学习记录。',
  ].filter(Boolean);

  return { ok: true, text: lines.join('\n'), lines };
}
