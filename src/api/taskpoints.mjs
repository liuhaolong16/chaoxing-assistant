/**
 * 任务点汇总（纯函数，不联网）。
 *
 * 背景：`cxa play --dry-run` 只给「video 105 / document 1 / other 9」这种粗计数，
 * 看不出「other 里那 9 个是什么、叫什么、还剩哪些」。而学生真正问的是
 * 「这门课还剩哪些任务点、哪些我能自动过、哪些要我自己答题」。
 *
 * 所以这里只做一件事：把「知识点 × 任务点」摊平成行，按类型汇总，
 * 并显式标出「自动能不能过」。判断不了的不猜（标 unknown），不静默算完成。
 *
 * 输入行来自 `fetchJobs` 解析出的 job（见 src/api/job.mjs），至少要有 type。
 */

/** 自动处理能力：play 能直接过的类型 / 只能登记待答的类型 / 处理不了的类型 */
export const AUTO_CAPABLE = new Set(['video', 'document', 'read']);
export const NEEDS_ANSWER = new Set(['workid']);
export const NOT_AUTOMATED = new Set(['live']);

/** 把 job.type 归一成桶名（未知类型原样保留，不并入 other —— 那会丢信息） */
export function jobKind(job) {
  const t = String((job && job.type) || '').toLowerCase();
  if (!t) return 'unknown';
  if (AUTO_CAPABLE.has(t)) return t;
  if (NEEDS_ANSWER.has(t)) return 'workid';
  if (NOT_AUTOMATED.has(t)) return 'live';
  return t;
}

/** 「这个任务点能不能自动过」三态：auto / needs-answer / manual */
export function autoStateOf(kind) {
  if (AUTO_CAPABLE.has(kind)) return 'auto';
  if (NEEDS_ANSWER.has(kind)) return 'needs-answer';
  return 'manual';
}

/**
 * 行级状态（比 autoStateOf 多一个 done）：
 *
 * 2026-12-01 实测：`cxa jobs` 把 1.7 / 2.2 报成「需作答」，但 `cxa quiz --kid --dump`
 * 打开那两页，标题都是 **「查看已批阅作业」** —— 早就交过、老师也批过了。
 * 也就是说「type=workid」只能说明**这类点要人答**，不能说明**它还没答**。
 *
 * 所以状态按平台给的 isPassed 分流：
 *   isPassed === true  → done（别再当欠账）
 *   isPassed === false → needs-answer
 *   没有这个字段       → 保留类型推导（workid 仍是 needs-answer），但 passKnown 记 null，
 *                        由调用方显形「未验证是否已批阅」，不假装确定。
 */
export function rowStateOf(kind, isPassed) {
  if (isPassed === true) return 'done';
  return autoStateOf(kind);
}

/** 平台返回的任务点名字里带 HTML（如 `<fontcolor=Red>燃料</font>`），显示前剥掉标签 */
export function plainName(s) {
  return String(s || '').replace(/<[^>]*>/g, '').trim();
}

/** 一行一个任务点（同知识点多个任务点就多行） */
export function flattenTaskPoints(entries) {
  const rows = [];
  for (const e of entries || []) {
    const kid = (e && e.knowledgeId) || '';
    const title = (e && e.title) || '';
    const jobs = (e && e.jobs) || [];
    for (const j of jobs) {
      const kind = jobKind(j);
      rows.push({
        knowledgeId: kid,
        title,
        kind,
        state: rowStateOf(kind, j && j.isPassed !== undefined ? Boolean(j.isPassed) : undefined),
        // 2026-11-30 实测：**document 卡片没有 isPassed 字段**（视频有）。
        // 所以「还在列表里」不等于「没做完」——jobs 必须显形这一点，不能把它算成未完成。
        passKnown: j && j.isPassed !== undefined ? Boolean(j.isPassed) : null,
        jobid: (j && j.jobid) || '',
        name: plainName((j && (j.name || j.title)) || ''),
        workId: (j && j.workId) || '',
        worktype: (j && j.worktype) || '',
        error: (e && e.error) || '',
        notOpen: Boolean(e && e.notOpen),
      });
    }
  }
  return rows;
}

/**
 * 汇总：按类型给 total/todo，并单独列出「需作答」与「处理不了」。
 * 空输入是合法结果（这门课真的没有未完成任务点），不是失败。
 */
export function summarizeTaskPoints(rows) {
  const byKind = {};
  const pendingWork = [];
  const notAutomated = [];
  const failed = [];
  for (const r of rows || []) {
    const k = r.kind || 'unknown';
    byKind[k] = (byKind[k] || 0) + 1;
    if (k === 'workid') pendingWork.push(r);
    if (r.state === 'manual') notAutomated.push(r);
    if (r.error) failed.push(r);
  }
  const auto = rows.filter((r) => r.state === 'auto').length;
  const unknown = rows.filter((r) => r.passKnown === null).length;
  return {
    total: (rows || []).length,
    auto,
    unknownState: unknown,
    needsAnswer: pendingWork.length,
    manual: notAutomated.length,
    failed: failed.length,
    byKind,
    pendingWork,
    notAutomated,
    failedRows: failed,
  };
}

/** 人类可读的一段话（CLI 与 MCP 共用，避免两处措辞漂移） */
export function describeSummary(s) {
  const parts = [];
  parts.push(`未完成任务点 ${s.total} 个`);
  if (s.total) {
    const kinds = Object.entries(s.byKind)
      .sort((a, b) => b[1] - a[1])
      .map(([k, n]) => `${k} ${n}`)
      .join(' / ');
    parts.push(`（${kinds}）`);
  }
  if (s.auto) parts.push(`其中可自动过 ${s.auto} 个（cxa play）`);
  if (s.unknownState) parts.push(`${s.unknownState} 个平台不提供完成标记（可能已完成，别当欠账）`);
  if (s.needsAnswer) parts.push(`需作答 ${s.needsAnswer} 个（章节测验/作业，cxa quiz）`);
  if (s.manual) parts.push(`工具处理不了 ${s.manual} 个（直播等，需人工）`);
  if (s.failed) parts.push(`扫描失败 ${s.failed} 个（不记为完成，重跑会重试）`);
  return parts.join(' · ');
}
