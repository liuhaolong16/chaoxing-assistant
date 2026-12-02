#!/usr/bin/env node
/**
 * cxstudy MCP server（stdio，newline-delimited JSON-RPC）。
 *
 * 工具集：
 *   cx_status    会话自检
 *   cx_courses   课程列表
 *   cx_chapters  章节 + 知识点 + 进度（需要浏览器）
 *   cx_play      后台播放指定知识点/整门课（需要浏览器，耗时 = 视频总长）
 *   cx_http      带 cookie 的只读请求兜底
 *   cx_gates     跑判据门
 *
 * 注意：本 server 不提供任何"伪造完成状态"的能力，也不打算提供。
 */
import { loadCookies } from '../src/auth/cookies.mjs';
import { launcherInfo, versionDrift } from '../src/api/launcher-info.mjs';
import { launcherDataDir } from '../src/launcher-paths.mjs';
import { listCourses } from '../src/api/courses.mjs';
import { listChapters, rankDash, summarizeChapters } from '../src/api/chapters.mjs';
import { request } from '../src/api/client.mjs';
import { listExams, pendingExams } from '../src/api/exams.mjs';
import { listMaterials, findMaterials, downloadMaterial } from '../src/api/materials.mjs';
import { extractFile } from '../src/dig/extract.mjs';
import { buildHandout } from '../src/study/handout.mjs';
import { fetchSchedule, expandOccurrences, toICS, formatWeek } from '../src/api/schedule.mjs';
import { fetchNoticesPage, fetchAllNotices, pickWorkItems } from '../src/api/notices.mjs';
import { quizByKid, quizByKidSubmit } from '../src/api/quiz-flow.mjs';
import { ChromeSession } from '../src/browser/cdp.mjs';
import { scanExtensionStatus, defaultRoots, installedExtensionVersions } from '../src/browser/extstatus.mjs';
import { describeBrowserEnv } from '../src/browser/chrome.mjs';
import { playKnowledge, inspectKnowledge } from '../src/browser/player.mjs';
import { fetchCourseStats } from '../src/api/stats.mjs';
import { fetchSignin } from '../src/api/signin.mjs';
import { fetchToday } from '../src/flows/today.mjs';
import { fetchWorkList, isDueSoon, formatDue, parseDeadline } from '../src/api/work.mjs';
import { fetchExamList } from '../src/api/examlist.mjs';
import { fetchScoreSummary } from '../src/api/score.mjs';
import { fetchInbox } from '../src/api/inbox.mjs';
import { fetchPbl } from '../src/api/pbl.mjs';
import { fetchNotesFeed } from '../src/api/note.mjs';
import { listAssets, getAsset, setAsset, removeAsset, assetsDir } from '../src/assets/store.mjs';
import { runGates, summarize } from '../src/gates/index.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

// 版本从 package.json 动态读取，避免 serverInfo 与包版本漂移（曾硬编码 0.2.0）。
const PKG_VERSION = (() => {
  try {
    return JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
  } catch {
    return '0.0.0-unknown';
  }
})();
const SERVER_INFO = { name: 'chaoxing-assistant', version: PKG_VERSION };

/* ----------------------------- 工具实现 ----------------------------- */

