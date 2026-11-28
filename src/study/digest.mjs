/**
 * 复习手册骨架：把 `_text/*.txt`（课件正文）变成「章节 + 原题 + 密度」的结构化材料。
 *
 * 这个模块**不写手册**——写手册是模型的事。它只做可判定的三件事：
 *   1. 按「【第 N 页】」切页，按「第 N 章」归章；
 *   2. 把老师课件里的题抽出来（真账号实测：pptx 里有 40+ 道真题带答案）；
 *   3. 按题目密度排出复习顺序，**并把抽不出来的部分如实列成缺口**。
 *
 * 三种题型的识别（都来自真实课件，不是编的格式）：
 *   - 选择：`1.题干` + `A) 选项` 若干 + 结尾裸答案行（`A` / `C` / `A`） 或 `答案： D`
 *   - 判断：`10、题干` + `判断题` + `答案：错误`
 *   - 计算：`1、将(215.25)10转换成二进制数` + `答案： (215.25)10=(11010111.01)2`
 *
 * 判不了的就不收：**抽不出选项也没有「答案：」的页，一律不猜**，进 gaps 报出来。
 */

const PAGE_MARK = /^【第\s*(\d+)\s*页】\s*$/;
const CHAPTER_MARK = /^\s*第\s*[一二三四五六七八九十百零\d]+\s*[章节]\s*[^\s]*/;

/** 切成页。没有页标记的 txt（docx 抽出来的）整份算一页。 */
export function splitPages(text) {
  const lines = String(text || '').split(/\r?\n/);
  const pages = [];
  let cur = null;
  for (const line of lines) {
    const m = line.match(PAGE_MARK);
    if (m) {
      if (cur) pages.push(cur);
      cur = { no: Number(m[1]), lines: [] };
      continue;
    }
    if (!cur) cur = { no: 1, lines: [] };
    cur.lines.push(line);
  }
  if (cur) pages.push(cur);
  return pages;
}

// 选项两种写法都要认：`A) 资源共享`（真题练习）与 `A、 可使人生病`（选择题）
const OPT = /^\s*([A-E])\s*[)）.．、]\s*(.+?)\s*$/;
const QSTART = /^\s*(\d{1,3})\s*[.、．]\s*(.*)$/;
const BARE_ANSWER = /^\s*([A-E]{1,6}|正确|错误)\s*$/;
// 「答案：」后面可能什么都没有（计算题把推导写在下一行），所以这里是 `(.*)` 不是 `(.+)`
const EXPLICIT_ANSWER = /^\s*答\s*案\s*[：:]\s*(.*)$/;

/**
 * 从一页里抽题。
 * @returns {Array<{type:'choice'|'tf'|'calc', stem:string, options:Array<{k:string,t:string}>, answer:string, page:number}>}
 */
export function parsePageQuestions(page) {
  const lines = page.lines.map((l) => l.trimEnd()).filter((l) => l.trim() !== '');
  if (!lines.length) return [];

  // 有的页把答案写在题干**前面**（计算题就是这样：答案在上、题目在下），
  // 所以答案必须先整页收集，再与题块配对；不能按块切完再找。
  const explicitAnswers = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(EXPLICIT_ANSWER);
    if (!m) continue;
    // 答案可能跨行（计算题就是：答案在上、推导式缩进在下面）
    const parts = [m[1].trim()];
    let j = i + 1;
    while (j < lines.length && parts.length < 5) {
      const next = lines[j];
      if (QSTART.test(next) || EXPLICIT_ANSWER.test(next) || OPT.test(next)) break;
      const t = next.trim();
      const isLabel = /^(真题练习|选择题|判断题|问答题|课前练习|加油完成！)$/.test(t);
      if (!t || isLabel) break;
      parts.push(t);
      j++;
    }
    explicitAnswers.push({ i, value: parts.join(' ').trim() });
  }

  const starts = [];
  lines.forEach((l, i) => {
    const m = l.match(QSTART);
    if (m) starts.push({ i, no: Number(m[1]), rest: m[2] });
  });

  // 「真题练习」页的答案是一坨裸字母堆在页尾（A / C / A），要按题序拆开
  let lastOptIdx = -1;
  lines.forEach((l, i) => {
    if (OPT.test(l)) lastOptIdx = i;
  });
  const trailingBare = [];
  for (let i = lastOptIdx + 1; i < lines.length; i++) {
    if (BARE_ANSWER.test(lines[i])) trailingBare.push(lines[i].trim());
  }

  const blocks = [];
  if (starts.length) {
    starts.forEach((s, k) => {
      const end = k + 1 < starts.length ? starts[k + 1].i : lines.length;
      blocks.push(lines.slice(s.i, end));
    });
  } else {
    blocks.push(lines);
  }

  const out = [];
  blocks.forEach((block, idx) => {
    const pick = explicitAnswers.length ? explicitAnswers[blocks.length === 1 ? 0 : idx] : null;
    let q = parseBlock(block, page.no);

    // 块本身解析不出（典型：答案在题干前面、块里只剩题干）——用整页收集到的答案补一道
    if (!q && pick) {
      const stem = block
        .map((l) => l.trim())
        .filter((l) => l && !EXPLICIT_ANSWER.test(l) && !/^(真题练习|选择题|判断题|问答题|课前练习|加油完成！)$/.test(l))
        .join(' ')
        .replace(QSTART, '$2')
        .trim();
      if (stem) q = { type: classifyNoOption(stem, pick.value), stem, options: [], answer: pick.value, page: page.no };
    }
    if (!q) return;

    // 答案补全优先级：块内已拿到 > 页尾裸字母按题序 > 整页「答案：」
    if (trailingBare.length === blocks.length) {
      // 最后一题会把页尾所有裸字母吞进自己（变成 "ACA"），这里按题序拆回去
      if (!q.answer || q.answer === trailingBare.join('')) q.answer = trailingBare[idx];
    } else if (!q.answer && pick) {
      q.answer = pick.value;
    }
    if (!q.options.length && q.answer) q.type = classifyNoOption(q.stem, q.answer);
    out.push(q);
  });
  return out;
}

