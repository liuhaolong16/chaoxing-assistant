/**
 * 章节测验 / 作业的读写。
 *
 * ## 为什么必须走浏览器而不是纯 HTTP
 *
 * 超星给题目用了**私有字体反爬**：DOM 里的 `innerText` 取到的是私有区字符
 * （形如「宔宒宖合物不能宓饱宓宧硫酸氢実反应的宥」），只有浏览器按 `font-cxsecret`
 * 渲染出来才是正常汉字。同类项目为此专门写了字体表解码器（cxsecret_font.py）。
 *
 * 我们用真实浏览器 + 截图：**渲染后的像素是正常的**，绕开整个字体表问题。
 * 代价是「读题」只能靠视觉模型，不能靠文本解析。
 *
 * ## DOM 结构（2026-11-28 实测）
 *
 * ```html
 * <div class="TiMu" data="0">
 *   <div class="Zy_TItle"><i>1</i><div class="font-cxsecret fontLabel">【单选题】…</div></div>
 *   <ul class="Zy_ulTop">
 *     <li class="font-cxsecret" onclick="addChoice(this)" qid="405249171" qtype="0"
 *         aria-label="A …选择">
 *       <span class="num_option choice405249171">A</span>
 *     </li>
 *   </ul>
 * </div>
 * <input type="hidden" name="answer405249171" value="">
 * ```
 *
 * 要点：
 * - 选项字母（num_option 里的 A/B/C/D）**是正常的**，只有文字被混淆
 * - 点选靠 `li` 的 `onclick="addChoice(this)"`
 * - 答案最终落在 `input[name="answer<qid>"]`
 */

