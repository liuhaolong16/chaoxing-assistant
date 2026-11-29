/**
 * 学习材料包（handout）：把课件正文 + 题目 + 给 AI 的指令，组装成一份
 * **用户自己的 AI 客户端能直接吃**的 Markdown。
 *
 * 为什么不做「内置 AI 问答」：用户用的是豆包 / DeepSeek / ChatGPT 这类现成客户端，
 * 项目不该替他们配 key、也不该替他们选模型。
 * 项目该做的是**把材料整理干净 + 写清让 AI 怎么答**——用户复制粘贴即可。
 */
import { buildDigest } from './digest.mjs';

const TYPE_LABEL = { choice: '选择', tf: '判断', calc: '计算', qa: '问答' };

/**
 * @param {{course?:string, files:Array<{name:string,text:string}>, maxChars?:number}} opts
 * @returns {string} 一份可直接粘给 AI 的 Markdown
 */
export function buildHandout({ course = '', files = [], maxChars = 60000 } = {}) {
  const d = buildDigest({ files, course });
  const out = [];
  const t = (s = '') => out.push(s);

  t(`# ${course || d.course || '学习材料'} · 给 AI 的材料包`);
  t();
  t('> 这是「材料 + 指令」，**不含 AI 本身**。把下面的指令和正文一起复制到你的 AI 客户端');
  t('> （豆包 / DeepSeek / ChatGPT 都行），就能问这门课。');
  t();
  t('## 给 AI 的指令（先把这段复制过去）');
  t();
  t('```text');
  t('你是我的学习助手。下面是我这门课的课件正文和题目。请：');
  t('1. 先按章列出知识框架；');
  t('2. 每章给 3 个「最可能考」的要点，并指出依据在正文哪一段；');
  t('3. 题目只讲解法和考点，不要编造答案；给答案时，答案必须来自正文；');
  t('4. 正文里没有依据的，直接说「材料里没写」，不要猜。');
  t('```');
  t();
  t(`## 一、规模（${d.stats.files} 份课件 / ${d.totalPages} 页 / ${d.stats.questions} 道题）`);
  t();
  t('| 课件 | 页数 | 章节数 |');
  t('|---|---|---|');
  for (const ft of d.pageTally) t(`| ${ft.file} | ${ft.pages} | ${ft.chapters.length} |`);
  t();
  t('## 二、课件正文');
  t();
  let budget = maxChars;
  let truncated = false;
  for (const f of files) {
    if (budget <= 0) {
      truncated = true;
      break;
    }
    const body = f.text.slice(0, budget);
    // 这个文件本身就被截了——截断必须明说，不能静默丢后半段
    if (body.length < f.text.length) truncated = true;
    t(`### ${f.name}`);
    t();
    t('```text');
    t(body);
    t('```');
    t();
    budget -= body.length;
  }
  if (truncated) t('> （正文超长已截断；要全量请分文件喂，或调大 `--max-chars`）');
  t(`## 三、题目（共 ${d.stats.questions} 道）`);
  t();
  for (const q of d.questions) {
    t(`### [${TYPE_LABEL[q.type] || q.type}] ${q.stem}`);
    if (q.options && q.options.length) t(q.options.map((o) => `${o.k}）${o.t}`).join('　'));
    t(`答案：${q.answer || '（课件未给）'}　（第 ${q.page} 页）`);
    t();
  }
  t('## 四、材料边界（回答时请遵守）');
  t();
  t('- 本材料来自课件正文，**可能缺页/缺章**；缺的部分不要编。');
  for (const g of d.gaps) t(`- ${g.file}：${g.why}`);
  return out.join('\n');
}