/** 无选项题的型别：答案是 正确/错误 → 判断；题干含「转换成/进制/计算」→ 计算；否则问答 */
function classifyNoOption(stem, answer) {
  if (/^(正确|错误|对|错|√|×)$/.test(String(answer || '').trim())) return 'tf';
  if (/转换成|进制|计算|等于/.test(String(stem || ''))) return 'calc';
  return 'qa';
}

function parseBlock(block, pageNo) {
  if (!block.length) return null;

  // 去掉干扰行（题型标签、页眉残留）
  const body = block.filter((l) => !/^(真题练习|选择题|判断题|问答题|课前练习|加油完成！)\s*$/.test(l.trim()));

  let stem = '';
  const options = [];
  const bare = [];
  let explicit = null;

  for (const line of body) {
    const m = line.match(EXPLICIT_ANSWER);
    if (m) {
      const v = m[1].trim();
      if (v) explicit = v;
      continue;
    }
    const om = line.match(OPT);
    if (om) {
      options.push({ k: om[1], t: om[2].trim() });
      continue;
    }
    if (options.length && BARE_ANSWER.test(line)) {
      bare.push(line.trim());
      continue;
    }
    if (!stem && !options.length) {
      // 去掉开头的编号：「1.」「2、」
      stem = line.replace(QSTART, '$2').trim();
      continue;
    }
    // 题干后续行（长题干换行）拼回去
    if (!options.length && stem) stem += line.trim();
  }

  const answer = explicit != null ? explicit : bare.join('');
  if (!stem && !options.length) return null;

  if (options.length >= 2) {
    const isTf = /正确|错误|对|错/.test(answer) && options.length === 2;
    return { type: isTf ? 'tf' : 'choice', stem, options, answer, page: pageNo };
  }
  if (explicit != null && stem) {
    // 没有选项但有明确答案 → 按答案/题干判：正确/错误 → 判断；含「转换成/进制」→ 计算；否则问答
    return { type: classifyNoOption(stem, explicit), stem, options: [], answer, page: pageNo };
  }
  // 有选项没答案：仍然收，但标出来（answer 为空 → 渲染时标「课件未给答案」）
  if (options.length && !answer) {
    return { type: 'choice', stem, options, answer: '', page: pageNo };
  }
  return null;
}

/** 按「第 N 章」归章；章前的页归「前言」。 */
export function assignChapters(pages) {
  const chapters = [];
  let cur = { title: '前言', fromPage: pages[0]?.no ?? 1, pages: [] };
  for (const p of pages) {
    const titleLine = p.lines.map((l) => l.trim()).find((l) => l && CHAPTER_MARK.test(l));
    if (titleLine && titleLine !== cur.title) {
      if (cur.pages.length) chapters.push(cur);
      cur = { title: titleLine.trim(), fromPage: p.no, pages: [] };
    }
    cur.pages.push(p.no);
  }
  if (cur.pages.length) chapters.push(cur);
  return chapters;
}