/** 从当前页面抓题目结构（不含文字，文字是乱码） */
export const LIST_QUESTIONS_JS = `JSON.stringify((function(){
  var sx = window.scrollX || 0;
  var sy = window.scrollY || 0;
  var out = [];
  var items = document.querySelectorAll('.TiMu');
  for (var i = 0; i < items.length; i++) {
    var el = items[i];
    var opts = [];
    var lis = el.querySelectorAll('ul.Zy_ulTop li');
    // 判断题没有 ul.Zy_ulTop（选项是「对 / 错」两个 li），退回该题下所有 li。
    if (!lis.length) lis = el.querySelectorAll('li');
    for (var j = 0; j < lis.length; j++) {
      var li = lis[j];
      var numEl = li.querySelector('.num_option');
      var letter = numEl ? (numEl.innerText || '').trim() : '';
      // 2026-11-30 实测（workid 章节测验 / doHomeWorkNew）：
      // 选项字母不在 .num_option 里，而是 <input name="answer<qid>" type="radio" value="A">。
      // 只认 .num_option 会得到「有题、但每道题的选项字母都是空」——截图能出、却永远提交不了。
      if (!letter) {
        var inp = li.querySelector('input[type=radio], input[type=checkbox]');
        if (inp && inp.value) letter = String(inp.value).trim();
      }
      if (!letter) {
        var aria = li.getAttribute('aria-label') || '';
        var m = aria.match(/^\\s*([A-Za-z])/);
        if (m) letter = m[1].toUpperCase();
      }
      // 判断题：<input value="true"> / <input value="false">，显示成「对 / 错」。
      // 提交时要的是 true/false，所以 raw 单独留一份，别在归一化时丢掉。
      var raw = '';
      var inp2 = li.querySelector('input[type=radio], input[type=checkbox]');
      if (inp2) raw = String(inp2.value || '');
      if (raw === 'true' || raw === 'false') letter = raw === 'true' ? '对' : '错';
      // 有些题的选项会重复出现同一个字母（例如一个空 li + 一个图片 li），
      // 所以保留 index，点击时按 index 而不是按字母找。
      opts.push({
        letter: letter,
        value: raw,
        index: j,
        qid: li.getAttribute('qid') || '',
        qtype: li.getAttribute('qtype') || '',
        visible: li.offsetParent !== null
      });
    }
    // 题干文字：.Zy_TItle 是超星的题面节点（含题号与题型标注）。
    // 去掉题号前缀后留给 AI 当上下文；遇到私有区字符（字体反爬）就标不可信，别拿它当原文。
    var stemEl = el.querySelector('.Zy_TItle') || el.querySelector('.TiMu .Zy_TItle');
    var stem = '';
    if (stemEl) {
      stem = (stemEl.innerText || '')
        .replace(/\s+/g, ' ')
        .replace(/^\s*\d+[\.、]\s*/, '')
        .trim();
    }
    // 兜底（实测：作业作答页 doWork 没有 .Zy_TItle）：
    // 克隆题目节点 → 删掉选项列表与作答区 → 剩下的文字就是题面。
    if (!stem) {
      try {
        var clone = el.cloneNode(true);
        var junk = clone.querySelectorAll('ul, li, textarea, input, .Cy_TItle, .Zy_ulTop, .mark_answer, .answerBoard');
        for (var ji = 0; ji < junk.length; ji++) junk[ji].parentNode.removeChild(junk[ji]);
        stem = (clone.innerText || '')
          .replace(/\s+/g, ' ')
          .replace(/^\s*\d+[\.、]\s*/, '')
          .trim()
          .slice(0, 600);
      } catch (e) { stem = ''; }
    }
    var pua = false;
    for (var ci = 0; ci < stem.length; ci++) {
      var cp = stem.charCodeAt(ci);
      if (cp >= 0xe000 && cp <= 0xf8ff) { pua = true; break; }
    }

    // 判断题：题目级有 <input type=hidden name=answertypeXXXX value=3>
    var at = el.querySelector('input[name^="answertype"]');
    var judge = !!(at && String(at.value) === '3');
    // 页面坐标（不是视口坐标）：Page.captureScreenshot 的 clip 用的是页面坐标
    var r = el.getBoundingClientRect();
    out.push({
      no: i + 1,
      options: opts,
      stem: stem,
      textUnreliable: pua,
      rect: {
        x: Math.round(r.left + sx),
        y: Math.round(r.top + sy),
        w: Math.round(r.width),
        h: Math.round(r.height)
      },
      viewportRect: {
        x: Math.round(r.left),
        y: Math.round(r.top),
        w: Math.round(r.width),
        h: Math.round(r.height)
      },
      scroll: { x: Math.round(sx), y: Math.round(sy) },
      qid: opts.length ? opts[0].qid : '',
      qtype: opts.length ? opts[0].qtype : '',
      judge: judge
    });
  }
  return out;
})())`;

/**
 * 算所有题目的包围盒（页面坐标）。
 *
 * 章节测验一页 10 题，高可达 3000px+，一屏（1080）装不下。原版只截一屏，
 * 所以 AI 只能看到前 3-4 题。按全部题的 boundingRect 算一个大 clip，
 * 配 `captureBeyondViewport: true` 一次截全 —— 比「滚动 + 拼接」简单且不会错位。
 *
 * **放在这里而不是 scripts/ 里**：scripts 是脚本，顶层就有副作用（一连 CDP 就发请求）。
 * 纯函数放模块里才能被安全 import 与单测。
 *
 * @param {Array<{rect:{x:number,y:number,w:number,h:number}}>} questions
 * @returns {{x:number,y:number,w:number,h:number}|null}
 */
export function quizClipRect(questions) {
  if (!Array.isArray(questions) || !questions.length) return null;
  let top = Infinity;
  let bottom = -Infinity;
  let left = Infinity;
  let right = -Infinity;
  for (const q of questions) {
    const r = q && q.rect;
    if (!r) continue;
    top = Math.min(top, r.y);
    bottom = Math.max(bottom, r.y + r.h);
    left = Math.min(left, r.x);
    right = Math.max(right, r.x + r.w);
  }
  if (!Number.isFinite(top) || bottom <= top) return null;
  const pad = 20;
  return {
    x: Math.max(0, left - pad),
    y: Math.max(0, top - pad),
    w: right - left + pad * 2,
    h: bottom - top + pad * 2,
  };
}

