/**
 * 把 cli.mjs 里的三个作业函数抽成独立模块，让 CLI 与 MCP server 共用同一份逻辑。
 *
 * ## 为什么抽
 *
 * `cx_quiz` 这个 MCP 工具要干和 `cxa quiz --kid` 一样的事。复制一遍的话，
 * 下次改抓题逻辑就得改两处 —— AGENTS.md 里那条「新增类型要把所有白名单列全」
 * 的教训，本质就是这种复制粘贴留下的。
 *
 * ## 抽出来的边界
 *
 * `locateWorkFrame` / `quizByKid` / `quizByKidSubmit` 只依赖：
 *   - 一个 `session`（ChromeSession 实例，由调用方创建和关闭）
 *   - `src/api/quiz.mjs` 里的四个浏览器侧 JS 常量
 *   - Node 内置 fs/path/process
 *
 * 不再依赖 CLI 的 `log()` —— 原来 `quizByKid` 里只有一处用它打截图失败，
 * 现在改成收集进 `warnings` 数组，由调用方决定怎么呈现。
 */
import fs from 'node:fs';
import path from 'node:path';

import { WORK_LIST_JS, buildChooseJsWork, WORK_READ_ANSWERS_JS, buildWorkButtonJs } from './quiz.mjs';

/**
 * 找到某知识点里作业 iframe 所在的那张卡（num），并触发平台懒加载。
 *
 * 作业任务点在 cards 页面里是 iframe（jobid 形如 work-<guid>），
 * 它的 _src 才是真接口。直接 goto _src 会 403 —— 必须在页面里把 _src 赋给 src。
 */
export async function locateWorkFrame({ courseId, classId, personId, kid, session }) {
  for (let n = 0; n <= 12; n++) {
    const url =
      'https://mooc1.chaoxing.com/mooc-ans/knowledge/cards?clazzid=' +
      classId +
      '&courseid=' +
      courseId +
      '&knowledgeid=' +
      kid +
      '&num=' +
      n +
      '&ut=s&cpi=' +
      personId +
      '&mooc2=0';
    await session.goto(url, 3500);
    const probe = await session.evaluate(
      "JSON.stringify((() => { const f = document.querySelector('iframe[jobid]'); if (!f) return { found: false }; return { found: true, jobid: f.getAttribute('jobid') || '' }; })())",
    );
    let pr;
    try {
      pr = JSON.parse(probe);
    } catch {
      continue;
    }
    if (pr.found && /^work-/.test(pr.jobid)) {
      await session.evaluate(
        "(() => { const f = document.querySelector('iframe[jobid]'); if (f) { const s = f.getAttribute('_src'); if (s) f.setAttribute('src', s); } return true; })()",
      );
      for (let i = 0; i < 20; i++) {
        await new Promise((r) => setTimeout(r, 1000));
        const cnt = await session.evaluate(
          "(() => { try { const f = document.querySelector('iframe[jobid]'); if (!f || !f.contentDocument) return 0; return f.contentDocument.querySelectorAll('.TiMu').length; } catch (e) { return -1; } })()",
        );
        if (Number(cnt) > 0) return { ok: true, num: n, jobid: pr.jobid };
      }
      return { ok: false, reason: '触发懒加载后 iframe 里一直没出现题目' };
    }
  }
  return { ok: false, reason: '遍历 num=0..12 没找到作业 iframe' };
}