/**
 * 主入口：多份课件正文 → 一份骨架数据。
 * @param {{files:Array<{name:string,text:string}>, course?:string}} input
 */
export function buildDigest({ files = [], course = '' } = {}) {
  const questions = [];
  const pageTally = [];
  const gaps = [];

  for (const f of files) {
    const pages = splitPages(f.text);
    const chapters = assignChapters(pages);
    pageTally.push({ file: f.name, pages: pages.length, chapters });

    let got = 0;
    for (const p of pages) {
      const qs = parsePageQuestions(p);
      for (const q of qs) {
        questions.push({ ...q, file: f.name });
        got++;
      }
    }
    // 明明有「答案：」却一道都没抽出来 → 解析能力缺口，必须报
    const answerLines = (f.text.match(/答\s*案\s*[：:]/g) || []).length;
    if (answerLines > 0 && got === 0) {
      gaps.push({ file: f.name, why: `有 ${answerLines} 处「答案：」但一道题都没解析出来（格式可能不在支持范围内）` });
    }
  }

  const byType = (t) => questions.filter((q) => q.type === t).length;
  const unanswered = questions.filter((q) => !q.answer).length;

  // 章内题目密度：决定「先复习哪章」。按题数降序，同分按页码靠前。
  const density = [];
  for (const ft of pageTally) {
    for (const ch of ft.chapters) {
      const inCh = questions.filter((q) => q.file === ft.file && ch.pages.includes(q.page));
      density.push({ file: ft.file, chapter: ch.title, questions: inCh.length, pages: ch.pages.length, fromPage: ch.fromPage });
    }
  }
  density.sort((a, b) => b.questions - a.questions || a.fromPage - b.fromPage);

  return {
    course,
    files: files.map((f) => ({ name: f.name, chars: f.text.length })),
    totalPages: pageTally.reduce((s, x) => s + x.pages, 0),
    questions,
    pageTally,
    density,
    gaps,
    stats: {
      files: files.length,
      questions: questions.length,
      choice: byType('choice'),
      tf: byType('tf'),
      calc: byType('calc'),
      qa: byType('qa'),
      unanswered,
      gaps: gaps.length,
    },
  };
}

const TYPE_LABEL = { choice: '选择', tf: '判断', calc: '计算', qa: '问答' };

// ---------------------------------------------------------------- 外部题库：解析 + 去重
//
// 用途：网上抓到的题只能当「补充」。补充之前必须回答一个问题——
// **这道题老师已经给过了吗？** 重复的题补进来只会浪费复习时间，
// 而且会让人误以为"覆盖更广"。所以去重要可判定，不能靠眼看。

/** 归一化题干：去题号、去括号（含里面的答案）、去空白与标点、统一小写 */
export function normalizeStem(s) {
  return String(s || '')
    .replace(/[（(][^）)]*[)）]/g, '')
    .replace(/^\s*\d{1,3}\s*[.．、]\s*/, '')
    .replace(/[\s\p{P}\p{S}]/gu, '')
    .toLowerCase();
}

/** 字符二元组集合（中文按两字一组，避免分词依赖） */
function bigrams(s) {
  const out = new Set();
  for (let i = 0; i < s.length - 1; i++) out.add(s.slice(i, i + 2));
  return out;
}

/** Dice 系数：2|A∩B| / (|A|+|B|)。纯确定性，同输入同输出。 */
export function dice(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const A = bigrams(a);
  const B = bigrams(b);
  if (!A.size || !B.size) return 0;
  let hit = 0;
  for (const g of A) if (B.has(g)) hit++;
  return (2 * hit) / (A.size + B.size);
}

/**
 * 解析「题号．题干（答案）」这种行式题库（CSDN 那类）。
 * 只取题干与答案——去重不需要选项，别把解析做复杂。
 */
export function parseInlineQuestions(text) {
  const out = [];
  const lines = String(text || '').split(/\r?\n/);
  for (const line of lines) {
    const m = line.match(/^\s*(\d{1,3})\s*[.．、]\s*(\S.*)$/);
    if (!m) continue;
    const body = m[2];
    // 答案：题干里第一个括号内的内容（A-E 或 正确/错误）
    const am = body.match(/[（(]\s*([A-Ea-e]|正确|错误)\s*[）)]/);
    if (!am) continue;
    const stem = body.replace(/[（(][^）)]*[)）]/, '').trim();
    if (stem.length < 6) continue;
    out.push({ no: Number(m[1]), stem, answer: am[1].toUpperCase() });
  }
  return out;
}