/**
 * 生成「选中某题某几个选项」的页面脚本。
 *
 * @param {number} questionNo 1 基题号
 * @param {string[]} letters 例如 ['A'] 或 ['A','C']
 */
/**
 * 把用户/AI 给的答案归一成页面上的「选项标识」。
 *
 * 题型不同标识不同（2026-11-30 实测 doHomeWorkNew）：
 *   选择题：input value = "A"/"B"/"C"/"D"
 *   判断题：input value = "true"/"false"，页面上显示「对 / 错」
 * 所以「对/true/正确/T」都归一成 `对`，「错/false/错误/F」归一成 `错`。
 * 认不出来就原样大写返回——不猜、不静默当成 A。
 */
export function canonicalAnswer(token) {
  const t = String(token == null ? '' : token).trim();
  const low = t.toLowerCase();
  if (['对', '正确', 'true', 't', '√', 'yes', 'y'].includes(low) || t === '对' || t === '正确' || t === '√') return '对';
  if (['错', '错误', 'false', 'f', '×', 'no', 'n'].includes(low) || t === '错' || t === '错误' || t === '×') return '错';
  return t.toUpperCase();
}

export function buildChooseJs(questionNo, letters) {
  const wanted = letters.map((l) => canonicalAnswer(l));
  return `JSON.stringify((function(){
    var wanted = ${JSON.stringify(wanted)};
    function canon(v){
      v = String(v == null ? '' : v).trim();
      var low = v.toLowerCase();
      if (low === 'true') return '对';
      if (low === 'false') return '错';
      if (v === '对' || v === '正确') return '对';
      if (v === '错' || v === '错误') return '错';
      return v.toUpperCase();
    }
    var items = document.querySelectorAll('.TiMu');
    var el = items[${questionNo - 1}];
    if (!el) return { ok: false, reason: '第 ${questionNo} 题不存在' };
    var lis = el.querySelectorAll('ul.Zy_ulTop li');
    if (!lis.length) lis = el.querySelectorAll('li');
    var clicked = [];
    var multiQid = '';
    for (var j = 0; j < lis.length; j++) {
      var li = lis[j];
      var numEl = li.querySelector('.num_option');
      var inp = li.querySelector('input[type=radio], input[type=checkbox]');
      var letter = numEl ? (numEl.innerText || '').trim() : (inp ? inp.value : '');
      var key = canon(letter);
      var hit = wanted.indexOf(key) >= 0;
      if (hit) {
        if (inp && inp.type === 'checkbox') {
          // 多选：**不要**靠点击去累加。平台把多选答案存在 hidden #answer<qid> 里
          // （值是拼起来的字母，例如 "ABC"），点击 li/input 不保证更新它 ——
          // 2026-11-30 实测：勾上了 checkbox，但 toadd 仍报「还有未做完的多选题」。
          inp.checked = true;
          multiQid = String(inp.name).replace(/^answercheck/, '').replace(/^answer/, '');
        } else if (inp) {
          // 单选 / 判断：显式置 checked，再点一次 li 让页面自己的样式与隐藏域同步。
          // （只靠 li.click() 在判断题上实测读回来是空的）
          inp.checked = true;
          // 有些作业页把答案存在 hidden #answer<qid>（判断题值是 true/false），
          // 提交时 toadd 读的是它；不写就会出现「点上了但平台说没答」。
          var qidRadio = String(inp.name || '').replace(/^answercheck/, '').replace(/^answer/, '');
          var accRadio = qidRadio ? document.getElementById('answer' + qidRadio) : null;
          if (accRadio) accRadio.value = inp.value;
          try { li.click(); } catch (e) {}
        } else {
          try { li.click(); } catch (e) {}
        }
        clicked.push(key);
      } else if (inp && inp.type === 'checkbox') {
        inp.checked = false;
      }
    }
    // 多选答案落到 hidden 累加器上（提交时平台读的就是它）
    var multiValue = null;
    if (multiQid) {
      var acc = document.getElementById('answer' + multiQid);
      if (acc) { acc.value = clicked.join(''); multiValue = acc.value; }
    }
    // 两种页面结构都要认：
    //   夹具/老页面：题外有 <input type=hidden name="answer<qid>"> 存答案
    //   真实 doHomeWorkNew：答案就是被选中的 radio 本身
    var qidAttr = lis.length ? (lis[0].getAttribute('qid') || '') : '';
    var checked = el.querySelector('input[name^="answer"]:not([name^="answertype"]):checked');
    var hidden = qidAttr
      ? document.querySelector('input[name="answer' + qidAttr + '"]')
      : el.querySelector('input[name^="answer"]:not([name^="answertype"])');
    var stored = checked ? checked.value : hidden ? hidden.value : null;
    var qidOut = qidAttr || (hidden ? String(hidden.name).replace(/^answercheck/, '').replace(/^answer/, '') : '');
    return {
      ok: clicked.length > 0,
      clicked: clicked,
      multiValue: multiValue,
      missing: wanted.filter(function(l){ return clicked.indexOf(l) < 0; }),
      stored: stored,
      qid: qidOut
    };
  })())`;
}