const tools = {
  cx_assets: {
    description:
      '用户 AI 的**资产库**：学分表 / 绩点公式 / 第二所学校的字段差异 / 课程别名。' +
      '这一层属于用户，不属于本项目 —— 项目**不内置**学分表、**不内置**绩点算法（各校不同，写死就是错的）。' +
      '先 list/get 看用户已经存了什么再决定问不问；确认后 set 存下来，下次直接用，不要每轮重新问。' +
      '**什么时候别用**：不要用它伪造学习数据；也不要把平台分数直接算成绩点 —— 绩点系数必须来自用户或校方。',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'get', 'set', 'rm', 'path'], description: '默认 list' },
        slug: { type: 'string', description: '资产 id（小写字母/数字/连字符）；get/set/rm 必填' },
        title: { type: 'string', description: '一句话标题（set 用；不填就用 slug）' },
        kind: {
          type: 'string',
          enum: ['gpa-formula', 'credit-table', 'school-delta', 'course-alias', 'note'],
          description: '资产类别（set 用，默认 note）',
        },
        body: { type: 'string', description: '正文（Markdown 纯文本，set 用）' },
        source: { type: 'string', enum: ['user', 'ai'], description: '谁给的：user=用户说的，ai=你推的' },
        confidence: { type: 'string', enum: ['stated', 'inferred'], description: 'stated=用户明确说过，inferred=你推断的' },
      },
      additionalProperties: false,
    },
    async run(args) {
      const action = args.action || 'list';
      if (action === 'path') return { ok: true, dir: assetsDir() };
      if (action === 'list') {
        const { items, broken } = listAssets();
        return { ok: true, dir: assetsDir(), count: items.length, items, broken };
      }
      if (action === 'get') {
        if (!args.slug) return { ok: false, reason: '需要 slug' };
        const r = getAsset(args.slug);
        if (!r.ok) return { ok: false, reason: r.reason };
        return { ok: true, asset: r.asset };
      }
      if (action === 'set') {
        const r = setAsset({
          slug: args.slug,
          title: args.title || args.slug,
          kind: args.kind || 'note',
          body: args.body,
          source: args.source || 'ai',
          confidence: args.confidence || 'stated',
        });
        return r.ok ? { ok: true, asset: r.asset, path: r.path } : { ok: false, reason: r.reason };
      }
      if (action === 'rm') {
        if (!args.slug) return { ok: false, reason: '需要 slug' };
        const r = removeAsset(args.slug);
        return r.ok ? { ok: true, removed: r.removed } : { ok: false, reason: r.reason };
      }
      return { ok: false, reason: `不认识的 action：${action}` };
    },
  },
  cx_status: {
    description: '检查登录态：本地 cookie 数量 + 一个鉴权接口的真实返回。出问题先跑它。 **不用于**：答业务数据（课程/成绩/进度）——它只回答「登没登」。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    async run() {
      const cookies = loadCookies();
      const res = await request('https://mooc1-api.chaoxing.com/mycourse/backclazzdata?view=json&rss=1', { cookies });
      return {
        authenticated: res.authenticated,
        cookieCount: Object.keys(cookies).length,
        status: res.status,
        hint: res.authenticated ? '会话可用' : '会话失效，请运行 cxstudy auth login',
      };
    },
  },

  cx_ext: {
    description: '查浏览器扩展到底装没装、装在哪台机器的哪个 profile、路径还在不在。 **不用于**：判断能否播放——路径在 ≠ 已注入，看 `cx_doctor` 的 extalive 行。' +
      '直接读 Chrome/Edge profile 的 Preferences 与 Secure Preferences，不弹 chrome://extensions。' +
      '用户问「扩展装好了吗」「为什么没反应」时先跑它：verdict=ready 才说明扩展真在生效。',
    inputSchema: {
      type: 'object',
      properties: {
        browser: { type: 'string', description: '只看某个浏览器：chrome / edge（默认两个都看）' },
      },
      additionalProperties: false,
    },
    async run(args) {
      const want = String(args.browser || '').toLowerCase();
      let roots = defaultRoots();
      if (want) roots = roots.filter((r) => r.browser.toLowerCase().includes(want));
      const r = scanExtensionStatus({ roots });
      return {
        verdict: r.summary.verdict,
        ok: r.summary.ok,
        found: r.found.map((f) => ({
          browser: f.browser,
          profile: f.profile,
          name: f.name,
          version: f.version,
          path: f.extPath,
          enabled: f.enabled,
          why: f.why,
        })),
        hint: r.summary.verdict === 'ready' ? '扩展已装好' : '没装或装坏了，见 docs/EXTENSION.md',
      };
    },
  },

  cx_courses: {
    description: '列出课程（courseId / classId / personId / 课程名 / 教师）。 **不用于**：当进度用——进度走 `cx_chapters` / `cx_stats`（要浏览器、慢）。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    async run() {
      const { authenticated, courses } = await listCourses();
      return { authenticated, count: courses.length, courses };
    },
  },

  cx_exams: {
    description: '考试安排（全校）。默认只返回**还没结束**的考试（未开始 + 进行中），按开始时间升序—— **不用于**：判断「今天要不要上课」——那是 `cx_schedule`，本工具只给考试。' +
      '用户说「我要考试了」时先跑这个。传 all=true 看全部历史考试。',
    inputSchema: {
      type: 'object',
      properties: {
        all: { type: 'boolean', description: 'true 则返回全部考试（含已结束）' },
      },
      additionalProperties: false,
    },
    async run(args) {
      const now = new Date();
      const r = args.all ? await listExams({ now }) : await pendingExams({ now });
      if (!r.ok) return { error: r.reason, evidence: r.evidence };

      // 同时给本地时间和 UTC：
      //   startLocal 给人/模型直接读（"2025-04-03 14:49"）
      //   start      给程序算差集（ISO 8601）
      // 只给 ISO 的话模型看到的是 06:49Z，容易被误读成早上六点。
      const fmtLocal = (d) => {
        if (!(d instanceof Date)) return null;
        const p = (n) => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
      };

      return {
        count: r.exams.length,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        exams: r.exams.map((e) => ({
          name: e.name,
          phase: e.phase, // upcoming | active | ended | unknown
          startLocal: fmtLocal(e.start),
          endLocal: fmtLocal(e.end),
          start: e.start ? e.start.toISOString() : null,
          end: e.end ? e.end.toISOString() : null,
          timeText: e.timeText,
          durationMin: e.durationMin,
          status: e.status,
          answerStatus: e.answerStatus,
          score: e.score,
        })),
        hint: r.exams.length
          ? undefined
          : '没有未结束的考试。传 all=true 看历史。注意：考试安排由学校录入，可能滞后。',
      };
    },
  },

  cx_materials: {
    description:
      '课程资料区。三种用法：①只给 courseId/classId → 列根目录；' +
      '②给 keyword → 递归搜索（匹配**完整路径**，所以搜「课件」能命中「课件PDF/xxx.pdf」）；' +
      '③再给 saveDir → 把搜到的文件下载到本地。' +
      '**③ 会写磁盘：下载前必须确认 saveDir 在哪个盘、要下多少文件、大概多大。**' +
      '不用于：读/解析下载下来的文件内容（PDF 用 pdf 技能、Word 用 docx、Excel 用 xlsx）。',
    inputSchema: {
      type: 'object',
      properties: {
        courseId: { type: 'number' },
        classId: { type: 'number' },
        personId: { type: 'number', description: '不传则自动从课程列表推断' },
        keyword: { type: 'string', description: '递归搜索的关键词，比对的是一整条路径' },
        saveDir: { type: 'string', description: '下载目标目录（需配合 keyword）' },
        maxDepth: { type: 'number', description: '递归层数，默认 3' },
      },
      required: ['courseId', 'classId'],
      additionalProperties: false,
    },
    async run(args) {
      const { courses } = await listCourses();
      const hit = courses.find((c) => String(c.courseId) === String(args.courseId));
      const course = {
        courseId: args.courseId,
        clazzId: args.classId,
        cpi: args.personId || hit?.personId,
      };

      if (args.keyword) {
        const r = await findMaterials(course, args.keyword, { maxDepth: args.maxDepth ?? 3 });
        if (!r.ok) return { error: r.reason };

        let downloaded = null;
        if (args.saveDir) {
          const files = r.hits.filter((h) => h.kind === 'file');
          downloaded = { dir: args.saveDir, ok: 0, failed: [] };
          for (const f of files) {
            const d = await downloadMaterial(course, f, args.saveDir);
            if (d.ok) downloaded.ok++;
            else downloaded.failed.push({ path: f.path, reason: d.reason });
          }
        }

        return {
          course: hit?.name || String(args.courseId),
          keyword: args.keyword,
          foldersScanned: r.scanned,
          count: r.hits.length,
          hits: r.hits.map((h) => ({ kind: h.kind, type: h.type, path: h.path, downloadable: h.downloadable })),
          downloaded,
        };
      }

      const r = await listMaterials(course);
      if (!r.ok) return { error: r.reason, evidence: r.evidence };
      return {
        course: hit?.name || String(args.courseId),
        count: r.items.length,
        items: r.items.map((i) => ({ kind: i.kind, type: i.type, name: i.name, downloadable: i.downloadable })),
        hint: '加 keyword 递归搜；再加 saveDir 一起下载',
      };
    },
  },

  cx_handout: {
    description:
      '**把一门课的课件整理成「给 AI 的材料包」**：自动搜课件 → 下载 → 抽正文 → 组装成一份 Markdown' +
      '（含「怎么答」的指令 + 「没依据就说没写」的边界 + 题目与答案）。' +
      '**用户说「帮我准备 XX 课的材料 / 这门课我该怎么复习」时直接调它**——不要让用户复制粘贴，也不要自己配 AI。' +
      '跑完把返回的 markdown **当作你已经读过的材料**来回答用户的问题。' +
      '⚠️ 会写磁盘（下到系统临时目录）且可能跑 1-2 分钟；抽不出正文的文件列在 skipped 里，不静默吞。' +
      '**不用于**：只要一份文件或只要目录清单时（那是 `cx_materials`）；也不用于跨课批量——一次一门课，否则时间和磁盘都爆。',
    inputSchema: {
      type: 'object',
      properties: {
        courseId: { type: 'number' },
        classId: { type: 'number' },
        personId: { type: 'number', description: '不传则自动从课程列表推断' },
        maxChars: { type: 'number', description: '正文上限，默认 60000' },
      },
      required: ['courseId', 'classId'],
      additionalProperties: false,
    },
    async run(args) {
      const path = await import('node:path');
      const os = await import('node:os');
      const { courses } = await listCourses();
      const hit = courses.find((c) => String(c.courseId) === String(args.courseId));
      const course = { courseId: args.courseId, clazzId: args.classId, cpi: args.personId || hit?.personId };

      const r = await findMaterials(course, '课件', { maxDepth: 3 });
      if (!r.ok) return { error: r.reason };
      const files = r.hits.filter((h) => h.kind === 'file');
      if (!files.length) return { error: '这门课没搜到课件（关键词「课件」）', hits: r.hits.length };

      const dir = path.join(os.tmpdir(), `cxstudy-handout-${Date.now()}`);
      fs.mkdirSync(dir, { recursive: true });
      const texts = [];
      const skipped = [];
      for (const f of files) {
        const d = await downloadMaterial(course, f, dir);
        if (!d.ok) {
          skipped.push({ path: f.path, reason: d.reason });
          continue;
        }
        const e = extractFile(d.path);
        if (!e.ok || !e.text) {
          skipped.push({ path: f.path, reason: `抽取失败：${e.reason || e.kind || '空正文'}` });
          continue;
        }
        texts.push({ name: path.basename(d.path), text: e.text });
      }
      if (!texts.length) return { error: '课件都下载/抽取失败了', skipped };

      const md = buildHandout({ files: texts, course: hit?.name || '', maxChars: args.maxChars ?? 60000 });
      return {
        ok: true,
        course: hit?.name || '',
        files: texts.length,
        skipped,
        chars: md.length,
        hint: '这是一份给 AI 的材料包；你可以直接基于它回答用户的问题。用户要文件的话，把 markdown 存成 .md 给他。',
        markdown: md,
      };
    },
  },

  cx_schedule: {
    description: '课表。默认返回当前周的安排（含真实日期、节次时间、教室、教师）。 **不用于**：查作业截止或考试——作业走 `cx_notices(onlyWork)`，考试走 `cx_exams`。' +
      '传 week 看某一周；传 icsDir 则把全学期导出成 .ics 日历文件（可在手机日历里导入）。',
    inputSchema: {
      type: 'object',
      properties: {
        week: { type: 'number', description: '看第几周；不传则当前周' },
        icsDir: { type: 'string', description: '传了就把全学期导出到这个目录（生成 .ics）' },
        fromWeek: { type: 'number', description: '导出时的起始周（可选）' },
        toWeek: { type: 'number', description: '导出时的结束周（可选）' },
      },
      additionalProperties: false,
    },
    async run(args) {
      const r = await fetchSchedule(request, args.week);
      if (!r.ok) return { error: r.reason };

      const { meta, lessons } = r;
      const occ = expandOccurrences(meta, lessons);
      const targetWeek = args.week || meta.currentWeek;

      const result = {
        semester: meta.semesterLabel,
        currentWeek: meta.currentWeek,
        firstWeekDate: meta.firstWeekDate ? meta.firstWeekDate.toISOString() : null,
        sectionTimes: meta.sectionTimes.map((s) => `${s.startText}-${s.endText}`),
        lessonCount: lessons.length,
        week: targetWeek,
        weekText: formatWeek(occ, { week: targetWeek }) || '（这周没有课）',
      };

      if (args.icsDir) {
        const fs = await import('node:fs');
        const path = await import('node:path');
        const name = `课程表-${meta.schoolYear || ''}${meta.semester ? 'S' + meta.semester : ''}`.trim();
        const dest = path.join(args.icsDir, `${name}.ics`);
        const picked = expandOccurrences(meta, lessons, {
          fromWeek: args.fromWeek || undefined,
          toWeek: args.toWeek || undefined,
        });
        const noTime = picked.filter((o) => o.startMin == null).length;
        fs.mkdirSync(args.icsDir, { recursive: true });
        fs.writeFileSync(dest, toICS(picked, { name }), 'utf8');
        result.ics = { path: dest, events: picked.length, skippedNoTime: noTime };
      } else {
        result.hint = '传 icsDir 可导出全学期 .ics；传 week 可看指定周';
      }

      return result;
    },
  },

  cx_notices: {
    description: '学习通通知中心。传 onlyWork=true 只返回**作业/考试入口**（含可直接打开的 url）—— **不用于**：查分数——通知只有文案与入口，成绩走 `cx_score`。' +
      '作业列表接口需要动态签名很难调，但通知的附件里已经带了作业入口，这是拿作业清单的兜底通路。' +
      '传 all=true 翻页拉更多（默认只拉第一页 20 条）。',
    inputSchema: {
      type: 'object',
      properties: {
        onlyWork: { type: 'boolean', description: 'true 则只返回作业/考试入口' },
        all: { type: 'boolean', description: 'true 则翻页拉更多' },
        maxPages: { type: 'number', description: 'all=true 时最多翻几页，默认 5' },
      },
      additionalProperties: false,
    },
    async run(args) {
      const r = args.all
        ? await fetchAllNotices(request, { maxPages: args.maxPages ?? 5 })
        : await fetchNoticesPage(request);
      if (!r.ok) return { error: r.reason };

      if (args.onlyWork) {
        const works = pickWorkItems(r.notices);
        return {
          count: works.length,
          works: works.map((w) => ({
            kind: w.kind, // work | exam
            title: w.title,
            courseName: w.courseName,
            courseId: w.courseId,
            clazzId: w.clazzId,
            start: w.startTime instanceof Date ? w.startTime.toISOString() : null,
            url: w.url,
            isRead: w.isRead,
          })),
          hint: works.length ? undefined : '通知里没有作业/考试入口',
        };
      }

      const unread = r.notices.filter((n) => !n.isRead).length;
      return {
        count: r.notices.length,
        unread,
        pages: r.pages ?? 1,
        hasMore: r.hasMore,
        notices: r.notices.map((n) => ({
          courseName: n.courseName,
          title: n.title,
          sender: n.sender,
          isRead: n.isRead,
          insertTime: n.insertTime ? n.insertTime.toISOString() : null,
          attachmentCount: n.attachments.length,
          attachmentBroken: n.attachmentBroken || undefined,
        })),
        hint: r.hasMore ? '还有更早的通知，传 all=true 翻页' : undefined,
      };
    },
  },

  cx_chapters: {
    description: '列出某门课的章节知识点与「已完成任务点」进度。需要浏览器，约 10 秒。 **不用于**：只要课程名时——它要开浏览器约 10 秒；课程清单用 `cx_courses`。',
    inputSchema: {
      type: 'object',
      properties: {
        courseId: { type: 'number' },
        classId: { type: 'number' },
        personId: { type: 'number', description: '不传则自动从课程列表推断' },
      },
      required: ['courseId', 'classId'],
      additionalProperties: false,
    },
    async run(args) {
      const cookies = loadCookies();
      const { courses } = await listCourses({ cookies });
      const personId =
        args.personId || courses.find((c) => String(c.courseId) === String(args.courseId))?.personId;
      if (!personId) return { error: '无法确定 personId，请显式传入' };

      const session = await ChromeSession.launch({ headless: true, cookies });
      try {
        const data = await listChapters(session, {
          courseId: args.courseId,
          classId: args.classId,
          personId,
        });
        // 与 CLI 共用 summarizeChapters：ok 的语义只能有一处定义，
        // 否则「0 个且说不清」在 CLI 是 ok:false、在 MCP 是 ok:true（正是评审 P1 #2）。
        return { personId, ...summarizeChapters(data) };
      } finally {
        await session.close();
      }
    },
  },

  cx_stats: {
    description: '课程进度统计：我的排名 / 任务完成数 / 讨论数 / 章节学习次数 / 学习天数 + 全班总人数（只读）。 **不用于**：替代逐章进度——它给聚合数字，具体哪节没看完要走 `cx_chapters`。' +
      '这是**进度统计，不是分数/绩点**——分数要老师发布成绩后才看得到。需要浏览器，约 10 秒。',
    inputSchema: {
      type: 'object',
      properties: {
        courseId: { type: 'number' },
        classId: { type: 'number' },
        personId: { type: 'number', description: '不传则自动从课程列表推断' },
      },
      required: ['courseId', 'classId'],
      additionalProperties: false,
    },
    async run(args) {
      const cookies = loadCookies();
      const { courses } = await listCourses({ cookies });
      const personId =
        args.personId || courses.find((c) => String(c.courseId) === String(args.courseId))?.personId;
      if (!personId) return { error: '无法确定 personId，请显式传入' };

      const session = await ChromeSession.launch({ headless: true, cookies });
      try {
        const s = await fetchCourseStats(session, {
          courseId: args.courseId,
          classId: args.classId,
          personId,
        });
        return s.ok ? s : { error: s.reason };
      } finally {
        await session.close();
      }
    },
  },

  cx_signin: {
    description:
      '签到/课堂活动状态（只读）：进行中活动 + 已结束历史（类型/子类型/结束时间）。需要浏览器，约 10 秒。' +
      '**不用于代签**——不碰位置/二维码/手势校验；签到要本人按老师要求完成。' +
      '**用户问「今天签到了吗」「有没有签到活动」时调它。**',
    inputSchema: {
      type: 'object',
      properties: {
        courseId: { type: 'number' },
        classId: { type: 'number' },
      },
      required: ['courseId', 'classId'],
      additionalProperties: false,
    },
    async run(args) {
      const cookies = loadCookies();
      const session = await ChromeSession.launch({ headless: true, cookies });
      try {
        const s = await fetchSignin(session, { courseId: args.courseId, classId: args.classId });
        return s.ok ? s : { error: s.reason };
      } finally {
        await session.close();
      }
    },
  },

  cx_doctor: {
    description: '能力自检：登录/课程/章节/统计/签到各跑一次真实请求，返回 pass/skip/fail 三态表。 **不用于**：当业务数据源——它跑探针、返回三态，不做业务查询。' +
      'skip = 判不了/没给参数，不是失败；fail 才是入口坏了。给 courseId/classId 时连浏览器类入口一起跑。' +
      '与 CLI `cxa doctor` 同一套行（env/auth/versions/host/extension/courses/chapters/stats/signin）；' +
      'CLI 那侧还多探 extalive / today / pbl / inbox —— 前一个要读本机心跳证据，后三个在本服务里是独立工具' +
      '（cx_today / cx_pbl / cx_inbox），doctor 不重复开浏览器。**没这一行不等于这一项没问题**。',
    inputSchema: {
      type: 'object',
      properties: {
        courseId: { type: 'number' },
        classId: { type: 'number' },
        personId: { type: 'number' },
      },
      additionalProperties: false,
    },
    async run(args) {
      const rows = [];
      const add = (id, status, detail) => rows.push({ id, status, detail });
      const cookies = loadCookies();
      let hasCookie = false;
      try {
        hasCookie = Object.keys(cookies || {}).length > 0;
      } catch {
        hasCookie = false;
      }

      try {
        const gates = await runGates({ only: ['env', 'auth'], context: { cookies } });
        for (const g of gates) add(g.id, g.status, g.message);
      } catch (e) {
        add('env', 'fail', '运行环境门异常: ' + e.message);
      }

      // 与 CLI 的 `cxa doctor` 保持一致：桌面客户端与引擎是两个独立产物，
      // 版本不一致会表现成「你说有这功能，我这没有」。AI 只调这个工具，也得看得到。
      try {
        const engineVersion = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
        const li = await launcherInfo({ dir: launcherDataDir() });
        const drift = versionDrift(li && li.version, engineVersion);
        if (drift.state === 'same') add('versions', 'pass', `引擎 ${engineVersion} · 客户端 ${li.version}（一致）`);
        else if (drift.state === 'unknown') add('versions', 'skip', `引擎 ${engineVersion} · 客户端版本取不到（客户端没开）—— 判不了，不是没问题`);
        else add('versions', 'fail', drift.hint);
      } catch (e) {
        add('versions', 'skip', '版本对齐检查失败: ' + e.message);
      }

      // host + extension 与 CLI 的 `cxa doctor` 对齐：AI 在动浏览器之前最该知道的两件事
      // ——「这台机器能不能托管播」和「扩展在不在、是不是这一版」。
      //
      // **extension 行必须和 CLI 一样带守卫**：CLI 只在「不是云端/沙箱」时才探扩展
      // （云环境里没有用户的 Chrome，探了也没意义）。第一版 MCP 无条件加，
      // 于是 ubuntu CI 上出现「只有 MCP 有 extension」——doctor-parity 门当场把它抓出来。
      let envInfo = null;
      try {
        envInfo = describeBrowserEnv();
        add(
          'host',
          envInfo.likelyCloud ? 'fail' : 'pass',
          envInfo.likelyCloud
            ? `云端/沙箱（${envInfo.sandboxType || envInfo.platform}）：让用户在**自己的电脑**上跑，不要在这里播`
            : `本机（${envInfo.platform}）`,
        );
      } catch (e) {
        add('host', 'fail', '宿主判定异常: ' + e.message);
      }

      try {
        if (envInfo && envInfo.likelyCloud) {
          // 与 CLI 一致：云环境里不加 extension 行（不是漏，是这一项无从探起）
        } else {
          const ext = scanExtensionStatus();
          const ready = (ext.found || []).filter((r) => r.ok).length;
          let detail = ready ? `${ready} 个 profile 已挂扩展且路径有效` : '没挂扩展或路径失效：让用户跑 `cxa ext doctor`';
          let status = ready ? 'pass' : 'fail';
          if (ready) {
            try {
              const bundled = JSON.parse(fs.readFileSync(new URL('../extension/manifest.json', import.meta.url), 'utf8')).version;
              // 与 CLI 同一套取版本逻辑：Preferences 里的 manifest.version 优先，路径目录名兜底
              const { versions: installed, unknown } = installedExtensionVersions(ext.found);
              if (!installed.length) detail += unknown ? ' · 版本未知（读不到 manifest.version，目录名也不是版本号）' : ' · 版本未知（读不到版本字段）';
              else if (installed.includes(bundled)) detail += ` · v${bundled}` + (unknown ? `（另有 ${unknown} 个 profile 读不到版本）` : '');
              else {
                status = 'fail';
                detail += ` · 已装 v${installed.join('/')} ≠ 仓库 v${bundled}：让用户在 chrome://extensions 重载`;
              }
            } catch {
              /* 读不到 extension/manifest.json 就不比版本 */
            }
          }
          add('extension', status, detail);
        }
      } catch (e) {
        add('extension', 'skip', '扩展扫描失败: ' + e.message);
      }

      if (hasCookie) {
        try {
          const { courses } = await listCourses({ cookies });
          add('courses', 'pass', `${courses.length} 门课`);
        } catch (e) {
          add('courses', 'fail', e.message);
        }
      } else {
        add('courses', 'skip', '未登录');
      }

      if (!args.courseId || !args.classId) {
        add('chapters', 'skip', '未给 courseId/classId');
        add('stats', 'skip', '未给 courseId/classId');
        add('signin', 'skip', '未给 courseId/classId');
      } else if (!hasCookie) {
        add('chapters', 'skip', '未登录');
        add('stats', 'skip', '未登录');
        add('signin', 'skip', '未登录');
      } else {
        let personId = args.personId;
        try {
          const { courses } = await listCourses({ cookies });
          personId =
            personId || courses.find((c) => String(c.courseId) === String(args.courseId))?.personId;
        } catch {
          /* 缺 personId 时后续会如实报错 */
        }
        const session = await ChromeSession.launch({ headless: true, cookies });
        try {
          try {
            const d = await listChapters(session, {
              courseId: args.courseId,
              classId: args.classId,
              personId,
            });
            add('chapters', 'pass', `${d.chapters.length} 个知识点`);
          } catch (e) {
            add('chapters', 'fail', e.message);
          }
          try {
            const s = await fetchCourseStats(session, {
              courseId: args.courseId,
              classId: args.classId,
              personId,
            });
            add(
              'stats',
              s.ok ? 'pass' : 'fail',
              s.ok ? `排名 ${s.myRank}/${s.totalStudents}` : s.reason,
            );
          } catch (e) {
            add('stats', 'fail', e.message);
          }
          try {
            const s = await fetchSignin(session, {
              courseId: args.courseId,
              classId: args.classId,
            });
            add(
              'signin',
              s.ok ? 'pass' : 'fail',
              s.ok ? `进行中 ${s.ongoing.length} · 已结束 ${s.finished.length}` : s.reason,
            );
          } catch (e) {
            add('signin', 'fail', e.message);
          }
        } finally {
          await session.close();
        }
      }

      return { ok: !rows.some((r) => r.status === 'fail'), rows };
    },
  },

  cx_today: {
    description:
      '今日聚合：今天课表 + 最近考试 + 待办/作业（通知附件）+（可选 courseId/classId 时）签到状态。' +
      '每个来源失败只进 warnings，不会让整条失败。' +
      '**不用于**：逐章学习进度与资料清单——它只答「今天要做什么」；进度走 `cx_chapters`，资料走 `cx_materials`。',
    inputSchema: {
      type: 'object',
      properties: {
        courseId: { type: 'number', description: '给了才查签到' },
        classId: { type: 'number' },
        personId: { type: 'number' },
      },
      additionalProperties: false,
    },
    async run(args) {
      return fetchToday({ courseId: args.courseId, classId: args.classId, personId: args.personId });
    },
  },

  cx_dash: {
    description:
      '跨课进度一屏：每门课「已完成任务点 x/y」，按「剩余多的排前面」，读不到的课单列原因（不等于已完成）。' +
      '每门课要开一次章节页（约 2-4 秒），所以默认只扫前 limit 门。**不用于**逐章明细（那用 cx_chapters）。',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'number', description: '扫前几门课，默认 20；要全部传 all=true' },
        all: { type: 'boolean', description: 'true = 扫全部课程（54 门约 2 分钟）' },
        waitMs: { type: 'number', description: '每门课等待毫秒，默认 2000' },
      },
      additionalProperties: false,
    },
    async run(args) {
      const { courses } = await listCourses({ cookies: loadCookies() });
      const limit = Math.max(1, Number(args.limit || 20));
      const targets = args.all ? courses : courses.slice(0, limit);
      const waitMs = Math.max(1000, Number(args.waitMs || 2000));
      const session = await ChromeSession.launch({ headless: true, cookies: loadCookies() });
      const rows = [];
      try {
        for (const c of targets) {
          try {
            const r = await listChapters(session, {
              courseId: c.courseId,
              classId: c.clazzId || c.classId,
              personId: c.personId || c.cpi,
              waitMs,
            });
            rows.push({
              courseId: c.courseId,
              name: c.name,
              done: r.progress ? r.progress.done : null,
              total: r.progress ? r.progress.total : null,
              error: r.progress ? null : r.reason || '页面上没有「已完成任务点」字样',
            });
          } catch (e) {
            rows.push({ courseId: c.courseId, name: c.name, done: null, total: null, error: e.message });
          }
        }
      } finally {
        await session.close();
      }
      const { rows: sorted, summary } = rankDash(rows);
      return {
        ok: true,
        scanned: targets.length,
        totalCourses: courses.length,
        summary,
        courses: sorted.map((r) => ({
          courseId: r.courseId,
          name: r.name,
          done: r.done,
          total: r.total,
          remaining: r.remaining,
          error: r.error || null,
        })),
      };
    },
  },

  cx_launcher: {
    description:
      '读「超星小助手」桌面客户端（exe）的现状：版本、pid、登录方式、已选课程、播放进度、最近刷新时间。' +
      '数据来自本机 127.0.0.1:8799/status，取不到再读 launcher-status.json（会带 ageMs/stale）。' +
      '**什么时候别用**：想拿课程/作业/成绩数据请用 cx_courses/cx_work 等业务工具——这个只报客户端状态。' +
      '读不到时返回 ok:false + reason，**不代表客户端没在跑**。',
    inputSchema: {
      type: 'object',
      properties: {
        log: { type: 'boolean', description: '附带客户端日志尾部 20 行' },
      },
      additionalProperties: false,
    },
    async run(args) {
      const { launcherInfo, readHttpLog, DEFAULT_PORT } = await import('../src/api/launcher-info.mjs');
      const { homeDir } = await import('../src/paths.mjs');
      const nodePath = await import('node:path');
      const localApp = process.env.LOCALAPPDATA || '';
      const port = DEFAULT_PORT;
      let info = null;
      for (const dir of [nodePath.join(localApp, 'cxstudy'), homeDir()]) {
        info = await launcherInfo({ dir, port });
        if (info.ok) break;
      }
      if (!info) info = await launcherInfo({ port });
      if (args && args.log && info.ok) {
        const text = await readHttpLog({ port });
        info.logTail = text.trim().split(/\r?\n/).slice(-20);
      }
      return info;
    },
  },

  cx_push: {
    description: '「超星小助手」的回传通道（AI 可自己配，不用人点界面）。action=status/set/off/test。 **不用于**：给同学发消息——这是推给你自己的简报通道，不是群发/私信。' +
      'set 需要 url（http/https）；off 清空；test 让客户端立刻发一条测试事件。' +
      '地址只写本机 launcher.json，不进报告/事件；返回里只给 host，不回显完整地址。' +
      '客户端没开时 set/off 仍会改配置文件，下次启动生效；test 必须先开客户端。',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['status', 'set', 'off', 'test'], description: '默认 status' },
        url: { type: 'string', description: 'set 用：接收端 http(s) 地址' },
      },
      additionalProperties: false,
    },
    async run(args) {
      const push = await import('../src/api/launcher-push.mjs');
      const action = (args && args.action) || 'status';
      if (action === 'set') return push.setPushUrl(args && args.url);
      if (action === 'off') return push.clearPushUrl();
      if (action === 'test') return push.testPush();
      return push.pushStatus();
    },
  },

  cx_wrongs: {
    description: '错题本（本地 JSONL）：action=add/due/list/review/stats。Leitner 1-3-7-15-30 天排期。 **不用于**：自动收题——题目要用 `cx_quiz` dump 取出后再 add，它只做排期。' +
      '**不自动抓题**——学习通只给总分不给逐题对错，所以错题靠调用方记录，不编数据。',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['add', 'due', 'list', 'review', 'stats'], description: '默认 due' },
        course: { type: 'string', description: '课程名（add/list 用）' },
        q: { type: 'string', description: '题干（add 必填）' },
        right: { type: 'string', description: '正确答案' },
        mine: { type: 'string', description: '当时选的' },
        note: { type: 'string', description: '错因' },
        key: { type: 'string', description: 'review 用：题目 key' },
        correct: { type: 'boolean', description: 'review 用：true=记住了' },
      },
      additionalProperties: false,
    },
    async run(args) {
      // 懒加载：错题本是纯本地文件，不参与启动路径
      const wrongsApi = await import('../src/api/wrongs.mjs');
      const { homeDir } = await import('../src/paths.mjs');
      const nodePath = await import('node:path');
      const { addWrong, readWrongs, foldWrongs, dueWrongs, wrongStats, reviewWrong } = wrongsApi;
      const file = nodePath.join(homeDir(), 'wrongs.jsonl');
      const records = foldWrongs(readWrongs(file).records);
      const action = String(args.action || 'due').toLowerCase();
      if (action === 'add') {
        if (!args.q) return { ok: false, reason: '需要 q（题干）' };
        const r = addWrong(file, {
          course: args.course || '',
          q: args.q,
          right: args.right || '',
          mine: args.mine || '',
          note: args.note || '',
        });
        return r.ok ? { ok: true, added: r.added, key: r.key, record: r.record || r.existing } : r;
      }
      if (action === 'review') {
        if (!args.key) return { ok: false, reason: '需要 key' };
        if (typeof args.correct !== 'boolean') return { ok: false, reason: '需要 correct（true/false）' };
        return reviewWrong(file, args.key, args.correct);
      }
      if (action === 'list') {
        const rows = args.course ? records.filter((r) => String(r.course).includes(args.course)) : records;
        return { ok: true, total: rows.length, wrongs: rows };
      }
      if (action === 'stats') return { ok: true, ...wrongStats(records) };
      return { ok: true, ...dueWrongs(records) };
    },
  },

  cx_work: {
    description:
      '作业列表（只读）：状态（待做/待批阅/已完成/已过期）+ 分数 + 开始/截止时间。需要浏览器，约 10 秒。' +
      '**不用于代做作业**——只读列表。',
    inputSchema: {
      type: 'object',
      properties: {
        courseId: { type: 'number' },
        classId: { type: 'number' },
        personId: { type: 'number', description: '不传则自动从课程列表推断' },
        dueHours: {
          type: 'number',
          description:
            '只要「N 小时内到期且没过期」的作业（等价于 CLI 的 --due --hours N）。不传=返回全部；' +
            '传了就给每条算 dueText（还剩 X 小时/已过期），并按剩余时间升序。',
        },
      },
      required: ['courseId', 'classId'],
      additionalProperties: false,
    },
    async run(args) {
      const cookies = loadCookies();
      const { courses } = await listCourses({ cookies });
      const personId =
        args.personId || courses.find((c) => String(c.courseId) === String(args.courseId))?.personId;
      if (!personId) return { error: '无法确定 personId，请显式传入' };
      const session = await ChromeSession.launch({ headless: true, cookies });
      try {
        const r = await fetchWorkList(session, {
          courseId: args.courseId,
          classId: args.classId,
          personId,
        });
        if (!r.ok) return { error: r.reason };
        // dueHours：给每条算「还剩多久」，只留窗口内的。CLI 的 --due 用同一套纯函数，
        // 两边不能各写一套时间算法（那是第二次实现同一件事）。
        if (args.dueHours != null) {
          const now = Date.now();
          const works = r.works
            .filter((w) => isDueSoon(w.endAt, now, args.dueHours))
            .map((w) => ({ ...w, dueText: formatDue(w.endAt, now) }))
            .sort((a, b) => parseDeadline(a.endAt) - parseDeadline(b.endAt));
          return { ...r, works, dueHours: args.dueHours, all: r.works.length };
        }
        return r;
      } finally {
        await session.close();
      }
    },
  },

  cx_examlist: {
    description:
      '课程考试列表（只读）：状态（待考试/待批阅/已完成/已过期）+ 分数 + 考试时间。需要浏览器，约 10 秒。' +
      '**不用于代考**——只读列表。',
    inputSchema: {
      type: 'object',
      properties: {
        courseId: { type: 'number' },
        classId: { type: 'number' },
        personId: { type: 'number', description: '不传则自动从课程列表推断' },
      },
      required: ['courseId', 'classId'],
      additionalProperties: false,
    },
    async run(args) {
      const cookies = loadCookies();
      const { courses } = await listCourses({ cookies });
      const personId =
        args.personId || courses.find((c) => String(c.courseId) === String(args.courseId))?.personId;
      if (!personId) return { error: '无法确定 personId，请显式传入' };
      const session = await ChromeSession.launch({ headless: true, cookies });
      try {
        const r = await fetchExamList(session, {
          courseId: args.courseId,
          classId: args.classId,
          personId,
        });
        return r.ok ? r : { error: r.reason };
      } finally {
        await session.close();
      }
    },
  },

  cx_score: {
    description: '成绩汇总（只读）：作业分 + 考试分（条数/有分/均值/最高/最低 + 待做·待批·过期）。 **不用于**：算绩点——学分表/绩点公式各校不同，走 `cx_assets` 由用户提供。' +
      '只含已发布到学生会话的分数；**加权/绩点不在页面里，不编**。需要浏览器，约 20 秒。',
    inputSchema: {
      type: 'object',
      properties: {
        courseId: { type: 'number' },
        classId: { type: 'number' },
        personId: { type: 'number', description: '不传则自动从课程列表推断' },
      },
      required: ['courseId', 'classId'],
      additionalProperties: false,
    },
    async run(args) {
      const cookies = loadCookies();
      const { courses } = await listCourses({ cookies });
      const personId =
        args.personId || courses.find((c) => String(c.courseId) === String(args.courseId))?.personId;
      if (!personId) return { error: '无法确定 personId，请显式传入' };
      const session = await ChromeSession.launch({ headless: true, cookies });
      try {
        const r = await fetchScoreSummary(session, {
          courseId: args.courseId,
          classId: args.classId,
          personId,
        });
        return r.ok ? r : { error: r.reason };
      } finally {
        await session.close();
      }
    },
  },

  cx_notes: {
    description:
      '读「笔记」动态页（只读）：标题 / 摘要 / 作者 / 所在笔记本 / 创建时间 / 原文链接。' +
      '走浏览器（个人空间左侧点「笔记」，只认真实鼠标事件），约 15 秒。' +
      '**不用于写笔记**——本项目只读；**也不用于代写作业**。',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'number', description: '最多返回几条，默认 20' },
      },
      additionalProperties: false,
    },
    async run(args) {
      const session = await ChromeSession.launch({ headless: true, cookies: loadCookies() });
      try {
        const r = await fetchNotesFeed(session);
        if (!r.ok) return { ok: false, reason: r.reason, notes: [] };
        const limit = args.limit || 20;
        return {
          ok: true,
          total: r.total,
          sourceUrl: r.sourceUrl,
          notes: r.notes.slice(0, limit),
          note: r.total > limit ? `还有 ${r.total - limit} 条未返回，加大 limit` : undefined,
        };
      } finally {
        await session.close().catch(() => {});
      }
    },
  },
  cx_inbox: {
    description: '收件箱 / 站内信（只读）：标题 / 时间 / 发件人 / 群发已读统计。需要浏览器，约 10 秒。 **不用于**：替代 `cx_notices`——inbox 是站内信（人发的），notices 是通知中心（系统/老师）。' +
      '**不代发、不标已读、不删信**。默认只读首屏；传 pages>1 会点「加载更多」继续翻' +
      '（有界：点了没新消息就停，不会无限点）。pagesRead=实际翻了几页，hasMore=还有没有。',
    inputSchema: {
      type: 'object',
      properties: {
        pages: {
          type: 'number',
          description: '翻几页（默认 1 = 只读首屏）。实测 --pages 3 能从 20 条读到 59 条。',
        },
      },
      additionalProperties: false,
    },
    async run(args) {
      const cookies = loadCookies();
      const session = await ChromeSession.launch({ headless: true, cookies });
      try {
        const r = await fetchInbox(session, { pages: Number(args && args.pages) || 1 });
        return r.ok ? r : { error: r.reason };
      } finally {
        await session.close();
      }
    },
  },

  cx_pbl: {
    description: '分组任务(PBL)列表（只读）：无任务返回 hasTasks=false；有任务返回页面原文（**结构未验证，不假解析**）。 **不用于**：指望它解析任务内容——结构未验证，只回原文，结论要人看原文。' +
      '约 10 秒。',
    inputSchema: {
      type: 'object',
      properties: {
        courseId: { type: 'number' },
        classId: { type: 'number' },
        personId: { type: 'number', description: '不传则自动从课程列表推断' },
      },
      required: ['courseId', 'classId'],
      additionalProperties: false,
    },
    async run(args) {
      const cookies = loadCookies();
      const { courses } = await listCourses({ cookies });
      const personId =
        args.personId || courses.find((c) => String(c.courseId) === String(args.courseId))?.personId;
      if (!personId) return { error: '无法确定 personId，请显式传入' };
      const session = await ChromeSession.launch({ headless: true, cookies });
      try {
        const r = await fetchPbl(session, {
          courseId: args.courseId,
          classId: args.classId,
          personId,
        });
        return r.ok ? r : { error: r.reason };
      } finally {
        await session.close();
      }
    },
  },

  cx_play: {
    description:
      '后台静默连播视频：只播 video 类型，题目/文档跳过并登记，全程静音。耗时≈视频总时长，不会加速。注意：播放成功不等于平台记账（详见 docs/PROGRESS-FINDINGS.md）。' +
      '**写类工具：会真实播放并写学习记录，执行前必须先告诉用户「要播哪门课/多少视频/大约几分钟」并得到确认。**' +
      '不用于：想「快速刷完」——它不会加速；想「只看看有什么视频」——那用 cx_chapters。' +
      '**用户说「帮我播」「挂一下这门课」「把视频过一下」时调它。**',
    inputSchema: {
      type: 'object',
      properties: {
        courseId: { type: 'number' },
        classId: { type: 'number' },
        personId: { type: 'number' },
        knowledgeId: { type: 'number', description: '只播单个知识点时传' },
        limit: { type: 'number', description: '最多处理几个知识点（0 或省略=全部）' },
        rate: { type: 'number', description: '播放倍率，默认 1.0' },
        testSeconds: {
          type: 'number',
          description:
            '试播：每个视频只播 N 秒就停（等价 CLI 的 --test-seconds）。' +
            '用于「先确认能不能播」，**不会完成任务点**——结果会单独放在 partial 里，不计入 played。',
        },
        dryRun: { type: 'boolean', description: '只列出将播什么，不实际播放' },
      },
      required: ['courseId', 'classId'],
      additionalProperties: false,
    },
    async run(args) {
      const cookies = loadCookies();
      const { courses } = await listCourses({ cookies });
      const personId =
        args.personId || courses.find((c) => String(c.courseId) === String(args.courseId))?.personId;
      if (!personId) return { error: '无法确定 personId，请显式传入' };

      const session = await ChromeSession.launch({ headless: true, cookies });
      try {
        const data = await listChapters(session, {
          courseId: args.courseId,
          classId: args.classId,
          personId,
        });

        let targets = data.chapters;
        if (args.knowledgeId) {
          targets = targets.filter((c) => String(c.knowledgeId) === String(args.knowledgeId));
        }
        if (args.limit > 0) targets = targets.slice(0, args.limit);

        if (args.dryRun) {
          return {
            dryRun: true,
            progress: data.progress,
            willProcess: targets.map((c) => ({ knowledgeId: c.knowledgeId, title: c.title })),
          };
        }

        const played = [];
        const partial = [];
        const skipped = [];
        const failed = [];
        const rate = Number(args.rate) || 1.0;

        for (const item of targets) {
          const result = await playKnowledge(session, {
            courseId: args.courseId,
            classId: args.classId,
            personId,
            knowledgeId: Number(item.knowledgeId),
            rate,
            testSeconds: Number(args.testSeconds) || 0,
          });
          const record = { knowledgeId: item.knowledgeId, title: item.title, ...result };
          if (result.status === 'played') played.push(record);
          else if (result.status === 'partial') partial.push(record);
          else if (result.status === 'skipped') skipped.push(record);
          else failed.push(record);
        }

        return {
          progressBefore: data.progress,
          played,
          partial,
          skipped,
          failed,
          tested: Number(args.testSeconds) || 0,
          note: '播放完成不代表平台会记入进度；请自行在 App 里核对。',
        };
      } finally {
        await session.close();
      }
    },
  },

  cx_quiz: {
    description:
      '作业/测验取题与交答案。题目文字被平台私有字体混淆，**取到的是每题一张截图**，不是题干文本。' +
      'action=dump 会把题抓下来、截图、并写 `HELP.json` 到 .cxstudy-questions/quiz-<kid>/；' +
      '你的 AI 读图后把答案写进同目录的 `ANSWERS.json`，再用 action=submit 交回去。' +
      '`mode=save` 只点「暂时保存」（不评分、可撤回）；`mode=submit` 才真提交（不可逆）。' +
      '**写类工具：mode=submit 会真实提交作业，执行前必须先向用户确认答案内容。**' +
      '**用户说「帮我交作业」「答一下这套题」「这套题怎么做」时调它（先 dump 取题）。**' +
      '不用于：想看题目文字（没有，只有图）；想自动答题（本工具不内置 LLM，实测这类图题正确率 60-70%，成绩敏感的课别全自动）。',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['dump', 'submit'], description: 'dump 取题 / submit 交答案' },
        courseId: { type: 'number' },
        classId: { type: 'number' },
        personId: { type: 'number', description: '可选，不给则从课程列表查' },
        kid: { type: 'number', description: '知识点 id（章节里的 knowledgeId）' },
        answers: {
          type: 'object',
          description: '仅 submit：{ "1": "B", "2": "AC" } 题号→字母串',
          additionalProperties: { type: 'string' },
        },
        mode: { type: 'string', enum: ['save', 'submit'], description: '默认 save' },
        confirmSubmit: {
          type: 'boolean',
          description:
            'mode=submit 时**必须**显式 true（真提交不可撤回）。想先验链路用 mode="save"（只暂存、不评分）。',
        },
        headed: { type: 'boolean', description: '显示浏览器窗口（调试用）' },
      },
      required: ['action', 'courseId', 'classId', 'kid'],
    },
    async run(args) {
      const kid = Number(args.kid);
      if (!Number.isFinite(kid) || kid <= 0) throw new Error('kid 必填且必须是正整数');

      // personId：显式给了就用，否则从课程列表查
      let personId = Number(args.personId);
      if (!Number.isFinite(personId) || personId <= 0) {
        const { courses } = await listCourses();
        const c = courses.find((x) => String(x.courseId) === String(args.courseId));
        personId = Number(c && c.personId);
      }
      if (!Number.isFinite(personId) || personId <= 0) {
        throw new Error('无法确定 personId：请在参数里显式给 personId');
      }

      const session = await ChromeSession.launch({ headless: !args.headed, cookies: loadCookies() });
      try {
        if (args.action === 'dump') {
          const r = await quizByKid({
            courseId: Number(args.courseId),
            classId: Number(args.classId),
            personId,
            kid,
            session,
          });
          return r; // {ok, num, jobid, questions[], shotDir, helpPath, warnings?}
        }

        if (args.action === 'submit') {
          const answers = args.answers && typeof args.answers === 'object' ? args.answers : {};
          const entries = Object.entries(answers);
          const mode = args.mode === 'submit' ? 'submit' : 'save';
          if (!entries.length) throw new Error('submit 需要 answers，形如 { "1": "B" }');
          if (mode === 'submit' && !args.confirmSubmit) {
            throw new Error(
              '真提交必须显式传 confirmSubmit: true。想先验链路请用 mode="save"（只暂存，不评分、可撤回）。',
            );
          }
          return await quizByKidSubmit({
            courseId: Number(args.courseId),
            classId: Number(args.classId),
            personId,
            kid,
            answers,
            mode,
            session,
          });
        }

        throw new Error('action 只能是 dump 或 submit');
      } finally {
        await session.close();
      }
    },
  },

  cx_gates: {
    description:
      '跑 4 道判据门（env / auth / target / progress），返回逐条红绿与证据。' +
      ' **不含** reachable（课程页能不能连上）与 authentic（是不是本机 `cxa play` 播的）——' +
      '这两门要 `--before/--after/--total` 与播放证据，只有 CLI `cxa check` 有；' +
      '所以别把这个结果当成「能不能播 / 是不是我们播的」的答案。' +
      ' **不用于**：当业务查询——它只回答这 4 门的状态。',
    inputSchema: {
      type: 'object',
      properties: {
        courseId: { type: 'number' },
        classId: { type: 'number' },
      },
      additionalProperties: false,
    },
    async run(args) {
      const results = await runGates({
        context: { cookies: loadCookies(), courseId: args.courseId, classId: args.classId },
        only: ['env', 'auth', 'target', 'progress'],
      });
      return { results, summary: summarize(results) };
    },
  },

  cx_library: {
    description:
      '查「一本书在图书馆哪个借阅区」—— 中图分类号(CLC) → 楼层/方位/区域名。' +
      '**纯查表、零网络**：读本机 library.json，不联网，永不因网络失败。' +
      '**自进化**：第一次用 `action=plan` 拿到搜索计划（它会告诉你搜什么、认哪几种页面、抽完怎么验），' +
      '搜完写成 library.json 通过 `action=save` 落盘；之后每次 `action=where` 都是毫秒级。' +
      '不用于：查书的内容/摘要（那是全文检索）；查 opac 里有没有这本书（`action=search`，且常需校园网）；' +
      '学校名不是「校名」而是「学校图书馆的站内搜索词」—— 先确认用户指的是哪所学校。',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['where', 'plan', 'save', 'show', 'zones', 'staleness', 'search'],
          description:
            'where=分类号→借阅区（最常用）/ plan=输出建库计划 / save=落盘 / show=看配置 / zones=列区+校验 / staleness=判有没有失效 / search=打 OPAC',
        },
        clc: { type: 'string', description: 'action=where 用：中图分类号，如 TP242 / I512.44 / X703' },
        school: { type: 'string', description: 'action=plan 用：学校名' },
        layout: {
          type: 'object',
          description:
            'action=save 用：{school, libUrl, opac, layoutSource, layoutFetchedAt, zones:[{floor,side,name,ranges,exclude?}]}',
        },
        title: { type: 'string', description: 'action=search 用：书名' },
        missedClasses: {
          type: 'array',
          items: { type: 'string' },
          description: 'action=staleness 用：最近没命中的分类号（≥3 个会判「可能要重抽」）',
        },
      },
      required: ['action'],
      additionalProperties: false,
    },
    async run(args) {
      const libMod = await import('../src/library/school.mjs');
      const whereMod = await import('../src/library/where.mjs');
      const clcMod = await import('../src/library/clc.mjs');
      const discMod = await import('../src/library/discover.mjs');

      const action = args.action;

      if (action === 'where') {
        const lib = libMod.readLibrary();
        if (!lib) {
          return {
            ok: false,
            reason: '还没有 library.json。先用 action=plan 拿建库计划。',
            where: libMod.libraryPath(),
          };
        }
        if (!args.clc) return { ok: false, reason: 'action=where 需要 clc 参数，如 TP242' };
        const r = whereMod.whereByClc(args.clc, lib);
        const chain = clcMod.resolveClc(args.clc);
        const out = {
          ok: r.matched,
          clc: args.clc,
          meaning: chain ? chain.chain.map((x) => `${x.code}=${x.name}`) : null,
          matched: r.matched,
        };
        if (r.matched) {
          out.zone = {
            floor: r.zone.floor,
            side: r.zone.side || '',
            name: r.zone.name || '',
            note: r.zone.note || null,
          };
          out.basis = r.by;
          out.source = lib.layoutSource || null;
          out.fetchedAt = lib.layoutFetchedAt || null;
        } else {
          out.reason = r.reason;
        }
        return out;
      }

      if (action === 'plan') {
        if (!args.school) return { ok: false, reason: 'action=plan 需要 school 参数（学校名）' };
        const prev = libMod.readLibrary();
        return { ok: true, plan: discMod.discover(args.school, prev) };
      }

      if (action === 'save') {
        if (!args.layout) return { ok: false, reason: 'action=save 需要 layout 对象' };
        const r = libMod.writeLibrary(args.layout, { force: false });
        return r.ok
          ? { ok: true, path: r.path, zones: (args.layout.zones || []).length }
          : { ok: false, reason: r.reason, validation: r.validation };
      }

      if (action === 'show') {
        const lib = libMod.readLibrary();
        return lib
          ? { ok: true, path: libMod.libraryPath(), library: lib }
          : { ok: false, reason: '还没有 library.json', where: libMod.libraryPath() };
      }

      if (action === 'zones') {
        const lib = libMod.readLibrary();
        if (!lib) return { ok: false, reason: '还没有 library.json' };
        const zones = whereMod.listZones(lib);
        const v = whereMod.validateZones(lib);
        return { ok: v.ok, school: lib.school, zones, validation: v };
      }

      if (action === 'staleness') {
        const lib = libMod.readLibrary();
        return { ok: true, ...discMod.staleness(lib, { missedClasses: args.missedClasses }) };
      }

      if (action === 'search') {
        const lib = libMod.readLibrary();
        if (!lib || !lib.opac) return { ok: false, reason: '还没有配置 opac 地址' };
        if (!args.title) return { ok: false, reason: 'action=search 需要 title 参数' };
        const u = new URL(lib.opac);
        u.searchParams.set('q', args.title);
        u.searchParams.set('searchType', 'standard');
        try {
          const ctrl = new AbortController();
          const timer = setTimeout(() => ctrl.abort(), 12000);
          const res = await fetch(u, {
            signal: ctrl.signal,
            headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
          });
          clearTimeout(timer);
          const text = await res.text();
          return {
            ok: true,
            status: res.status,
            bytes: text.length,
            url: u.toString(),
            // **不解析** —— OPAC 结构各校不同，硬解析会静默出错
            htmlHead: text.slice(0, 800),
            note:
              '只报了「打通」，没解析。不同学校 OPAC 的查询参数名不同，' +
              '若返回是首页或空结果，请手动在浏览器里搜一次。',
          };
        } catch (e) {
          return {
            ok: false,
            reason: `打不通：${e.message}`,
            likely:
              '**最可能的原因：OPAC 在校内网。** 请连校园网/学校 VPN/CARSI 后重试；' +
              '若确认在校内网还打不通，那就是地址变了 —— 跑 action=plan 重新发现。',
          };
        }
      }

      return { ok: false, reason: `未知 action：${action}` };
    },
  },

  cx_install: {
    description: '安装/修复本助手的三部分（CLI 入口 / 浏览器扩展 / 宿主技能）。 **不用于**：在读操作里顺手调——它会写文件/改环境；先 `cx_status` 判断是否真缺。' +
      '**需要一个解压后的安装包**：用 pkg 指向那个目录（含 install.cmd / install.sh / install.ps1 之一）。' +
      '会修改本机（npm link 会写全局 bin）——跑之前先告诉用户在装什么。' +
      '找不到包会如实报错并列出试过的路径 —— 不会假装装好。' +
      'check=true 只探测：Node 编排包带 --check 真跑；纯 shell 安装包没有 --check，只回「会跑什么」，不执行。',
    inputSchema: {
      type: 'object',
      properties: {
        target: {
          type: 'string',
          enum: ['cli', 'extension', 'skill', 'all'],
          description: '装哪一部分，默认 all',
        },
        pkg: { type: 'string', description: '解压后的安装包目录（含 install.cmd / install.sh / install.ps1）' },
        check: { type: 'boolean', description: 'true = 只探测不写盘' },
      },
      additionalProperties: false,
    },
    async run(args = {}) {
      const target = args.target || 'all';
      const check = Boolean(args.check);

      // 找安装包：显式 pkg → CX_PKG 环境变量 → 几个常见落点
      const candidates = [
        args.pkg,
        process.env.CX_PKG,
        path.join(os.homedir(), 'Downloads', 'cxstudy-assistant'),
        path.join(os.homedir(), 'Documents', 'cxstudy-assistant'),
      ].filter(Boolean);

      // 判据从「目录里有没有 install-node.mjs」改成「有没有任一安装入口」。
      // 0.23.0 之前的仓库与离线包里从来没有 install-node.mjs / cx-boot.mjs，
      // 于是这个工具**永远**返回「没有找到安装包」——对外宣称「装/修走 cx_install」却永远失败。
      const INSTALL_ENTRIES = ['cx-boot.mjs', 'install-node.mjs', 'install.cmd', 'install.sh', 'install.ps1'];
      let pkgDir = null;
      for (const c of candidates) {
        const d = path.resolve(String(c));
        if (INSTALL_ENTRIES.some((f) => fs.existsSync(path.join(d, f)))) {
          pkgDir = d;
          break;
        }
      }

      if (!pkgDir) {
        return {
          ok: false,
          reason: '没有找到安装包（目录里没有 install.cmd / install.sh / install.ps1）',
          tried: candidates.map((c) => path.resolve(String(c))),
          next:
            '把离线包（chaoxing-assistant-<版本>-offline.zip）解压到任意目录，再用 pkg 参数指向它；' +
            '或在该包目录跑 `npm i -g .`（不要用 `npm i -g cxstudy-toolkit`：registry 上是 0.13.0 旧版）。' +
            '装完核 `cxa --version` 是否等于 manifest 的 pkgVersion。',
        };
      }

      // 执行入口：优先 Node 编排脚本（能拿结构化回执），否则用平台自带的安装脚本
      const boot = path.join(pkgDir, 'cx-boot.mjs');
      const nodeInstaller = path.join(pkgDir, 'install-node.mjs');
      const hasBoot = fs.existsSync(boot);
      const hasNodeInstaller = fs.existsSync(nodeInstaller);
      let cmd;
      let argv;
      let via;
      if (hasBoot || hasNodeInstaller) {
        cmd = process.execPath;
        argv = hasBoot ? [boot, target] : [nodeInstaller];
        via = hasBoot ? 'cx-boot.mjs' : 'install-node.mjs';
        if (check) argv.push('--check');
        argv.push('--json');
      } else if (process.platform === 'win32' && fs.existsSync(path.join(pkgDir, 'install.ps1'))) {
        // 直连 install.ps1，不经过 install.cmd：后者结尾有 pause，AI 非交互调用会挂死。
        cmd = 'powershell';
        argv = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(pkgDir, 'install.ps1')];
        via = 'install.ps1';
      } else if (process.platform === 'win32' && fs.existsSync(path.join(pkgDir, 'install.cmd'))) {
        cmd = 'cmd.exe';
        argv = ['/c', path.join(pkgDir, 'install.cmd')];
        via = 'install.cmd';
      } else if (fs.existsSync(path.join(pkgDir, 'install.sh'))) {
        cmd = 'bash';
        argv = ['install.sh'];
        via = 'install.sh';
      } else {
        cmd = 'powershell';
        argv = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'install.ps1'];
        via = 'install.ps1';
      }

      // 纯 shell 安装脚本没有统一的 --check。**不能假装验证过**：只回「会跑什么」，一个字节都不写。
      if (check && !hasBoot && !hasNodeInstaller) {
        return {
          ok: true,
          pkg: pkgDir,
          via,
          target,
          check: true,
          wouldRun: `${cmd} ${argv.join(' ')}`,
          note: '这个包没有 --check 模式；check 时不会执行任何写操作。去掉 check 才会真的装。',
        };
      }

      const r = spawnSync(cmd, argv, {
        cwd: pkgDir,
        encoding: 'utf8',
        timeout: 240000,
        windowsHide: true,
      });

      return {
        ok: r.status === 0,
        pkg: pkgDir,
        script: path.basename(script),
        target,
        check,
        code: r.status,
        // 只回尾部：安装器会打印几十行，全量回给模型没意义
        out: `${r.stdout || ''}${r.stderr || ''}`.slice(-4000),
        next:
          r.status === 0
            ? '装好了。让用户重开一个会话，再说「看下我这周的课」。'
            : '没装成。看 out 末尾的失败码：3=缺运行环境，4=包不完整，5=工具数不对，6=桥没起来。',
      };
    },
  },
};