/**
 * 外部题 vs 老师题：哪些是重复、哪些是真新增。
 * @param {Array<{stem:string,answer:string}>} extra
 * @param {Array<{stem:string}>} teacher
 * @param {{threshold?:number}} opt 相似度阈值，默认 0.8（同一题换个标点仍算重；换问法就算新）
 */
export function mergeExtra(extra, teacher, { threshold = 0.8 } = {}) {
  const pool = (teacher || []).map((q) => ({ stem: q.stem, norm: normalizeStem(q.stem) })).filter((x) => x.norm);
  const fresh = [];
  const dup = [];
  let maxScore = 0;
  for (const q of extra || []) {
    const norm = normalizeStem(q.stem);
    let best = { score: 0, to: null };
    for (const t of pool) {
      const score = dice(norm, t.norm);
      if (score > best.score) best = { score, to: t.stem };
      if (score >= threshold) break;
    }
    if (best.score > maxScore) maxScore = best.score;
    if (best.score >= threshold) dup.push({ ...q, matchedTo: best.to, score: Number(best.score.toFixed(3)) });
    else fresh.push(q);
  }
  return {
    fresh,
    dup,
    stats: {
      extra: (extra || []).length,
      fresh: fresh.length,
      dup: dup.length,
      threshold,
      // 「0 重复」可能是真的不重，也可能是判据坏了——把最高相似度也报出来，便于分辨
      maxScore: Number(maxScore.toFixed(3)),
    },
  };
}


/** 渲染成人读的 markdown 骨架。 */
export function renderDigest(d, { topChapters = 5, maxQuestions = 200 } = {}) {
  const out = [];
  out.push(`# ${d.course || '课程'} · 复习手册骨架（课件抽题）`);
  out.push('');
  out.push(
    `> 由 \`cxa digest\` 从 ${d.stats.files} 份课件正文抽出 **${d.totalPages} 页 / ${d.stats.questions} 道题**。`,
  );
  out.push('> **这是骨架，不是手册**：它只负责把「老师说过的题」原样摆出来，写手册、讲原理要模型来做。');
  out.push('');
  out.push('## 一、概况');
  out.push('');
  out.push('| 项 | 数 |');
  out.push('|---|---|');
  out.push(`| 课件份数 | ${d.stats.files} |`);
  out.push(`| 总页数 | ${d.totalPages} |`);
  out.push(`| 选择题 | ${d.stats.choice} |`);
  out.push(`| 判断题 | ${d.stats.tf} |`);
  out.push(`| 计算题 | ${d.stats.calc} |`);
  out.push(`| 问答/开放 | ${d.stats.qa} |`);
  out.push(`| 有题无答案 | ${d.stats.unanswered}（课件本身没给，不是抽丢了） |`);
  out.push('');
  out.push('## 二、题目密度（先复习哪章，按这个排）');
  out.push('');
  out.push('> 依据是**题数**，不是「我觉得这章重要」。题多的章，老师自己练过的次数多。');
  out.push('');
  out.push('| 排名 | 章节 | 题数 | 页数 |');
  out.push('|---|---|---|---|');
  d.density.slice(0, topChapters).forEach((x, i) => {
    out.push(`| ${i + 1} | ${x.chapter} | ${x.questions} | ${x.pages} |`);
  });
  out.push('');

  out.push('## 三、原题清单（带答案）');
  out.push('');
  const shown = d.questions.slice(0, maxQuestions);
  for (const q of shown) {
    const ans = q.answer ? `**${q.answer}**` : '课件未给答案';
    out.push(`- [${TYPE_LABEL[q.type] || q.type}] ${q.stem}`);
    if (q.options.length) out.push(`  ${q.options.map((o) => `${o.k}）${o.t}`).join('　')}`);
    out.push(`  答案：${ans}　（第 ${q.page} 页）`);
  }
  if (d.questions.length > shown.length) {
    out.push(`- …还有 ${d.questions.length - shown.length} 道，见 --json 输出`);
  }
  out.push('');

  out.push('## 四、缺口（抽不出来的，不假装覆盖）');
  out.push('');
  if (!d.gaps.length) {
    out.push('- 没有发现解析缺口。');
  } else {
    for (const g of d.gaps) out.push(`- ${g.file}：${g.why}`);
  }
  out.push('- 本命令**只读课件正文**，不含联网的历年真题；也没 OCR 图片里的字。');
  return out.join('\n');
}