/** 读取当前所有题的已填答案（用于提交前核对） */
export const READ_ANSWERS_JS = `JSON.stringify((function(){
  // 只读「已选中」的选项。2026-11-30 实测：doHomeWorkNew 每题有 2–4 个固定
  // radio（各带自己的 value），把每个 input 的 value 都列出来会把「A/B/C/D 全选」
  // 当成已选答案 —— 提交前核对会读出全选，属于假绿。所以必须看 checked。
  var out = [];
  var inputs = document.querySelectorAll('input[name^="answer"]:not([name^="answertype"])');
  for (var i = 0; i < inputs.length; i++) {
    var el = inputs[i];
    if (el.type === 'radio' || el.type === 'checkbox') {
      if (!el.checked) continue;
    }
    var name = el.getAttribute('name') || '';
    // 多选用的是 answercheck<qid>（checkbox），单选/判断是 answer<qid>（radio）。
    // 只 replace('answer','') 会把 qid 变成 "check405971740" → 被 /^\d+$/ 丢掉，
    // 表现就是「多选点了但算没答」，交卷前的 4/6 假红就是这么来的。
    var qid = name.replace(/^answercheck/, '').replace(/^answer/, '');
    if (!/^\\d+$/.test(qid)) continue;
    // 值为空的 checked 不算「已答」——页面上有默认勾选但无值的占位项，
    // 把它们算进去会让「答满」判据假绿。
    if (!el.value) continue;
    out.push({ qid: qid, value: el.value || '' });
  }
  return out;
})())`;

/**
 * 交卷前的最后一道门（纯函数，可单测）。
 *
 * 来历：同类项目栽过「假提交」——题目没读到、答案没落库，照样点了提交，
 * 学生看到「已提交」但任务点没变。这里的规则只有一条：
 * **没答满，不交卷**（宁可停在门外，也不交半份）。
 */
export function submitPrecheck({ totalQuestions, answeredCount, wantedCount }) {
  if (!Number.isFinite(totalQuestions) || totalQuestions <= 0) {
    return { ok: false, reason: '读不到题目数量（totalQuestions=' + totalQuestions + '），不提交' };
  }
  if (!Number.isFinite(answeredCount) || answeredCount <= 0) {
    return { ok: false, reason: '页面上没有任何已选答案，不提交' };
  }
  if (answeredCount < totalQuestions) {
    return {
      ok: false,
      reason: `页面上只落了 ${answeredCount}/${totalQuestions} 题的答案，不交半份（先补齐再提交）`,
    };
  }
  if (Number.isFinite(wantedCount) && wantedCount > 0 && answeredCount < wantedCount) {
    return { ok: false, reason: `要交 ${wantedCount} 题，页面只落了 ${answeredCount} 题` };
  }
  return { ok: true };
}