/* ----------------------------- MCP 协议 ----------------------------- */

function send(message) {
  process.stdout.write(JSON.stringify(message) + '\n');
}

async function handle(message) {
  const { id, method, params } = message;

  try {
    if (method === 'initialize') {
      send({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: params?.protocolVersion || '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: SERVER_INFO,
        },
      });
      return;
    }
    if (method === 'notifications/initialized') return;
    if (method === 'ping') {
      send({ jsonrpc: '2.0', id, result: {} });
      return;
    }
    if (method === 'tools/list') {
      send({
        jsonrpc: '2.0',
        id,
        result: {
          tools: Object.entries(tools).map(([name, t]) => ({
            name,
            description: t.description,
            inputSchema: t.inputSchema,
          })),
        },
      });
      return;
    }
    if (method === 'tools/call') {
      const tool = tools[params?.name];
      if (!tool) throw new Error('未知工具: ' + params?.name);
      const output = await tool.run(params?.arguments || {});
      // 失败要按协议显形：MCP 客户端读的是 `isError`，不是正文里的 JSON。
      // 2026-12-02 第二次外部评审实测：`cx_chapters` 缺参会返回 content 里的 {"error":...}
      // 但**没有 isError**，客户端按协议判成功 —— 这是「HTTP 200 假成功」的 MCP 版。
      // 判据：工具自己的结果说 ok:false 或带 error，就标 isError（正文照旧带上，方便人读原因）。
      const failed = output && (output.ok === false || (typeof output.error === 'string' && output.error.length > 0));
      send({
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(output, null, 2) }],
          ...(failed ? { isError: true } : {}),
        },
      });
      return;
    }
    send({ jsonrpc: '2.0', id, error: { code: -32601, message: '方法不存在: ' + method } });
  } catch (error) {
    send({ jsonrpc: '2.0', id, error: { code: -32000, message: String(error?.message || error) } });
  }
}

let buffer = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buffer += chunk;
  let idx;
  while ((idx = buffer.indexOf('\n')) >= 0) {
    const line = buffer.slice(0, idx).trim();
    buffer = buffer.slice(idx + 1);
    if (line) handle(JSON.parse(line)).catch(() => {});
  }
});

// 2026-11-28：旧 0.1.0 独立实现也叫 cxstudy-mcp，DSH 曾因同名误接。
// 启动日志带上规范名与版本号，便于宿主一眼确认自己连的是哪套实现。
process.stderr.write(`[chaoxing-assistant ${PKG_VERSION}] MCP stdio ready\n`);