/** 取题：抓 qid / 选项字母 / 题型，逐题截图，并写协议里的 HELP.json */
export async function quizByKid({ courseId, classId, personId, kid, session, outDir }) {
  const loc = await locateWorkFrame({ courseId, classId, personId, kid, session });
  if (!loc.ok) return loc;

  const raw = await session.evaluate(WORK_LIST_JS);
  let qs;
  try {
    qs = JSON.parse(raw);
  } catch {
    return { ok: false, reason: '抓题返回非 JSON: ' + String(raw).slice(0, 120) };
  }
  if (!Array.isArray(qs)) return { ok: false, reason: JSON.stringify(qs).slice(0, 160) };

  // 协议目录：.cxstudy-questions/quiz-<kid>/（docs/QUIZ-AI-HELP.md）
  const shotDir = outDir || path.join(process.cwd(), '.cxstudy-questions', 'quiz-' + kid);
  fs.mkdirSync(shotDir, { recursive: true });

  const rects = await session.evaluate(
    "JSON.stringify((() => { const f = document.querySelector('iframe[jobid]'); if (!f) return null; const fr = f.getBoundingClientRect(); const d = f.contentDocument; const out = []; d.querySelectorAll('.TiMu').forEach((tm) => { const r = tm.getBoundingClientRect(); out.push({ iframeTop: fr.top, innerTop: r.top, left: fr.left + r.left, w: r.width, h: Math.min(r.height, 1600) }); }); return out; })())",
  );
  let rectList = [];
  try {
    rectList = JSON.parse(rects) || [];
  } catch {
    rectList = [];
  }

  const warnings = [];
  const out = [];
  for (const q of qs) {
    let shotPath = null;
    const r = rectList[q.no - 1];
    if (r && r.w > 10 && r.h > 10) {
      try {
        // ---- 坐标口径（2026-11-28 修过一次真 bug）----
        //
        // `Page.captureScreenshot` 的 `clip` 是**文档坐标**（相对整个页面），
        // 而 `getBoundingClientRect()` 给的是**视口坐标**。
        //
        // 我第一版把 `absY - scrollY` 传进去，以为 clip 是视口坐标 ——
        // 结果 20 张截图**全部是第 1 题**（因为减完滚动量后，每题的 y 都落在首屏）。
        // 更糟的是：q1 截出来很清晰，我只看了一张就以为全对，**假绿了一轮**。
        //
        // 正确做法：`clip.y` 直接用文档坐标 `absY`，**不要减滚动量**。
        // 有了文档坐标就不必滚动页面了 —— 少一次 scrollTo，也少一次竞态。
        const s0 = Number(await session.evaluate('window.scrollY || 0'));
        const docY = r.iframeTop + r.innerTop + s0;
        const b64 = await session.screenshot({
          clip: { x: r.left, y: Math.max(0, Math.round(docY)), width: r.w, height: r.h },
        });
        shotPath = path.join(shotDir, 'q' + q.no + '.png');
        fs.writeFileSync(shotPath, Buffer.from(b64, 'base64'));
      } catch (e) {
        warnings.push('第 ' + q.no + ' 题截图失败：' + e.message);
      }
    }
    out.push({ no: q.no, qid: q.qid, qtype: q.qtype, letters: q.letters, screenshot: shotPath });
  }

  const help = {
    type: 'quiz',
    courseId: String(courseId),
    classId: String(classId),
    kid: String(kid),
    jobid: loc.jobid,
    shotDir,
    questions: out.map((q) => ({
      no: q.no,
      qid: q.qid,
      qtype: q.qtype,
      options: q.letters,
      screenshot: q.screenshot,
    })),
    answersSchema: { by: 'your-client-name', answers: [{ no: 1, letters: ['B'] }] },
    note:
      '题目文字经平台私有字体混淆，只能看截图。每题一张 png（不是整页截图），不会缺题。' +
      '把答案写进同目录的 ANSWERS.json，然后跑 cxa quiz --answers <该文件> --yes',
  };
  const helpPath = path.join(shotDir, 'HELP.json');
  fs.writeFileSync(helpPath, JSON.stringify(help, null, 2) + '\n', 'utf8');

  return { ok: true, num: loc.num, jobid: loc.jobid, questions: out, shotDir, helpPath, warnings };
}

/** 交答案。mode="save" 只点「暂时保存」（不评分，可撤回）；mode="submit" 真提交（不可逆）。 */
export async function quizByKidSubmit({ courseId, classId, personId, kid, answers, mode, session }) {
  const loc = await locateWorkFrame({ courseId, classId, personId, kid, session });
  if (!loc.ok) return loc;

  const results = [];
  let bad = 0;
  for (const [no, letters] of Object.entries(answers)) {
    const arr = Array.isArray(letters) ? letters : String(letters).split('');
    const r = await session.evaluate(buildChooseJsWork(Number(no), arr));
    let pr = null;
    try {
      pr = JSON.parse(r);
    } catch {
      /* skip */
    }
    if (pr && pr.ok) {
      results.push({ no: Number(no), want: arr.join(''), got: (pr.checked || []).join(''), ok: true });
    } else {
      bad += 1;
      results.push({ no: Number(no), want: arr.join(''), got: pr ? (pr.checked || []).join('') : '', ok: false });
    }
  }

  const readback = JSON.parse(await session.evaluate(WORK_READ_ANSWERS_JS));

  if (bad > 0) {
    return { ok: false, reason: bad + ' 题点选失败，已停止（不进入保存/提交）', results, readback };
  }

  const pat = mode === 'save' ? '保存' : '提交';
  const btn = JSON.parse(await session.evaluate(buildWorkButtonJs(pat)));
  if (!btn.ok) {
    return { ok: false, reason: '没找到按钮：' + JSON.stringify(btn.seen), results, readback };
  }

  await session.evaluate(buildWorkButtonJs(pat));
  await new Promise((s) => setTimeout(s, 2500));

  let confirmClicked = null;
  if (mode === 'submit') {
    const cf = await session.evaluate(
      "JSON.stringify((() => { const f = document.querySelector('iframe[jobid]'); const d = f && f.contentWindow ? f.contentWindow.document : null; if (!d) return { ok: false }; const bs = d.querySelectorAll('button, a, input[type=button]'); for (const b of bs) { const tx = (b.textContent || b.value || '').trim(); if (/^(确定|确认|是)$/.test(tx)) { b.click(); return { ok: true, clicked: tx }; } } return { ok: false }; })())",
    );
    try {
      confirmClicked = JSON.parse(cf);
    } catch {
      confirmClicked = null;
    }
  }

  return { ok: true, mode, button: btn.clicked, confirm: confirmClicked, results, readback };
}