/**
 * 「暂时保存」。
 *
 * 2026-11-28 实测作业页底部有两个按钮：
 *   <a class="btnSave workBtnIndex" onclick="noSubmit();">暂时保存</a>
 *   <a class="btnSubmit workBtnIndex" onclick="btnBlueSubmit();">提交</a>
 *
 * noSubmit() 只存不交，正是「填完让我先看一眼」需要的那一步。
 * 本工具**默认就停在这里**，提交必须显式开 --quiz-submit。
 */
export const SAVE_QUIZ_JS = `JSON.stringify((function(){
  var btns = document.querySelectorAll('a.btnSave, a[onclick*="noSubmit"]');
  for (var i = 0; i < btns.length; i++) {
    var el = btns[i];
    if (el.offsetParent === null) continue;
    try { el.click(); } catch (e) {}
    return { ok: true, via: 'click', text: (el.innerText || '').trim() };
  }
  // 退而求其次：直接调函数
  try {
    if (typeof noSubmit === 'function') { noSubmit(); return { ok: true, via: 'fn' }; }
  } catch (e) {}
  return { ok: false, reason: '没找到「暂时保存」按钮' };
})())`;

/**
 * 「提交」第一步：点页面底部的提交按钮。
 *
 * 注意：它只会弹出一个确认框（「您还有未完成的单选题，确认提交吗？」），
 * 真正提交还要点弹窗里的 #popok —— 见 CONFIRM_SUBMIT_JS。
 * 2026-11-28 实测：只点这一步，任务点不会变完成，成绩也不会出。
 */
export const SUBMIT_QUIZ_JS = `JSON.stringify((function(){
  var btns = document.querySelectorAll('a.btnSubmit, a[onclick*="btnBlueSubmit"]');
  for (var i = 0; i < btns.length; i++) {
    var el = btns[i];
    if (el.offsetParent === null) continue;
    try { el.click(); } catch (e) {}
    return { ok: true, via: 'click', text: (el.innerText || '').trim(), note: '已弹确认框，需再点 #popok' };
  }
  try {
    if (typeof btnBlueSubmit === 'function') { btnBlueSubmit(); return { ok: true, via: 'fn', note: '已弹确认框，需再点 #popok' }; }
  } catch (e) {}
  return { ok: false, reason: '没找到「提交」按钮' };
})())`;

/**
 * 「提交」第二步：点确认弹窗的「提交」。
 *
 * 弹窗 DOM（实测）：
 *   <div class="popBottom"><a id="popok" class="jb_btn jb_btn_92 fr fs14">提交</a></div>
 *
 * 点完这一步，页面会跳到成绩页，任务点才真正变成「已完成」。
 */
export const CONFIRM_SUBMIT_JS = `JSON.stringify((function(){
  // 2026-11-30 实测（doHomeWorkNew）：确认框是**页面内 div** #confirmSubWin（不是原生 confirm，
  // 也没有 #popok）。它里面的「确定」按钮 onclick="submitCheckTimes()"，
  // 那个函数才真正 form1submit() → POST /mooc-ans/work/addStudentWorkNewWeb。
  var sc = document.querySelector('#confirmSubWin a[onclick*="submitCheckTimes"]');
  if (sc && sc.offsetParent !== null) {
    try { sc.click(); } catch (e) {}
    return { ok: true, via: 'submitCheckTimes', text: (sc.innerText || '').trim() };
  }
  var el = document.querySelector('#popok');
  if (el && el.offsetParent !== null) {
    try { el.click(); } catch (e) {}
    return { ok: true, via: '#popok', text: (el.innerText || '').trim() };
  }
  // 兜底：弹层里文字为「提交/确定」的按钮
  var cands = document.querySelectorAll('#confirmSubWin a, .popBottom a, .layui-layer-btn a, [class*="pop"] a');
  for (var i = 0; i < cands.length; i++) {
    var t = (cands[i].innerText || '').trim();
    if (t === '提交' || t === '确定') {
      try { cands[i].click(); } catch (e) {}
      return { ok: true, via: 'fallback', text: t };
    }
  }
  return { ok: false, reason: '没找到确认弹窗（#confirmSubWin 的 submitCheckTimes / #popok 都没有）' };
})())`;

/**
 * 把抓到的题目结构规整成「一题一张截图 + 选项字母」的清单，
 * 交给 AI 客户端读图作答。
 *
 * 注意：**不读题目文字**（是乱码），只给截图和选项字母。
 */
export function toHelpPayload({ questions, screenshots, workName }) {
  return {
    workName,
    createdAt: new Date().toISOString(),
    note: '题目文字经过平台字体混淆，只能看截图。请读图后返回每题的正确选项字母。',
    questions: questions.map((q, i) => ({
      no: q.no,
      options: q.options.map((o) => o.letter).filter(Boolean),
      screenshot: screenshots[i] || null,
      qtype: q.qtype,
    })),
  };
}


/* ==========================================================================
 * 第二种页面结构：作业在 cards 页面的 iframe 里（2026-11-28 实测）
 *
 * ## 为什么是两套
 *
 * 独立「作业作答」页（doWork）：.Zy_ulTop li + .num_option + input[hidden name=answer]
 * cards 里的作业 iframe：  li + <label><input type=radio name=answer<qid> value=A></label> + <a>
 *
 * 后者的实测结构（题目文字同样被私有字体混淆）：
 *
 *   <div class="TiMu">
 *     <li class="font-cxsecret before-after" role="radio" aria-label="A ...选择">
 *       <label class="fl before">
 *         <input name="answer214458042" type="radio" value="A">  A
 *       </label>
 *       <a class="fl after">选项文字</a>
 *     </li>
 *
 * ## 关键实测结论
 *
 * - **`li.click()` 不生效**（平台没绑在 li 上）
 * - **`input.click()` / `label.click()` / `a.click()` 都生效**
 * - **单选互斥正确**：点 C 会自动取消 B（浏览器原生 radio 行为）
 * - 答案落在 `input[type=radio]:checked`，**不是 hidden 的 value**
 * ========================================================================== */

/** 在 cards 页面的作业 iframe 里抓题目（含 qid / 选项字母，不含文字） */
export const WORK_LIST_JS = `JSON.stringify((function(){
  var f = ([].slice.call(document.querySelectorAll('iframe[jobid]')).filter(function(x){return /^work-/.test(x.getAttribute('jobid')||'')})[0] || document.querySelector('iframe[jobid]'));
  if (!f) return { err: 'no work iframe' };
  var d = f.contentDocument;
  if (!d) return { err: 'iframe 不可读（跨域？）' };

  var out = [];
  var tms = d.querySelectorAll('.TiMu');
  for (var i = 0; i < tms.length; i++) {
    var tm = tms[i];
    var lis = tm.querySelectorAll('li');
    var letters = [];
    var qid = '';
    for (var j = 0; j < lis.length; j++) {
      var inp = lis[j].querySelector('input[type=radio], input[type=checkbox]');
      if (!inp) continue;
      letters.push(String(inp.value || '').toUpperCase());
      if (!qid && inp.name) qid = String(inp.name).replace(/^answer/, '');
    }
    out.push({
      no: i + 1,
      qid: qid,
      qtype: lis.length && lis[0].querySelector('input[type=checkbox]') ? 1 : 0,
      letters: letters,
      optionCount: lis.length,
      rect: null
    });
  }
  return out;
})())`;

/**
 * 在作业 iframe 里选中某题某几个选项。
 *
 * 用 `input.click()`（实测唯一稳定生效的方式之一）。
 * 单选会自动互斥；多选按切换处理。
 */
export function buildChooseJsWork(questionNo, letters) {
  // 判断题必须归一：输入框的 value 是 "true"/"false"，而答题协议用的是「对/错」。
  // 2026-11-30 实测：这里不做归一，判断题永远点不上（wanted=['对']，value='TRUE'）。
  const canon = (x) => {
    const s = String(x).trim().toUpperCase();
    if (s === 'TRUE') return '对';
    if (s === 'FALSE') return '错';
    return s;
  };
  const wanted = letters.map(canon);
  return `JSON.stringify((function(){
    var canon = function(x){ var s = String(x == null ? '' : x).trim().toUpperCase(); if (s === 'TRUE') return '对'; if (s === 'FALSE') return '错'; return s; };
    var f = ([].slice.call(document.querySelectorAll('iframe[jobid]')).filter(function(x){return /^work-/.test(x.getAttribute('jobid')||'')})[0] || document.querySelector('iframe[jobid]'));
    if (!f || !f.contentDocument) return { ok: false, reason: '没有作业 iframe' };
    var d = f.contentDocument;
    var tms = d.querySelectorAll('.TiMu');
    var tm = tms[${questionNo - 1}];
    if (!tm) return { ok: false, reason: '第 ${questionNo} 题不存在' };

    var wanted = ${JSON.stringify(wanted)};
    var clicked = [];
    var multiAcc = '';
    var multiQid2 = '';
    var lis = tm.querySelectorAll('li');
    for (var j = 0; j < lis.length; j++) {
      var inp = lis[j].querySelector('input[type=radio], input[type=checkbox]');
      if (!inp) continue;
      var v = canon(inp.value);
      if (wanted.indexOf(v) >= 0) {
        inp.checked = true;
        var q = String(inp.name || '').replace(/^answercheck/, '').replace(/^answer/, '');
        // 多选：累加字母（AC 而不是最后一个 C）；单选/判断：直接写值
        if (inp.type === 'checkbox') { multiAcc += String(inp.value); multiQid2 = q; }
        else {
          var acc0 = q ? d.getElementById('answer' + q) : null;
          if (acc0) acc0.value = inp.value;
        }
        try { lis[j].click(); } catch (e) {}
        clicked.push(v);
      }
    }
    if (multiQid2) {
      var acc1 = d.getElementById('answer' + multiQid2);
      if (acc1) acc1.value = multiAcc;
    }

    // 读回真实选中状态（以 input:checked 为准，不是我们以为点了什么）
    var checked = [];
    var qid = '';
    for (var k = 0; k < lis.length; k++) {
      var i2 = lis[k].querySelector('input[type=radio], input[type=checkbox]');
      if (!i2) continue;
      if (!qid && i2.name) qid = String(i2.name).replace(/^answercheck/, '').replace(/^answer/, '');
      if (i2.checked) checked.push(canon(i2.value));
    }
    return {
      ok: clicked.length > 0 && checked.length > 0,
      clicked: clicked,
      checked: checked,
      missing: wanted.filter(function(l){ return clicked.indexOf(l) < 0; }),
      qid: qid
    };
  })())`;
}

/** 读作业 iframe 里当前所有已选答案（提交前核对用） */
export const WORK_READ_ANSWERS_JS = `JSON.stringify((function(){
  var f = ([].slice.call(document.querySelectorAll('iframe[jobid]')).filter(function(x){return /^work-/.test(x.getAttribute('jobid')||'')})[0] || document.querySelector('iframe[jobid]'));
  if (!f || !f.contentDocument) return [];
  var d = f.contentDocument;
  var out = [];
  var tms = d.querySelectorAll('.TiMu');
  for (var i = 0; i < tms.length; i++) {
    var lis = tms[i].querySelectorAll('li');
    var sel = [];
    var qid = '';
    for (var j = 0; j < lis.length; j++) {
      var inp = lis[j].querySelector('input[type=radio], input[type=checkbox]');
      if (!inp) continue;
      if (!qid && inp.name) qid = String(inp.name).replace(/^answer/, '');
      if (inp.checked) sel.push(String(inp.value).toUpperCase());
    }
    out.push({ no: i + 1, qid: qid, selected: sel });
  }
  return out;
})())`;

/** 在作业 iframe 里点「暂存」或「提交」 */
export function buildWorkButtonJs(textPattern) {
  return `JSON.stringify((function(){
    var f = ([].slice.call(document.querySelectorAll('iframe[jobid]')).filter(function(x){return /^work-/.test(x.getAttribute('jobid')||'')})[0] || document.querySelector('iframe[jobid]'));
    if (!f || !f.contentDocument) return { ok: false, reason: '没有作业 iframe' };
    var d = f.contentDocument;
    var pat = ${JSON.stringify(textPattern)};
    var btns = d.querySelectorAll('button, a, input[type=button], div[onclick]');
    for (var i = 0; i < btns.length; i++) {
      var txt = (btns[i].textContent || btns[i].value || '').trim();
      if (new RegExp(pat).test(txt)) {
        try { btns[i].click(); } catch (e) {}
        return { ok: true, clicked: txt };
      }
    }
    return { ok: false, reason: '没找到匹配「' + pat + '」的按钮', seen: [].map.call(btns, function(b){ return (b.textContent||b.value||'').trim(); }).filter(Boolean).slice(0, 8) };
  })())`;
}

/**
 * 判一道抓下来的题「能不能点选作答」，并给题型分类。
 *
 * **判据只看 letters（真的抓到 radio/checkbox 的 value）**，不看 optionCount：
 * 主观题的富文本编辑器里也有 \`<li>\`，按 li 数量判会把计算题/简答题标成「可作答」，
 * 下游 AI 就会去提交 {"1":"A"} —— 必然失败（实测踩过）。
 *
 * @param {{no:number, qtype?:string|number, letters?:string[]}} q
 * @returns {{no:number, kind:'choice'|'multi'|'judge'|'subjective', answerable:boolean, letters:string[]}}
 */
export function classifyDumpQuestion(q) {
  const letters = Array.isArray(q && q.letters) ? q.letters.filter(Boolean) : [];
  const answerable = letters.length > 0;
  let kind = 'subjective';
  if (answerable) {
    // qtype 1 = 多选（本题抓取口径）；判断题是单选但 value 为 true/false，另按字母数无法区分，
    // 所以这里只分 choice / multi，判断题交给 buildChooseJsWork 归一。
    kind = String(q.qtype) === '1' ? 'multi' : 'choice';
  }
  return { no: q.no, kind, answerable, letters };
}

/**
 * 清洗 dump 抓到的题干文字。
 *
 * 实测：作业作答页若整体取 innerText，会把整页外壳带进来（举报/题量/满分/作答时间/一堆制表符）。
 * 规则：①空白压成一个空格；②出现过「(计算题)」「(单选题)」这类题型标记时，取最后一个之后的部分；
 * ③去题号前缀；④截 500 字。清洗后为空就返回空串——**不拿脏字充数**。
 */
export function cleanStem(raw) {
  let t = String(raw || '')
    .replace(/\s+/g, ' ')
    .trim();
  const m = t.match(/\((?:计算题|单选题|多选题|判断题|简答题|论述题|填空题|名词解释|分析题)\)/);
  if (m && m.index >= 0) t = t.slice(m.index + m[0].length).trim();
  t = t.replace(/^\d+[\.、]\s*/, '').trim();
  return t.slice(0, 500);
}
