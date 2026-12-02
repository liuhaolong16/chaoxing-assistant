#!/usr/bin/env node
/**
 * cxstudy 命令行入口。
 *
 * 设计原则：
 *   - 零第三方依赖
 *   - 所有会改变平台状态的操作都不提供；本工具只读 + 播放
 *   - 退出码：0 成功 / 1 参数或运行错误 / 2 环境问题 / 3 判据门有红
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** 仓库根：cli.mjs 在 src/ 下，根 = src/..。审计/自愈要读仓库文件，不能依赖 cwd。 */
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

import { loadCookies, saveCookies, readCookieFile, homeDir, maskCookieNames } from './auth/cookies.mjs';
import { buildEvents, renderEvents, eventsToICS, diffInbox, fmt } from './remind/events.mjs';
import { extractFile } from './dig/extract.mjs';
import { buildDigest, renderDigest } from './study/digest.mjs';
import { buildHandout } from './study/handout.mjs';
import { buildScoreCsv } from './study/score-csv.mjs';
import { loginInteractive } from './auth/login.mjs';
import { runKeepalive } from './auth/keepalive.mjs';
import { listCourses, matchCourse } from './api/courses.mjs';
import { fetchNotesFeed } from './api/note.mjs';
import { listChapters, rankDash, summarizeChapters } from './api/chapters.mjs';
import { shouldHintHeaded, hintLines } from './play/hint.mjs';
import { request, ENDPOINTS } from './api/client.mjs';
import { fetchDiscuss, fetchPostForm, buildPostPayload, maskPayload, submitPost } from './api/discuss.mjs';
import { listExams, pendingExams } from './api/exams.mjs';
import { listMaterials, findMaterials, downloadMaterial, flattenMaterials } from './api/materials.mjs';
import { fetchSchedule, expandOccurrences, toICS, formatWeek, weekOfDate, lessonsOnDate, freeSlotsOnDate, signinWindows, windowState } from './api/schedule.mjs';
import { CHANNELS, notify } from './notify/channels.mjs';
import { resolveConfig, saveConfig, describeConfig, CONFIG_PATH } from './notify/config.mjs';
import { fetchNoticesPage, fetchAllNotices, pickWorkItems } from './api/notices.mjs';
import { buildDossier, filterWorksByCourse, filterExamsByCourse } from './study/dossier.mjs';
import { ALL_EXAMS, schoolEntries, nextOccurrence } from './info/exams.mjs';
import { listSources, validateSource, buildAddSourcePrompt, SOURCE_TEMPLATE, SOURCE_KINDS } from './info/sources.mjs';
import { listPanRoot } from './api/pan.mjs';
import { fetchJobs, finishDocumentJob, finishReadJob } from './api/job.mjs';
import { readScanCache, scanCacheFile, scanTargets, writeScanCache } from './api/job-scan.mjs';
import { describeSummary, flattenTaskPoints, summarizeTaskPoints } from './api/taskpoints.mjs';
import {
  LIST_QUESTIONS_JS,
  buildChooseJs,
  READ_ANSWERS_JS,
  SAVE_QUIZ_JS,
  SUBMIT_QUIZ_JS,
  CONFIRM_SUBMIT_JS,
  WORK_LIST_JS,
  classifyDumpQuestion,
  cleanStem,
  buildChooseJsWork,
  WORK_READ_ANSWERS_JS,
  buildWorkButtonJs,
  submitPrecheck,
} from './api/quiz.mjs';
import { locateWorkFrame, quizByKid, quizByKidSubmit, resolveWorkEntry, workUrlFromFrame } from './api/quiz-flow.mjs';
import { launcherInfo, readHttpLog, DEFAULT_PORT, versionDrift } from './api/launcher-info.mjs';
import { pushStatus, setPushUrl, clearPushUrl, testPush, launcherDataDir } from './api/launcher-push.mjs';
import { makeBackup as makeQuizBackup, writeBackup as writeQuizBackup, readBackup, answersFromDoc } from './api/quiz-backup.mjs';
import { recordPlayEvidence } from './evidence/play.mjs';
import { cmdLibrary } from './commands/library.mjs';
import { cmdWatch } from './commands/watch.mjs';
import { aggregateVideoMinutes } from './study/exam-focus.mjs';
import { ChromeSession } from './browser/cdp.mjs';
import { playKnowledge, inspectKnowledge } from './browser/player.mjs';
import { playWithRecovery } from './browser/recover.mjs';
import { describeBrowserEnv } from './browser/chrome.mjs';
import { scanExtensionStatus, formatStatus as formatExtStatus, installedExtensionVersions } from './browser/extstatus.mjs';
import { findIdByPath, oracleIdForPath } from './browser/extid.mjs';
import { checkExtensionAlive, formatAlive as formatExtAlive, DEFAULT_WITHIN_MS } from './browser/extalive.mjs';
import { kickReasonText } from './browser/kick.mjs';
// 账号密码是可选路线：存不存由用户决定，存了也只在本机本用户能解（DPAPI）
import {
  saveCredential,
  loadCredentialMeta,
  clearCredential,
  credentialPath,
  dpapiSupported,
} from './auth/credential.mjs';
import { autoRelogin, loginReasonText } from './auth/password-login.mjs';
import { fetchCourseStats } from './api/stats.mjs';
import { fetchSignin } from './api/signin.mjs';
import { fetchWorkList, workToICS, rankUrgent, formatDue, isDueSoon } from './api/work.mjs';
import { fetchExamList, examToICS } from './api/examlist.mjs';
import { fetchScoreSummary } from './api/score.mjs';
import { fetchToday } from './flows/today.mjs';
import { fetchPbl } from './api/pbl.mjs';
import { fetchInbox } from './api/inbox.mjs';
import { runGates, summarize } from './gates/index.mjs';
import { auditAll, renderAuditReport, AUDIT_DOC_FILES } from './audit/rules.mjs';
import {
  makeRecord,
  appendRecord,
  readRecords,
  digest as digestUsage,
  advice as usageAdvice,
  renderUsageSection,
} from './evolve/usage.mjs';
import { runRecipes, renderHealReport } from './evolve/recipes.mjs';
import { skillCoverage, judgeability, renderSkillHealth } from './evolve/skillhealth.mjs';
import { buildMcpConfig, buildAll, CLIENTS } from './mcp-config.mjs';
import { listAssets, getAsset, setAsset, removeAsset, assetsDir, ASSET_KINDS } from './assets/store.mjs';

const argv = process.argv.slice(2);

function has(name) {
  return argv.includes(`--${name}`);
}
function arg(name, fallback) {
  const idx = argv.indexOf(`--${name}`);
  if (idx === -1) return fallback;
  const value = argv[idx + 1];
  if (value === undefined || value.startsWith('--')) return fallback;
  return value;
}
function num(name, fallback) {
  const raw = arg(name);
  if (raw === undefined || raw === null || raw === '') return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}
function log(...parts) {
  console.log(...parts);
}
function fail(message, code = 1) {
  // 失败原因必须落进 usage.jsonl：以前 fail() 直接 process.exit，尾部那次 recordUsage
  // 根本没跑到，于是所有「参数错/接口错」在日志里都是 ok:false + reason 空 —— 事后分不清
  // 是「我敲错参数」还是「功能坏了」（2026-12-01 用 command-coverage.mjs 量出来：
  // 6 条失败记录 reason 全是空字符串）。这里先记一次再退出，并用 __usageRecorded 防重复。
  try {
    if (!__usageRecorded && typeof recordUsage === 'function') {
      __usageRecorded = true;
      recordUsage(__usageCmd || '', code, Date.now() - __usageT0, String(message || ''));
    }
  } catch { /* 记录失败不影响主流程 */ }
  // `--json` 的**失败态也必须是 JSON**：第三次评审实测，未登录时 `exams --json` 打的是人话、
  // `stats/chapters --json` 一个字都不打 —— 调用方按 JSON 解析会得到「空成功」。
  // 失败一律回 `{ok:false, error, ...}` 到 **stdout**（管道只拿 stdout）。
  //
  // 第四次评审补一刀：以前 `--json` 时**两边都打**（stdout JSON + stderr 人话），
  // 只读 stdout 的消费者没事，但把两路合流的 AI 包装器会拿到「JSON + 散文」。
  // 所以 `--json` 时**只留 JSON**；人话只给非 json 模式。
  if (typeof has === 'function' && has('json')) {
    log(JSON.stringify({ ok: false, error: String(message || '') }, null, 2));
  } else {
    console.error('✖ ' + message);
  }
  process.exit(code);
}

const USAGE = `
超星学习通小助手 (chaoxing-assistant)

**什么时候跑什么**（用户这么说 → 跑这个）：

  「我有哪些课 / 这学期上什么」       → cxa courses
  「进度多少 / 还差什么 / 任务点」     → cxa chapters --cid --clz
  「什么时候考试 / 考试安排」         → cxa exams
  「今天有什么课 / 下节课在哪」       → cxa schedule --today
  「帮我排一下 / 最近有什么安排」     → cxa plan
  「复习 / 备考 / 考纲范围」          → cxa exam --course <名>
  「有作业吗 / 通知里说什么」         → cxa notices --work
  「课件在哪 / 下载资料」             → cxa materials
  「挂后台播 / 刷完课 / 过任务点」    → cxa play（**写类：先告诉用户要播多少、约几分钟**）
  「四六级 / 考研 / 考公的官方入口」   → cxa info
  「云盘里有什么」                    → cxa pan
  「这本书在几楼 / 图书馆怎么找」     → cxa library where --class <中图法号>（纯查表）
  「播放了但进度没涨 / 报错了」       → cxa check（先跑这个，别猜）
  「文档说的对不对 / 版本号」         → cxa audit

  **不用于**：通用 PDF/Office/浏览器任务（pdf / docx / xlsx / agent-browser）、
           代写作业、考试中答题。判据：任务里有没有「超星/学习通这个平台」。

用法：
  cxa setup                           开箱向导：环境→登录→验证→选提醒→（可选）推送。**新人第一条**
  cxa auth login                      打开浏览器手动登录并保存 cookie
  cxa auth status                     检查当前会话是否可用
  cxa auth keepalive [--minutes 480] [--interval 15] [--once] [--json]
                                      定时查会话还活着没（只读鉴权接口，不登录、不提交）；
                                      --once 只查一次，适合挂计划任务（失效时退出码 1）
  cxa auth save --user <账号> [--stdin] 本地保存账号密码（DPAPI 加密，本机本用户可解）。
                                      密码只从 stdin/终端提示读，**不收 --password 参数**
  cxa auth autologin                  用保存的账号密码重登一次（30 分钟冷却；遇验证码/双因素/SSO 停手）
  cxa auth credential                 看已保存的账号（只显示掩码，不打印密码）
  cxa auth forget                     删掉本地账号密码（cookie 不动）
  cxa auth import <文件>               从浏览器导出的 cookie 文件导入

  cxa mcp-config [--client <id>] [--server <path>] [--all] [--json]
                                     生成「把这个助手接进你的 AI」的配置片段
                                     client: claude-desktop / cursor / vscode / workbuddy / qwen / doubao / generic
  cxa assets list|get|set|rm [--slug <名>] [--file <路径>] [--title <标题>] [--kind <类>] [--source <user|ai>] [--confidence <stated|inferred>] [--json]
                                     用户 AI 的资产库（学分表 / 绩点公式 / 学校字段差异），存 $CXA_HOME/assets

  cxa 是主命令；cxstudy 是等价的旧别名，两者可互换。
  cxa ai-card                             打印一段可直接粘进任何 AI 的中文（带本机路径/版本）
  cxa courses [--json]                    列出课程（--json 出机器可读）
  cxa courses --find <说法>               按**你的说法**找课：近义/缩写/漏字都能找
                                          （平台叫「传热传质学（理论）」，说「传热学」也能找到；
                                          课表里有、学习通没有课程空间的课，它会直接说清楚）
  cxa chapters --cid <id> --clz <id>       列出章节与知识点（含进度）
  cxa stats --cid <id> --clz <id>           课程进度统计：我的排名/任务完成数/讨论数/学习次数/学习天数
  cxa discuss --cid <id> --clz <id> [--json]        课程讨论区（只读）：判空 / 取条目区原文（不解析字段）
  cxa discuss ... --post <标题> --content <正文>   发帖：**默认只预演**，加 --yes 才真发（不可撤回）
  cxa signin --cid <id> --clz <id> [--watch [--push]]  签到/活动状态（只读）；--watch 轮询，--push 有新活动推手机
cxa signin --next [--before 15] [--after 15]         按课表算「今天哪些时段值得查签到」（不开浏览器）
cxa signin --watch --windowed [--wait]               只在上述时段里轮询（时段外不开浏览器）
  cxa exams [--all] [--json]               未结束的考试安排（--all 看全部历史）
  cxa schedule [--today] [--tomorrow] [--week n] [--from-week N --to-week N] [--ics <目录>] [--alarm N] [--no-alarm]
                                          课表；--ics 导出 .ics 给日历导入（带提前提醒）；
                                          --from-week/--to-week 只导某几周
      --today / --tomorrow                今天/明天上什么课 + 空闲时段
      --alarm <分钟> / --no-alarm          提醒提前量，默认 20 分钟
  cxa plan [--days 14]                    时间规划：未来 N 天的课 + 考试 + 空闲
  cxa brief [--days 7]                    生成一段 Markdown 简报，粘给任何 AI（豆包/千问/WorkBuddy）
  cxa notify <channels|guide|setup|set|status|test|brief> [--channel <名>] [--key <token>]  把简报推到手机（企业微信/飞书/钉钉/Server酱/PushPlus）
  cxa notices [--work] [--all] [--json]   通知中心（--work 只看作业/考试入口）
  cxa exam --course <名> [--out <目录>] [--json]    备考档案：把课件/考试/作业/通知聚合成一份 Markdown
  cxa info <cet|ncre|kaoyan|gongkao|school>  外部考试与学校入口（只给官方链接与一般规律，不编日期）
  cxa pan [--path <目录名>] [--json]      云盘（需浏览器，约 8 秒——接口 enc 是服务端签名）；
                                          --path 进这个子目录（名字要与列表里一字不差）
  cxa materials --course <名> [--cid <id> --clz <id>] [--json]  课程资料区
      --find <关键词>                      递归搜（配合 --download 一起下载）
      --download <目录>
  cxa play --cid <id> --clz <id> [--rate N] [--limit N] [--test-seconds N] [--no-quiz] [--skip-video]
                                            [--sound] [--headed]
                                          默认 1x、**静音**、后台无头（屏幕看不见）；
                                          --sound 出声，--headed 把窗口显示出来
                                          后台连播视频（题目/文档跳过）；
                                          --test-seconds 播 N 秒就停（试播用，最小代价验证能不能播）
cxa watch start --cid <id> --clz <id> --cpi <id> [--rate 2] [--ratio 1] [--limit N] [--kid ID] [--headed] [--sound]
                                        真记账长时观看：studentstudy+enc 里真播，后台守护；默认 1x/静音/无头，--sound 出声、--headed 显示窗口
cxa watch status [--json]               读守护进度（播到哪、完成/失败/跳过几个）
cxa watch stop                          停守护
      --limit <n>                         本次最多处理 n 个**有待办任务点**的知识点
                                          （先扫全部、跳过已完成的，再套 n —— 不是「前 n 个知识点」）
      --from <kid>                        从该知识点开始（长课程接力，不必每次从第一章）
      --max-reentry <n>                   被踢/被切断后最多重入几次（默认 3，0 = 关掉抗踢）
      --no-relogin                        被赶到登录页时**不**用本地账号密码自动重登（默认会试）
      --no-yield                          被踢后不先让路，立刻重入（默认会让路 45s 起、涨到 10 分钟）
      --yield-min <分钟>                  改第一次让路的等待（默认 0.75 分钟）
  cxa ext status [--json]                 扩展装没装：读 Chrome/Edge 各 profile 记录（只读）
  cxa ext id --path <目录> [--oracle]      这个目录装进去会是哪个 ID（换路径=换 ID）
  cxa ext doctor [--src <目录>]            路径失效：复制到固定目录 + 重挂三步
  cxa ext alive [--within <分钟>]          扩展在跑吗 + 当前页路径/解码对不对（只读心跳）
      --refresh                           重建扫描缓存
  cxa jobs --cid <id> --clz <id> [--json]  任务点全景（只读）：每个任务点的类型/名称/workId + 能不能自动过
      --kind workid                       只看某一类（workid=章节测验/作业）
  cxa today [--cid --clz] [--json] [--before N --after N]
                                        今日聚合：课表 + 签到窗口提示 + 考试 + 待办/作业；
                                        --before/--after 调签到窗口的宽（默认各 15 分钟）
  cxa today --inbox                      今日聚合 + 最近站内信（多开一次浏览器，约 10 秒）
cxa today --urgent                     今日聚合 + 快到期作业（按截止时间算还剩几小时，只列「待做」）
cxa dash [--limit N] [--all]           全部课进度一屏（已完成任务点 x/y，剩余多的排前面）
cxa agent [--json] [--log] [--port N]      客户端（exe）现在什么状态：版本/已选课/播放进度；--port 指定探测端口
cxa notes [--limit N] [--json]        笔记动态页（只读：标题/摘要/时间/链接）
cxa push [status|set <url>|off|test]       回传通道（AI 可自己配）：事件队列 + 可选 webhook，地址只存本机
cxa wrongs [add|due|list|review|stats]  错题本：今天该看哪几道（Leitner 1/3/7/15/30 天，本地存）
  cxa work --cid <id> --clz <id> [--ics <目录>]  作业列表（只读）：状态/分数/截止；--ics 导出手机日历提醒
  cxa work --all [--limit N] [--ics <目录>]  跨课汇总待处理作业（默认 5 门，优先有作业通知的课）
  cxa work --due [--hours N]  只列「N 小时内到期且没过期」的作业（默认 24 小时），按剩余时间升序
  cxa examlist --cid <id> --clz <id> [--ics <目录>]  课程考试列表（只读）：状态/时间/分数；--ics 导出手机日历
  cxa examlist --all [--limit N] [--ics <目录>]  跨课汇总待处理考试（默认 5 门，优先有考试通知的课）
  cxa score --cid <id> --clz <id>         成绩汇总（只读）：作业分 + 考试分（均值/最值；不编绩点）
  cxa score --all [--limit N] [--csv <目录>]
                                          跨课成绩总览（默认 5 门，优先有作业/考试通知的课）；
                                          --csv 另存一份表格（含 BOM，Excel/WPS 直接打开）
  cxa pbl --cid <id> --clz <id>           分组任务(PBL)列表（只读；有任务时输出页面原文，不假解析）
  cxa inbox [--pages N] [--json]          收件箱/站内信（只读）：标题/时间/发件人/已读统计；--pages 翻更多页
  cxa doctor [--cid --clz]                能力自检：登录/课程/章节/统计/签到各跑一次真实请求
  cxa doctor --full                       再加跑 pbl / inbox / today（约多 60 秒）
  cxa check [--cid --clz] [--before a --after b --total n] [--evidence-dir <目录>]
                                          跑判据门；--evidence-dir 指定播放证据目录（默认 .cxstudy-evidence）
  cxa audit [--json] [--fix] [--with-tests]   交付面审计：文档数字/清单/过时结论 vs 实现
  cxa heal [--apply --yes] [--commit]     自愈：按配方自动改代码（默认预演，不碰文件）
      --with-tests                        连文档数字一起修（跑单测 + 自检，约 60 秒）
  cxa feedback ok|bad [理由]              标记这次用得对不对（Skill 健康统计用）
  cxa remind [--days 7] [--sync] [--ics <目录>] [--no-schedule] [--no-exams] [--no-notices] [--no-work-status]
                                          四源合成清单；三类可用 --no-* 关掉（哪类慢/出错就关它）；
                                          --howto 只打印怎么接入（不查数据）；
                                          作业会按作业页状态过滤「待批阅/已完成」（默认查，约 40 秒/几门课，10 分钟缓存）；
                                          --no-work-status 关掉这一步（快，但可能把「待批阅」当成未交推给你）
cxa remind --tick [--window 70]      一次性、幂等：只推「窗口内要开始的事」（给计划任务用）
cxa remind --delivery                 两条送达路（电脑推 / 手机日历）并排对比，自己选
cxa remind --schedule windows        只打印计划任务命令，**不替你装**（持久副作用得你拍板）
                                          未来几天要做什么：上课/作业截止/考试/老师消息
                                          （默认只读；--sync 记台账；--ics 导出手机日历）
  cxa digest --dir <_text 目录> [--out 文件] [--course 课名] [--docx <文件路径>]
                                          讲义骨架；--docx 同时导出一份 Word（.docx）
                                         课件正文 → 复习手册骨架（切页 / 归章 / 抽题 / 题密度）
cxa handout --dir <_text 目录> [--course 课名] [--out 文件] [--max-chars N]
                                         课件正文 + 题目 + 指令 → 「给 AI 的材料包」
                                         （粘给你的豆包 / DeepSeek 即可，项目不内置 AI、不要 key）
                                          课件正文 → 复习手册骨架（章节 + 原题 + 题密度）
  cxa library <子命令>                    图书馆检索：CLC 分类法 → 每校一张表 → 落区
      where --class TP242                 这本书在几楼哪个区（纯查表，永不联网）
      discover --school <名> / set --file / zones / search --title / rediscover
  cxa quiz --url <入口> --dump            取题（截图 + 题号 + 选项字母，答案交给 AI 答）
  cxa quiz --cid <id> --clz <id> --kid <kid> --resolve   打印签名入口 URL（只读；拿不到入口时用这条）
  cxa quiz --url <入口> --submit '{...}' --yes   提交答案（不可逆，必须 --yes）
  cxa mcp                                 以 MCP server 方式运行（stdio）

play 选项：
  --kid <id>        只播单个知识点
  --limit <n>       最多处理 n 个知识点
  --rate <x>        播放速度倍率（默认 1.0；平台可能记录倍率）
  --refresh         忽略任务点扫描缓存，强制重扫（默认缓存 12 小时）
  --concurrency <n>  扫描并发（默认 6；太高容易触发平台限流）
  --dry-run         只列出将要播什么，不真正播放
  --headed          用有头浏览器，窗口显示在屏幕上（960×700）。想看播放过程就用它；不加则是后台 headless
  --cpi <id>        personId / cpi，通常可从 courses 输出里拿到

重要：
  CLI 播放会让视频真实播放，能否记账取决于四个条件是否同时成立：
    ① 从 studentcourse 章节列表点击进入（带对 enc）
    ② enc 必须用服务端 302 现生成的那个（客户端 MD5 是另一个值，拿来请求会「无效的参数」）
    ③ 真实 Chrome profile + cookies
    ④ 关掉后台节流
  四条齐了任务点才会变绿；缺一条视频照样播但任务点不绿。
  cxa play 已实现这四条；extension/ 浏览器扩展是另一条等价路径。
  如果播了不涨，按顺序查：cxa auth status → cxa check → 看四条件缺哪条。

  扩展是可选的（cxa play / cxa watch start 已能记账）；想要浮窗显示真实进度再装：
      powershell -ExecutionPolicy Bypass -File scripts/install-extension.ps1
  装在你**自己登录过**的 Chrome 里，然后打开课程视频页即可自动连播。

  详见 docs/EXTENSION.md 与 docs/PROGRESS-FINDINGS.md（这两份**只在仓库里**，npm 包里没有；
  装了 npm 包的人看 GitHub：https://github.com/liuhaolong16/chaoxing-assistant/tree/main/docs ）。
`;

/**
 * 读密码：优先 stdin（管道喂），终端里则提示输入且不回显。
 *
 * 为什么不收 `--password` 参数：命令行参数会进 shell 历史、也会出现在进程列表里，
 * 等于把密码贴在公告栏上。要自动化就 `"密码" | cxa auth save --user 账号`。
 */
function readSecretFromStdin(promptText = '密码（回车结束，不回显）: ', opts = {}) {
  return new Promise((resolve) => {
    const stdin = process.stdin;
    if (!stdin.isTTY || opts.forcePipe) {
      let buf = '';
      stdin.setEncoding('utf8');
      stdin.on('data', (d) => {
        buf += d;
      });
      stdin.on('end', () => resolve(String(buf).replace(/\r?\n[\s\S]*$/, '').trim()));
      return;
    }
    // TTY：关掉回显（把 stdout.write 临时静音），读到换行就结束
    process.stdout.write(promptText);
    const origWrite = process.stdout.write.bind(process.stdout);
    process.stdout.write = () => true;
    let buf = '';
    const onData = (chunk) => {
      const s = String(chunk);
      for (const ch of s) {
        if (ch === '\r' || ch === '\n') {
          stdin.setRawMode?.(false);
          stdin.pause();
          stdin.removeListener('data', onData);
          process.stdout.write = origWrite;
          process.stdout.write('\n');
          resolve(buf.trim());
          return;
        }
        if (ch === '\u0003') {
          // Ctrl+C
          process.stdout.write = origWrite;
          process.exit(130);
        }
        buf += ch;
      }
    };
    stdin.setRawMode?.(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    stdin.on('data', onData);
  });
}

/** 账号只显示首尾，日志里别留全号 */
function maskUser(user) {
  const s = String(user || '');
  if (s.length <= 3) return s.replace(/.(?=.{1})/g, '*');
  return s.slice(0, 2) + '*'.repeat(Math.max(1, s.length - 4)) + s.slice(-2);
}

async function cmdAuth() {
  const sub = argv[1];
  if (sub === 'login') {
    const res = await loginInteractive({ logger: log });
    return res.ok ? 0 : 1;
  }
  if (sub === 'import') {
    const file = argv[2];
    if (!file) fail('缺少文件路径');
    if (!fs.existsSync(file)) fail(`文件不存在: ${file}`);
    const cookies = readCookieFile(file);
    if (!Object.keys(cookies).length) fail('该文件里没有解析出任何 cookie');
    const saved = saveCookies(cookies);
    log(`已导入 ${Object.keys(cookies).length} 个 cookie 到 ${saved}`);
    return 0;
  }
  // ---- 账号密码路线（可选）----
  // 用户在本地保存一次，之后会话被踢可自动重登；不保存就只能扫码登录。
  if (sub === 'save') {
    const user = arg('user', '');
    if (!user) fail('缺少 --user <账号>（手机号/学号/邮箱都行，按你平时登录的那个）');
    if (!dpapiSupported()) {
      fail('当前系统不是 Windows，不落账号密码（避免假加密）。请用 `cxa auth login` 扫码/手动登录。');
    }
    const password = await readSecretFromStdin(undefined, { forcePipe: has('stdin') });
    if (!password) fail('没读到密码。用法：cxa auth save --user <账号> --stdin（从管道喂），或直接交互运行。');
    const r = await saveCredential({ user, password });
    if (!r.ok) fail('保存失败：' + r.reason);
    log(`✓ 已保存账号密码（DPAPI 加密，只有本机本用户能解）：${credentialPath()}`);
    log(`  账号：${maskUser(r.user)}`);
    log('  用途：`cxa auth autologin` 或 play 时自动重登；遇验证码/双因素/统一认证一律停手，不会硬试。');
    log('  撤销：cxa auth forget');
    return 0;
  }
  if (sub === 'autologin' || sub === 'relogin') {
    const r = await autoRelogin({ logger: (m) => log(m) });
    if (has('json')) {
      log(JSON.stringify({ ok: r.ok, reason: r.reason, text: r.text || '', cookieCount: r.cookieCount ?? 0, waitMin: r.waitMin ?? null }, null, 2));
      return r.ok ? 0 : 1;
    }
    if (!r.ok) {
      log('✖ 自动登录失败：' + (r.text || loginReasonText(r.reason)));
      if (r.waitMin) log(`  （冷却中，还需约 ${r.waitMin} 分钟）`);
      return 1;
    }
    log(`✓ 已用账号密码重新登录，cookie ${r.cookieCount} 个已更新`);
    return 0;
  }
  if (sub === 'forget') {
    const r = clearCredential();
    if (!r.ok) fail('删除失败：' + r.reason);
    log('✓ 已删除本地账号密码（cookie 没动，当前登录态不受影响）');
    return 0;
  }
  if (sub === 'credential' || sub === 'whoami') {
    const meta = loadCredentialMeta();
    if (!meta.ok) {
      log('没有保存账号密码：' + meta.reason);
      log('  想存：cxa auth save --user <账号> --stdin');
      return 1;
    }
    const fmt = (t) => (t ? new Date(Number(t)).toLocaleString() : '从未');
    log(`账号：${maskUser(meta.data.user)}`);
    log(`保存时间：${meta.data.savedAt || '未知'}（DPAPI，本机本用户可解）`);
    log(`上次自动重登：${fmt(meta.data.lastAttemptAt)}；上次成功：${fmt(meta.data.lastOkAt)}`);
    return 0;
  }
  if (sub === 'keepalive') {
    const minutes = Math.max(0, num('minutes', 60));
    // 最小 1 分钟：日志里显示的间隔必须和实际 sleep 一致，别出现「说 0.5 分实际 1 分」
    const intervalMin = Math.max(1, num('interval', 10));
    const once = has('once');

    if (has('json')) {
      const r = await runKeepalive({ minutes, intervalMin, once, logger: () => {} });
      log(JSON.stringify({ ok: r.ok, checks: r.checks, reason: r.reason, history: r.history }, null, 2));
      return r.ok ? 0 : 1;
    }

    log(
      `保活：${once ? '只查一次' : `每 ${intervalMin} 分钟查一次，最长 ${minutes} 分钟`}` +
        '（只读鉴权接口，不登录、不提交任何东西）',
    );
    const r = await runKeepalive({ minutes, intervalMin, once, logger: log });
    if (!r.ok) {
      log('✖ 会话已失效：' + (r.reason || ''));
      log('  处理：cxa auth login 重新登录；之后可再开保活，或把 `cxa auth keepalive --once` 挂到计划任务里。');
      return 1;
    }
    log(`✓ 保活结束：共查 ${r.checks} 次，会话仍然可用`);
    return 0;
  }
  // status
  const cookies = loadCookies();
  if (!Object.keys(cookies).length) {
    log('未找到 cookie。先运行 `cxa auth login`');
    return 1;
  }
  log(`本地 cookie: ${Object.keys(cookies).length} 个 (${maskCookieNames(cookies).join(', ')})`);
  const res = await request(`${ENDPOINTS.courseList}?view=json&rss=1`, { cookies });
  if (res.authenticated) {
    log('✓ 会话可用');
    return 0;
  }
  log('✖ 会话失效: ' + (res.json?.msg || res.status));
  return 1;
}

async function cmdCourses() {
  const { authenticated, courses, raw } = await listCourses();
  if (!authenticated) {
    if (has('json')) {
      log(JSON.stringify({ ok: false, authenticated: false, error: '会话失效，请先 auth login' }));
    } else {
      log('✖ 会话失效。先跑 `cxa auth login`');
      // 原始返回是诊断信息，默认不打印（冷启动时新用户不该看到一串 {"result":0...}）
      if (raw && has('verbose')) log('原始返回（--verbose）：' + JSON.stringify(raw).slice(0, 300));
    }
    return 1;
  }
  if (has('json')) {
    log(JSON.stringify({ ok: true, authenticated: true, count: courses.length, courses }, null, 2));
    return 0;
  }
  // --plain：给启动器的下拉框用（C# 侧不想为了一个下拉框引入 JSON 解析器）。
  // 一行一门课：courseId|classId|personId|课名|教师；字段里的 | 换成 ／ 免得切错列。
  if (has('plain')) {
    for (const c of courses) {
      const f = (v) => String(v ?? '').replace(/\|/g, '／').replace(/[\r\n]/g, ' ').trim();
      log([f(c.courseId), f(c.classId), f(c.personId), f(c.name), f(c.teacher)].join('|'));
    }
    return 0;
  }
  // --find <词>：按**用户的说法**找课（近义/缩写/漏字都算）。
  // 用户不会念平台上的全名：实测「传热学」找不到「传热传质学（理论）」，旧实现是纯子串匹配。
  const findWord = arg('find') || arg('q');
  if (findWord) {
    const hits = matchCourse(courses, findWord);
    if (has('json')) {
      log(JSON.stringify({ ok: true, query: findWord, count: hits.length, hits: hits.map((h) => ({ name: h.course.name, courseId: h.course.courseId, classId: h.course.classId, score: h.score, how: h.how })) }, null, 2));
      return 0;
    }
    if (!hits.length) {
      log(await explainMissingCourse(findWord, courses));
      return 1;
    }
    log(`「${findWord}」→ 最像的 ${hits.length} 门：\n`);
    for (const h of hits.slice(0, 8)) {
      log(`  ${h.course.name}   （${h.how}，${h.score} 分）`);
      log(`      courseId=${h.course.courseId}  classId=${h.course.classId}  教师 ${h.course.teacher || '—'}`);
    }
    log('\n用法：cxa chapters --cid <courseId> --clz <classId>，或 cxa materials --course "<课名>"');
    return 0;
  }

  log(`共 ${courses.length} 门课\n`);
  const pad = (s, n) => String(s ?? '').padEnd(n).slice(0, n);
  log(`${pad('courseId', 12)} ${pad('classId', 12)} ${pad('personId', 12)} ${pad('课程名', 34)} 教师`);
  log('-'.repeat(110));
  for (const c of courses) {
    log(`${pad(c.courseId, 12)} ${pad(c.classId, 12)} ${pad(c.personId, 12)} ${pad(c.name, 34)} ${c.teacher ?? ''}`);
  }
  return 0;
}

function resolvePersonId(courses, courseId) {
  const hit = courses.find((c) => String(c.courseId) === String(courseId));
  return hit ? hit.personId : null;
}

const PHASE_LABEL = {
  upcoming: '未开始',
  active: '进行中',
  ended: '已结束',
  unknown: '时间待定',
};

function fmtDate(d) {
  if (!(d instanceof Date)) return '?';
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

async function cmdExams() {
  const now = new Date();
  // `--json` **不等于** `--all`。2026-12-02 第三次外部评审实测：
  //   `cxa exams`（文本）说「没有未结束的考试」，`cxa exams --json` 却吐出 2 场 2025 年**已结束**的考试，
  //   且与 `--all` 逐字节相同；同一能力 `cx_exams {}`（MCP）返回 0 条 —— 两个入口两个答案。
  // 机器可读输出不该改变**取数范围**，只该改变**呈现格式**。
  const wantAll = has('all');

  const r = wantAll ? await listExams({ now }) : await pendingExams({ now });
  if (!r.ok) {
    log(`✖ 读取考试安排失败：${r.reason}`);
    if (r.evidence) log(`  证据：${JSON.stringify(r.evidence).slice(0, 200)}`);
    log('  先跑 `cxa auth status` 确认会话');
    return 1;
  }

  if (has('json')) {
    log(JSON.stringify({ ok: true, exams: r.exams }, null, 2));
    return 0;
  }

  if (!r.exams.length) {
    log(wantAll ? '没有考试记录。' : '没有未结束的考试。');
    log('  （加 --all 看全部历史考试）');
    return 0;
  }

  log(wantAll ? `共 ${r.exams.length} 场考试\n` : `未结束的考试 ${r.exams.length} 场\n`);
  const pad = (s, n) => String(s ?? '').padEnd(n).slice(0, n);

  log(`${pad('状态', 8)} ${pad('考试名称', 32)} ${pad('开始', 17)} ${pad('结束', 17)} ${pad('时长', 6)} 作答`);
  log('-'.repeat(100));
  for (const e of r.exams) {
    const phase = PHASE_LABEL[e.phase] || e.phase;
    log(
      `${pad(phase, 8)} ${pad(e.name, 32)} ${pad(fmtDate(e.start), 17)} ${pad(fmtDate(e.end), 17)} ` +
        `${pad(e.durationMin ? e.durationMin + '分' : '?', 6)} ${e.answerStatus || ''}`,
    );
  }
  return 0;
}

/**
 * 一门课「找不到」时，把话说清楚 —— 这是本项目最容易让人误判成「软件坏了」的一类。
 *
 * 实测场景（2026-12-02）：用户说「传热学」，学习通 54 门课程空间里没有它，
 * 但**课表里有「传热传质学」**（周三 3-4 节，博学楼 B 区 b401）——线下课。
 * 旧文案只说「没找到课程」，用户会以为是搜索坏了 / 名字打错了。
 * 现在的回答顺序：课表里有没有 → 有就说清「学习通没有它的课程空间」并给可行的下一步。
 */
async function explainMissingCourse(keyword, courses) {
  const sched = await fetchSchedule(request).catch(() => null);
  const lessons = sched && sched.ok ? sched.lessons || [] : [];
  const schedNames = [...new Set(lessons.map((l) => l.name))];
  const schedHits = matchCourse(schedNames.map((name) => ({ name })), keyword);
  if (schedHits.length) {
    const top = schedHits[0].course.name;
    const when = lessons
      .filter((l) => l.name === top)
      .slice(0, 3)
      .map((l) => `周${'日一二三四五六'[l.dayOfWeek]} ${l.beginNumber}-${l.beginNumber + l.length - 1} 节 ${l.startText}-${l.endText} · ${l.location || ''}`)
      .join('；');
    return (
      `「${keyword}」→ 你的课表里有「${top}」（${when}），但**学习通里没有这门课的课程空间**，` +
      `所以查不到章节/资料/作业（这不是搜错，也不是软件坏了）。\n` +
      `  · 看上课时间地点：cxa schedule --today（或 cxa plan）\n` +
      `  · 这门课若只在线下，就把课件/笔记交给我：cxa digest --dir <课件目录> --course "${top}"`
    );
  }
  const names = courses.map((c) => c.name).slice(0, 12);
  return (
    `没找到课程「${keyword}」（学习通 ${courses.length} 门课、课表 ${schedNames.length} 门课里都没有）。\n` +
    `  学习通前 12 门：${names.join(' / ')}\n` +
    `  课表里的课：${schedNames.slice(0, 12).join(' / ')}`
  );
}

/** 从 courses 里按 --course 名字或 --cid 找课程 */
async function resolveCourseArg() {
  const cid = num('cid');
  const clz = num('clz');
  const { authenticated, courses } = await listCourses();
  if (!authenticated) return { ok: false, reason: '会话失效，先跑 `cxa auth login`' };

  if (cid && clz) {
    const c = courses.find((x) => Number(x.courseId) === cid) || {};
    return {
      ok: true,
      course: { courseId: cid, clazzId: clz, cpi: num('cpi', c.personId), name: c.name || String(cid) },
    };
  }

  const keyword = arg('course');
  if (!keyword) return { ok: false, reason: '需要 --course <课程名> 或 --cid/--clz' };

  // 注意：matchCourse 现在返回 [{course, score, how}]（宽松匹配、按相似度排序），
  // 不是裸的课程数组 —— 2026-12-02 用户反馈「平台叫传热传质学（理论），我说传热学搜不到」。
  const hits = matchCourse(courses, keyword);
  if (!hits.length) {
    // 找不到时**统一走一个解释器**（课表里有没有 → 有就说清「学习通没有课程空间」）。
    // 不要在这里再写一份 —— 两处措辞一漂，用户看到的就是两种说法。
    return { ok: false, reason: await explainMissingCourse(keyword, courses) };
  }
  // 100 = 同名；88 = 一方包含另一方（「传热学」→「传热传质学（理论）」）—— 这两种几乎不可能撞车，直接认。
  // 更低分（如「高数」→「高等数学A（上）」的 70）必须列出来让**用户**确认，不替他猜。
  const confident = hits.length === 1 || hits[0].score >= 88;
  if (!confident) {
    const list = hits
      .slice(0, 8)
      .map((h) => `  ${h.course.name}（${h.how}，${h.score} 分；courseId=${h.course.courseId}）`)
      .join('\n');
    return {
      ok: false,
      reason: `「${keyword}」没有精确对应的课，最像的是这几门 —— 请写更完整的名字，或直接给 --cid/--clz：\n${list}`,
    };
  }

  const hit = hits[0].course;
  // 差点对不上时**说清楚**：用户才会知道系统认的是哪门课，而不是以为自己搜错了。
  const note = hits[0].score < 100 ? `按「${hits[0].how}」匹配到「${hit.name}」` : '';
  return {
    ok: true,
    course: {
      courseId: hit.courseId,
      clazzId: hit.classId, // 注意字段名是 classId，materials.mjs 内部叫 clazzId
      cpi: hit.personId,
      name: hit.name,
    },
    note,
  };
}

async function cmdSchedule() {
  const week = num('week') || null;
  const r = await fetchSchedule(request, week);
  if (!r.ok) {
    log(`✖ 读取课表失败：${r.reason}`);
    return 1;
  }

  const { meta, lessons } = r;
  const occ = expandOccurrences(meta, lessons);

  if (has('json')) {
    log(
      JSON.stringify(
        { ok: true, meta: { ...meta, firstWeekDate: meta.firstWeekDate?.toISOString() }, lessons, occurrences: occ.length },
        null,
        2,
      ),
    );
    return 0;
  }

  // --ics：导出全学期日历。toICS 早就在 schedule.mjs 里、cli 也早 import 了，
  // 但 cmdSchedule 一直没接——USAGE 第 137 行却承诺「--ics 导出全学期 .ics」（2026-11-29 修）
  if (has('ics')) {
    const dir = arg('ics');
    const target = path.join(dir, 'class-schedule.ics');
    fs.writeFileSync(target, toICS(occ, { name: meta.semesterLabel || '课程表' }), 'utf8');
    log(`已写出 ${target}（${occ.length} 个上课时段）`);
    return 0;
  }

  // ---- --today / --tomorrow：今天/明天上什么课 + 空闲时段 ----
  if (has('today') || has('tomorrow')) {
    const when = new Date();
    const isTomorrow = has('tomorrow');
    if (isTomorrow) when.setDate(when.getDate() + 1);

    const p = (n) => String(n).padStart(2, '0');
    const dateText = `${when.getFullYear()}-${p(when.getMonth() + 1)}-${p(when.getDate())}`;
    const dayNames = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    const wd = weekOfDate(when, meta.firstWeekDate);

    log(`${isTomorrow ? '明天' : '今天'} ${dateText} ${dayNames[when.getDay()]}` + (wd ? `（第 ${wd.week} 周）` : '（学期外）'));
    log('-'.repeat(80));

    const todays = lessonsOnDate(occ, when).filter((o) => o.startMin != null);
    if (!todays.length) {
      log('  没有课。');
    } else {
      for (const o of todays) {
        const secRange = `第${o.lesson.beginNumber}-${o.lesson.beginNumber + o.lesson.length - 1}节`;
        log(`  ${o.lesson.startText}-${o.lesson.endText}  ${secRange.padEnd(9)} ${o.lesson.name}`);
        log(`  ${' '.repeat(13)}  ${o.lesson.location}  ${o.lesson.teacher}`);
      }
      // 相邻课之间提醒换楼
      const locs = [...new Set(todays.map((o) => o.lesson.location).filter(Boolean))];
      if (locs.length > 1) {
        log('');
        log(`  ⚠ 今天涉及 ${locs.length} 个教室：${locs.join(' / ')}，注意换楼时间`);
      }
    }

    const free = freeSlotsOnDate(occ, when);
    if (free.length) {
      log('');
      log('  空闲：' + free.map((s) => `${s.startText}-${s.endText}`).join(' · '));
    }
    return 0;
  }

  // ---- 默认：某周表格 ----
  const targetWeek = week || meta.currentWeek;
  log(`${meta.userName || ''} ${meta.semesterLabel}  当前第 ${meta.currentWeek} 周`);
  log(`共 ${lessons.length} 节课记录，节次表 ${meta.sectionTimes.length} 节\n`);

  if (targetWeek) {
    const text = formatWeek(occ, { week: targetWeek });
    log(`第 ${targetWeek} 周`);
    log('-'.repeat(80));
    log(text || '（这周没有课）');
  }

  // ---- 导出 .ics ----
  const icsDir = arg('ics');
  if (icsDir) {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const name = arg('name', `课程表-${meta.schoolYear || ''}${meta.semester ? 'S' + meta.semester : ''}`.trim());
    const dest = path.join(icsDir, `${name}.ics`);
    const range = { fromWeek: num('from-week') || undefined, toWeek: num('to-week') || undefined };
    const picked = expandOccurrences(meta, lessons, range);
    const noTime = picked.filter((o) => o.startMin == null).length;
    // 提醒：默认提前 20 分钟（换楼常常要走 10 分钟）；--no-alarm 关掉，--alarm N 改
    const alarmMinutes = has('no-alarm') ? 0 : num('alarm', 20);
    fs.mkdirSync(icsDir, { recursive: true });
    fs.writeFileSync(dest, toICS(picked, { name, alarmMinutes }), 'utf8');
    log('');
    log(`✓ 已导出 ${picked.length} 个事件 → ${dest}`);
    if (noTime) log(`  ⚠ 其中 ${noTime} 个没有节次时间，未写入日历（不编时刻）`);
    if (alarmMinutes > 0) log(`  每个事件带提前 ${alarmMinutes} 分钟提醒（--no-alarm 可关）`);
    log('  导入方式：手机日历 App 里「添加日历 → 从文件导入」选这个 .ics');
  } else {
    log('');
    log('提示：--today / --tomorrow 看今天明天；--ics <目录> 导出日历（带提醒）');
  }
  return 0;
}

/**
 * cxa digest —— 把课件正文变成「复习手册骨架」。
 *
 * 输入是 `cxa materials --download <dir> --extract` 产出的 `_text/*.txt`。
 * 输出是确定性三件事：章节分布、原题清单（带答案）、题目密度排序。
 *
 * **它不写手册**。写手册要讲原理、补例子、押题，那是模型的活；
 * 工具只保证「老师自己给过的题一道不漏地摆出来」——这是押题信号最强的一层。
 */
async function cmdDigest() {
  const dir = arg('dir');
  if (!dir) {
    log('✖ 需要 --dir <_text 目录>');
    log('  先跑：cxa materials --course <课名> --download <目录> --extract');
    return 2;
  }
  if (!fs.existsSync(dir)) {
    log(`✖ 目录不存在：${dir}`);
    return 2;
  }
  const names = fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.txt'));
  if (!names.length) {
    log(`✖ ${dir} 里没有 .txt（应该指向 _text 目录）`);
    return 2;
  }
  const files = names.map((name) => ({ name, text: fs.readFileSync(path.join(dir, name), 'utf8') }));
  const d = buildDigest({ files, course: arg('course', '') });

  if (has('json')) {
    log(JSON.stringify(d, null, 2));
    return 0;
  }

  const md = renderDigest(d);
  const out = arg('out');
  const docxPath = arg('docx');
  log(
    `扫了 ${files.length} 份课件 → ${d.totalPages} 页 / ${d.stats.questions} 道题` +
      `（选择 ${d.stats.choice} / 判断 ${d.stats.tf} / 计算 ${d.stats.calc} / 问答 ${d.stats.qa}）`,
  );
  for (const g of d.gaps) log(`  ⚠ ${g.file}：${g.why}`);

  // ---- --csv：把抽出来的题导成 Excel 能直接打开的 CSV（BOM + RFC4180 转义）----
  const csvOut = arg('csv');
  if (csvOut) {
    const { toCSVWithBOM, questionsToRows, QUESTION_HEADERS } = await import('./export/csv.mjs');
    const rows = questionsToRows(d.questions);
    if (!rows.length) {
      log('✖ 一份题都没抽到，不写空 CSV（先看上面的 gaps 说明）');
      return 2;
    }
    fs.writeFileSync(csvOut, toCSVWithBOM(rows, QUESTION_HEADERS), 'utf8');
    log(`✓ 题库 CSV：${csvOut}（${rows.length} 行 · 带 UTF-8 BOM，Excel/WPS 双击不乱码）`);
  }

  // ---- --extra：外部题库（网上抓的）先跟老师题库去重，再谈"补充" ----
  const extraPath = arg('extra');
  if (extraPath) {
    if (!fs.existsSync(extraPath)) {
      log(`✖ --extra 的文件不存在：${extraPath}`);
      return 2;
    }
    const { parseInlineQuestions, mergeExtra } = await import('./study/digest.mjs');
    const extraQs = parseInlineQuestions(fs.readFileSync(extraPath, 'utf8'));
    if (!extraQs.length) {
      log(`✖ ${extraPath} 里没解析出题（要「题号．题干（答案）」这种行式格式）`);
      return 2;
    }
    // 只拿"老师给过的题"当对照池：外部题 vs 老师题，而不是外部题互相比
    const m = mergeExtra(extraQs, d.questions);
    log('');
    log(`外部题库 ${path.basename(extraPath)}：解析 ${m.stats.extra} 道（有答案 ${extraQs.length} 道）`);
    log(
      `与老师 ${d.stats.questions} 题比对（阈值 ${m.stats.threshold}）：` +
        `重复 ${m.stats.dup} 道 / 新增 ${m.stats.fresh} 道` +
        `｜最高相似度 ${m.stats.maxScore}${m.stats.dup === 0 ? '（说明这批题确实不重复，不是判据没跑）' : ''}`,
    );
    for (const x of m.dup.slice(0, 8)) {
      log(`  重 min ${x.score}｜${x.stem.slice(0, 28)}… ↔ 老师：${String(x.matchedTo).slice(0, 24)}…`);
    }
    if (m.dup.length > 8) log(`  ……另有 ${m.dup.length - 8} 道重复`);
    log('提示：重复的不用再练；新增的只在①做完之后才看。');
  }

  if (out) {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, md, 'utf8');
    log(`✓ markdown 已写 ${out}（${Buffer.byteLength(md, 'utf8')} 字节）`);
  }
  if (docxPath) {
    // 交给学生的东西必须是能直接打开的文件，不是终端里的 markdown
    const { renderDigestDocx } = await import('./export/docx.mjs');
    fs.mkdirSync(path.dirname(docxPath), { recursive: true });
    const buf = renderDigestDocx(d, { author: '超星学习通小助手' });
    fs.writeFileSync(docxPath, buf);
    log(`✓ Word 已写 ${docxPath}（${buf.length} 字节）`);
  }
  if (!out && !docxPath) {
    log('');
    log(md);
  }
  return 0;
}

/**
 * cxa remind —— 把四个来源合成一张「接下来该干什么」的清单。
 *
 * 四件事分别是：上课（时间+地点）、作业截止、考试、老师发来的消息。
 * 前三个靠时间点提醒；消息没有时间点，只进当日清单并被 `--sync` 记进本地台账。
 *
 * 默认**只读**：不写任何文件、不发任何消息。
 * 只有显式 `--sync`（落本地台账）和 `--ics <目录>`（导出日历）才写盘，
 * 而且都写在本机配置目录，不碰学习通平台。
 *
 * 为什么要 .ics 而不是常驻进程：手机日历自带推送，用户不用为了"提醒"开一个后台。
 * 真要定时推送：`cxa remind --tick` **已实现**（幂等，只推窗口内要开始的事），
 * 但**装计划任务属于持久副作用**，得由用户拍板（`cxa remind --schedule windows` 只打印命令，不替你装）。
 */

/**
 * `cxa handout --dir <_text 目录> [--course 名] [--out 文件] [--max-chars N]`
 *
 * 把课件正文 + 题目 + **给 AI 的指令**组装成一份 Markdown——用户复制粘给自己的 AI 客户端
 * （豆包 / DeepSeek / ChatGPT）就能问这门课。
 * **项目不内置 AI、不要任何 key**：不同学校的模型、不同客户端的偏好都不一样，替用户选模型是错的。
 */
async function cmdHandout() {
  const dir = arg('dir');
  if (!dir) {
    log('✖ 需要 --dir <_text 目录>');
    log('  先跑：cxa materials --course <课名> --download <目录> --extract');
    return 2;
  }
  if (!fs.existsSync(dir)) {
    log(`✖ 目录不存在：${dir}`);
    return 2;
  }
  const names = fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.txt'));
  if (!names.length) {
    log(`✖ ${dir} 里没有 .txt（应该指向 _text 目录）`);
    return 2;
  }
  const files = names.map((name) => ({ name, text: fs.readFileSync(path.join(dir, name), 'utf8') }));
  const md = buildHandout({ files, course: arg('course', ''), maxChars: num('max-chars', 60000) });

  const out = arg('out');
  if (out) {
    let p = path.resolve(out);
    // --out 给的是目录：按课名拼默认文件名（原来直接拿目录当文件写，报 EISDIR）
    if (fs.existsSync(p) && fs.statSync(p).isDirectory()) {
      const safeCourse = (arg('course', '') || '课程').replace(/[\\/:*?"<>|]/g, '_');
      p = path.join(p, `讲义-${safeCourse}.docx`);
    }
    fs.mkdirSync(path.dirname(p), { recursive: true });
    // 扩展名是 .docx 就真写 docx：原来把 Markdown 塞进 .docx，Word 打开报「已损坏」（前两字节 "# "）
    if (/\.docx$/i.test(p)) {
      const { renderMarkdownDocx } = await import('./export/docx.mjs');
      const buf = renderMarkdownDocx(md, { title: arg('course', '') || '讲义' });
      fs.writeFileSync(p, buf);
      log(`✓ 已写 ${p}（Word 文档 ${(buf.length / 1024).toFixed(1)} KB；讲义 ${md.length} 字）`);
      return 0;
    }
    fs.writeFileSync(p, md, 'utf8');
    log(`✓ 已写 ${p}（${md.length} 字；粘到你的 AI 客户端即可）`);
    return 0;
  }
  log(md);
  return 0;
}

/**
 * 给提醒链路取「作业状态」：只查**要提醒的那几门课**，不逐条开浏览器。
 *
 * 为什么要它：通知中心只带「作业入口 + 截止时间」，不带提交状态。
 * 于是「待批阅」（已交、等老师批）会被当成「未交」推给学生——实测误报两条。
 *
 * 代价与节流：
 *   - 每门课开一次浏览器取作业页（约 10-20 秒），所以**只查事件里出现过的课**；
 *   - 结果按 courseId 缓存到本地，10 分钟内复用（定时巡检不会每次都重开浏览器）；
 *   - `--no-work-status` 可整段关掉（快路径，但提醒可能含「待批阅」误报）。
 */
async function fetchWorkStatusForCourses(courseNames, { headed = false } = {}) {
  const cacheFile = path.join(homeDir(), 'work-status-cache.json');
  const TTL = 10 * 60 * 1000;
  let cache = {};
  try {
    cache = JSON.parse(fs.readFileSync(cacheFile, 'utf8')) || {};
  } catch {
    cache = {};
  }

  const { courses } = await listCourses({ cookies: loadCookies() });
  // 通知里的 courseName 与课程列表的 name 常一字不差，但也见过尾部带空格/括号的
  const norm = (s) => String(s || '').replace(/\s+/g, '').trim();
  const targets = [];
  for (const want of courseNames) {
    const c = courses.find((x) => norm(x.name) === norm(want)) || courses.find((x) => norm(x.name).includes(norm(want)) || norm(want).includes(norm(x.name)));
    if (!c) continue;
    const key = String(c.courseId);
    const hit = cache[key];
    if (hit && Date.now() - hit.at < TTL && Array.isArray(hit.works)) {
      targets.push({ course: c, works: hit.works, cached: true });
      continue;
    }
    targets.push({ course: c, works: null, cached: false });
  }

  const needFetch = targets.filter((t) => !t.cached);
  if (needFetch.length) {
    const session = await ChromeSession.launch({ headless: !headed, cookies: loadCookies() });
    try {
      for (const t of needFetch) {
        try {
          const r = await fetchWorkList(session, {
            courseId: t.course.courseId,
            classId: t.course.clazzId || t.course.classId,
            personId: t.course.personId || t.course.cpi,
          });
          if (r.ok) {
            t.works = (r.works || []).map((w) => ({ title: w.title, status: w.status, endAt: w.endAt || null }));
            cache[String(t.course.courseId)] = { at: Date.now(), works: t.works };
          } else {
            t.error = r.reason;
          }
        } catch (e) {
          t.error = e.message;
        }
      }
    } finally {
      await session.close();
    }
    try {
      fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
      fs.writeFileSync(cacheFile, JSON.stringify(cache), 'utf8');
    } catch {
      /* 缓存写不了不影响正确性，只是下次要重查 */
    }
  }

  const out = [];
  const missing = [];
  for (const t of targets) {
    if (!t.works) {
      missing.push({ course: t.course.name, reason: t.error || '没取到' });
      continue;
    }
    // 带上课程名，便于与通知里的 courseName 对齐（不同课可能同名作业）
    for (const w of t.works) out.push({ ...w, course: t.course.name });
  }
  return { works: out, missing, fetched: needFetch.length, cached: targets.length - needFetch.length };
}

async function cmdRemind() {
  const days = num('days', 7);
  const now = Date.now();
  const problems = [];
  let occurrences = [];
  let exams = [];
  let notices = [];

  if (!has('no-schedule')) {
    const r = await fetchSchedule(request, null);
    if (r.ok) occurrences = expandOccurrences(r.meta, r.lessons);
    else problems.push(`课表：${r.reason}`);
  }
  if (!has('no-exams')) {
    const r = await listExams({ now: new Date(now) });
    if (r.ok) exams = r.exams || [];
    else problems.push(`考试：${r.reason}`);
  }
  if (!has('no-notices')) {
    const r = await fetchAllNotices(request, { maxPages: num('pages', 3) });
    if (r.ok) notices = r.notices || [];
    else problems.push(`通知：${r.reason}`);
  }

  // 作业状态（2026-12-01 修）：通知只带截止时间，不带「交没交」，
  // 不接状态就会把「待批阅」（已交等批）当成「未交」推给学生——实测误报两条。
  // 只查事件里出现过的课（按课程批量 + 10 分钟缓存），不逐条开浏览器。
  let works = [];
  let workStatusGathered = '';
  if (!has('no-work-status') && notices.length) {
    try {
      const pre = buildEvents({ occurrences, exams, notices, now, days });
      const names = [...new Set(pre.events.filter((e) => e.kind === 'work' && e.course).map((e) => e.course))];
      if (names.length) {
        const t0 = Date.now();
        const r = await fetchWorkStatusForCourses(names, { headed: has('headed') });
        works = r.works;
        workStatusGathered =
          `作业状态：查了 ${names.length} 门课（新查 ${r.fetched} / 缓存 ${r.cached}），` +
          `拿到 ${works.length} 条 · ${((Date.now() - t0) / 1000).toFixed(0)}s` +
          (r.missing.length ? `；没取到：${r.missing.map((m) => m.course).join('、')}` : '');
      }
    } catch (e) {
      problems.push('作业状态：' + e.message);
    }
  }

  const { events, undated, stats, skippedWork = [] } = buildEvents({ occurrences, exams, notices, works, now, days });

  // ---- --delivery：两条送达路并排摆出来，让人自己选 ----
  if (has('delivery') || has('howto')) {
    const { deliveryGuide } = await import('./remind/delivery.mjs');
    log(deliveryGuide());
    return 0;
  }

  // ---- --tick：一次性、幂等。给计划任务 / 常驻调用，不自己建任何东西 ----
  if (has('tick')) {
    const { pickDue, loadState, saveState } = await import('./remind/tick.mjs');
    const windowMin = num('window', 70);
    const stateFile = path.join(homeDir(), 'remind-state.json');
    const state = loadState(stateFile);
    const { due, skipped } = pickDue(events, { now, windowMin, pushed: state.pushed });
    if (!due.length) {
      log(`本次没有要提醒的（窗口 ${windowMin} 分钟，已推过 ${skipped} 条）。`);
      return 0;
    }
    const cfg = (await import('./notify/config.mjs')).resolveConfig();
    const lines = due.map(
      (e) =>
        `${fmt(e.start)} [${e.kind === 'class' ? '上课' : e.kind === 'work' ? '作业' : e.kind === 'exam' ? '考试' : '消息'}] ${e.title}` +
        `${e.location ? ` · ${e.location}` : ''}`,
    );
    const text = `接下来 ${windowMin} 分钟有 ${due.length} 件事：\n\n${lines.join('\n')}`;
    const r = await notify(cfg, text);
    if (!r.ok) {
      log(`✖ 推送失败：${r.reason}（本次不记账，下次还会再试）`);
      return 1;
    }
    for (const e of due) state.pushed[e.id] = new Date(now).toISOString();
    saveState(stateFile, state);
    log(`✓ 推送 ${due.length} 条 → ${cfg.channel}${r.path ? ` (${r.path})` : ''}；跳过 ${skipped} 条已推过的`);
    for (const l of lines) log(`  ${l}`);
    return 0;
  }

  // ---- --schedule：只打印怎么装，不装 ----
  if (arg('schedule')) {
    const { schedulerRecipes } = await import('./remind/tick.mjs');
    const cliAbs = path.resolve(process.argv[1] || '');
    log(
      schedulerRecipes({
        kind: arg('schedule'),
        self: process.argv[1],
        nodePath: process.execPath,
        cliPath: cliAbs,
        batPath: path.join(path.dirname(cliAbs), '..', 'cxa-remind.bat'),
      }),
    );
    return 0;
  }


  if (has('json')) {
    log(JSON.stringify({ ok: true, days, stats, events, undated, skippedWork, problems, workStatus: workStatusGathered || null }, null, 2));
    return 0;
  }

  log(renderEvents(events, { now, days }));

  // 状态过滤的结果要看得见：否则「某条作业没进清单」会被当成丢了
  if (workStatusGathered) log(`\n· ${workStatusGathered}`);
  if (skippedWork.length) {
    log(`· ${skippedWork.length} 条作业因状态不是「待做」未进清单（已交/已完成/已过期，不是漏了）：`);
    for (const w of skippedWork.slice(0, 6)) {
      log(`    - [${w.course || '?'}] ${w.title} → ${w.status}（匹配方式 ${w.how}）`);
    }
  } else if (!has('no-work-status') && notices.length) {
    log('\n· 作业状态：本次没有需要过滤的（没有「待批阅/已完成」的作业要提醒）');
  }

  if (problems.length) {
    log('');
    for (const p of problems) log(`  ⚠ ${p}（这部分没参与合成，不是"没有"）`);
  }
  if (undated.length) {
    log('');
    log(`⚠ ${undated.length} 条读到了但没有可用时间，未进清单（不是丢弃）：`);
    for (const u of undated.slice(0, 5)) log(`  - [${u.source}] ${u.title || u.id}：${u.why}`);
  }

  if (has('sync')) {
    const dir = homeDir();
    const file = path.join(dir, 'inbox.jsonl');
    fs.mkdirSync(dir, { recursive: true });
    let seen = [];
    if (fs.existsSync(file)) {
      seen = fs
        .readFileSync(file, 'utf8')
        .split(/\r?\n/)
        .filter(Boolean)
        .map((l) => {
          try {
            return JSON.parse(l).id;
          } catch {
            return null;
          }
        })
        .filter(Boolean);
    }
    const fresh = diffInbox(seen, notices);
    if (fresh.length) {
      const lines = fresh
        .map((n) =>
          JSON.stringify({
            syncedAt: new Date().toISOString(),
            id: n.id,
            courseName: n.courseName,
            title: n.title,
            sender: n.sender,
            insertTime: n.insertTime,
            isRead: n.isRead,
            content: n.content,
          }),
        )
        .join('\n');
      fs.appendFileSync(file, `${lines}\n`, 'utf8');
    }
    log('');
    log(`✓ 收件箱：新增 ${fresh.length} 条，累计 ${seen.length + fresh.length} 条 → ${file}`);
  }

  const icsDir = arg('ics');
  if (icsDir) {
    fs.mkdirSync(icsDir, { recursive: true });
    const dest = path.join(icsDir, `提醒-${days}天.ics`);
    const alarmOverride = has('alarm') ? num('alarm') : null;
    fs.writeFileSync(dest, eventsToICS(events, { name: `学习通提醒·${days}天`, alarmOverride }), 'utf8');
    const { icsImportGuide } = await import('./remind/delivery.mjs');
    log(
      icsImportGuide({
        count: events.length,
        dest,
        warn: undated.map((u) => `${u.title || u.summary || '(无标题)'}：正文里既没有开始也没有结束时间`),
      }),
    );
  } else {
    log('');
    log('提示：--sync 把老师消息记进本地台账；--ics <目录> 导出 .ics（手机日历自己会提醒）');
  }
  return 0;
}

/**
 * 时间规划：把「课表 + 考试 + 空闲时段」合成一份，用来安排复习与写作业。
 *
 * 只输出**事实**（哪天上什么课、哪天有考试、哪天几段空闲），建议留给使用者或 AI。
 * 不替人决定"该几点学习"——那取决于很多程序不知道的事。
 */
async function cmdPlan() {
  if (has('json')) {
    log(JSON.stringify({ ok: false, error: '该命令输出人类可读文本，未提供 --json 结构', hint: '去掉 --json 运行' }));
    return 0;
  }
  const days = num('days', 14);

  const r = await fetchSchedule(request);
  if (!r.ok) {
    log(`✖ 读取课表失败：${r.reason}`);
    return 1;
  }
  const { meta, lessons } = r;
  const occ = expandOccurrences(meta, lessons);

  const ex = await pendingExams();
  const exams = ex.ok ? ex.exams : [];

  const p = (n) => String(n).padStart(2, '0');
  const dayNames = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  log(`${meta.userName || ''} ${meta.semesterLabel} · 当前第 ${meta.currentWeek} 周`);
  log(`未来 ${days} 天安排`);
  log('');

  const busyDays = [];
  let totalFreeMin = 0;

  for (let i = 0; i < days; i++) {
    const d = new Date(today);
    d.setDate(d.getDate() + i);
    const dateText = `${p(d.getMonth() + 1)}-${p(d.getDate())}`;

    const dayLessons = lessonsOnDate(occ, d).filter((o) => o.startMin != null);
    const free = freeSlotsOnDate(occ, d);
    const freeMin = free.reduce((s, x) => s + x.minutes, 0);
    totalFreeMin += freeMin;

    // 当天有考试吗（按本地日期比对）
    const dayExams = exams.filter(
      (e) => e.start && e.start.getFullYear() === d.getFullYear() && e.start.getMonth() === d.getMonth() && e.start.getDate() === d.getDate(),
    );

    if (!dayLessons.length && !dayExams.length) continue; // 没课没考的空白日略过，免得列表太长
    busyDays.push(d);

    log(`${i === 0 ? '今天' : i === 1 ? '明天' : dayNames[d.getDay()]} ${dateText}`);
    for (const e of dayExams) {
      log(`  ⚠ 考试  ${p(e.start.getHours())}:${p(e.start.getMinutes())}  ${e.name}  （${e.durationMin || '?'} 分钟）`);
    }
    for (const o of dayLessons) {
      log(`  ${o.lesson.startText}-${o.lesson.endText}  ${o.lesson.name}  ${o.lesson.location}`);
    }
    if (free.length) log(`  空闲  ${free.map((s) => `${s.startText}-${s.endText}`).join(' · ')}`);
    log('');
  }

  if (!busyDays.length) {
    log('（未来这些天没有课也没有考试）');
    log('');
  }

  // 考试倒计时
  if (exams.length) {
    log('--- 考试倒计时 ---');
    for (const e of exams.slice(0, 10)) {
      if (!e.start) continue;
      const d = Math.ceil((new Date(e.start.getFullYear(), e.start.getMonth(), e.start.getDate()) - today) / 86400000);
      const when = d === 0 ? '今天' : d > 0 ? `还有 ${d} 天` : `${-d} 天前`;
      log(`  ${when.padEnd(10)} ${p(e.start.getMonth() + 1)}-${p(e.start.getDate())}  ${p(e.start.getHours())}:${p(e.start.getMinutes())}  ${e.name}`);
    }
    log('');
  }

  // 空闲汇总（帮助判断"有多少可支配时间"）
  const freeHours = (totalFreeMin / 60).toFixed(1);
  // 待办 / 作业（通知附件，约 0.4s；完整列表走 cxa work --all）
  let planWorks = [];
  try {
    const nt = await fetchAllNotices(request, { maxPages: 1 });
    if (nt.ok) planWorks = pickWorkItems(nt.notices);
  } catch {
    /* 通知失败不影响计划主体 */
  }
  log('--- 待办 / 作业 ---');
  if (!planWorks.length) {
    log('  暂无');
  } else {
    for (const w of planWorks.slice(0, 6)) log(`  [${w.courseName || '课程'}] ${w.title}`);
    if (planWorks.length > 6) {
      log(`  …还有 ${planWorks.length - 6} 条（cxa work --all 看全量）`);
    }
  }
  log('');

  log(`--- 汇总 ---`);
  log(`  有课/有考的日子：${busyDays.length} 天`);
  log(`  可支配空闲：约 ${freeHours} 小时（按 8:00-22:00 扣掉上课时间算）`);
  log(`  未结束考试：${exams.length} 场`);
  log('');
  log('提示：加 --days 30 看更远；cxa exams 看考试详情；cxa schedule --ics <目录> 导日历（带提醒）');
  return 0;
}

/**
 * 生成一段 Markdown 简报，供直接粘给任何 AI 客户端（豆包/千问/WorkBuddy/DSH…）。
 *
 * 为什么需要这个而不是只做 .ics：
 *   手机端的聊天 AI 读不到你电脑上的文件，也不能按时间主动推消息。
 *   但把这段文本粘过去，它就能做复习规划、算时间、答疑。
 *   数据在电脑、AI 在手机、用文本搭桥 —— 这是双端互通真正落地的形态。
 *
 * 输出刻意是 Markdown 而不是表格：AI 和人都好读，粘进聊天框不会散架。
 */
/**
 * 生成简报文本（Markdown）。cmdBrief 与 cxa notify 共用这一份，避免两条路各写一套。
 */
function buildBriefText(meta, lessons, occ, exams, days, works = []) {
  const p = (n) => String(n).padStart(2, '0');
  const dayNames = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const out = [];
  const d0 = new Date(today);
  out.push(`# ${d0.getFullYear()}-${p(d0.getMonth() + 1)}-${p(d0.getDate())} ${dayNames[d0.getDay()]} · 第 ${meta.currentWeek} 周`);
  out.push('');
  out.push(`学期：${meta.semesterLabel}　共 ${new Set(lessons.map((l) => l.name)).size} 门课 / ${lessons.length} 个时段`);
  out.push('');

  const todayLessons = lessonsOnDate(occ, today).filter((o) => o.startMin != null);
  out.push('## 今天');
  if (!todayLessons.length) {
    out.push('没课。');
  } else {
    for (const o of todayLessons) {
      out.push(`- ${o.lesson.startText}-${o.lesson.endText}　**${o.lesson.name}**　${o.lesson.location}　${o.lesson.teacher}`);
    }
    const locs = [...new Set(todayLessons.map((o) => o.lesson.location).filter(Boolean))];
    if (locs.length > 1) out.push(`- ⚠ 今天在两个教室：${locs.join(' / ')}，注意换楼`);
  }
  out.push('');

  const freeToday = freeSlotsOnDate(occ, today);
  if (freeToday.length) {
    const total = freeToday.reduce((s, x) => s + x.minutes, 0);
    out.push(`空闲：${freeToday.map((s) => `${s.startText}-${s.endText}`).join(' · ')}（合计约 ${(total / 60).toFixed(1)} 小时）`);
    out.push('');
  }

  // 待办 / 作业（用通知附件，快；完整列表走 cxa work --all）
  out.push('## 待办 / 作业');
  if (!works.length) {
    out.push('暂无。');
  } else {
    const top = works.slice(0, 8);
    for (const w of top) out.push(`- [${w.courseName || '课程'}] ${w.title}`);
    if (works.length > top.length) {
      out.push(`- …还有 ${works.length - top.length} 条（cxa work --all 看全量）`);
    }
  }
  out.push('');

  out.push(`## 未来 ${days} 天`);
  let any = false;
  for (let i = 1; i < days; i++) {
    const d = new Date(today);
    d.setDate(d.getDate() + i);
    const ls = lessonsOnDate(occ, d).filter((o) => o.startMin != null);
    const dayExams = exams.filter(
      (e) => e.start && e.start.getFullYear() === d.getFullYear() && e.start.getMonth() === d.getMonth() && e.start.getDate() === d.getDate(),
    );
    if (!ls.length && !dayExams.length) continue;
    any = true;
    out.push('');
    out.push(`**${p(d.getMonth() + 1)}-${p(d.getDate())} ${dayNames[d.getDay()]}**`);
    for (const e of dayExams) {
      out.push(`- 🔴 考试 ${p(e.start.getHours())}:${p(e.start.getMinutes())}　${e.name}（${e.durationMin || '?'} 分钟）`);
    }
    for (const o of ls) {
      out.push(`- ${o.lesson.startText}-${o.lesson.endText}　${o.lesson.name}　${o.lesson.location}`);
    }
  }
  if (!any) out.push('没有课也没有考试。');
  out.push('');

  if (exams.length) {
    out.push('## 考试倒计时');
    for (const e of exams.slice(0, 10)) {
      if (!e.start) continue;
      const d = Math.ceil((new Date(e.start.getFullYear(), e.start.getMonth(), e.start.getDate()) - today) / 86400000);
      out.push(
        `- ${d === 0 ? '今天' : d > 0 ? `还有 ${d} 天` : `已过 ${-d} 天`}　${p(e.start.getMonth() + 1)}-${p(e.start.getDate())} ${p(e.start.getHours())}:${p(e.start.getMinutes())}　${e.name}`,
      );
    }
    if (exams.length > 10) out.push(`- …还有 ${exams.length - 10} 场未列（共 ${exams.length} 场）`);
    out.push('');
  }

  return out.join('\n');
}

async function cmdBrief() {
  const days = num('days', 7);

  const r = await fetchSchedule(request);
  if (!r.ok) {
    log(`✖ 读取课表失败：${r.reason}`);
    return 1;
  }
  const { meta, lessons } = r;
  const occ = expandOccurrences(meta, lessons);

  const ex = await pendingExams();
  const exams = ex.ok ? ex.exams : [];

  // 待办 / 作业用通知附件（快，约 0.4s）；完整作业列表走 cxa work（20s，不放简报里）
  let works = [];
  try {
    const nt = await fetchAllNotices(request, { maxPages: 1 });
    if (nt.ok) works = pickWorkItems(nt.notices);
  } catch {
    /* 通知失败不影响简报主体 */
  }

  // 文本生成抽到 buildBriefText，cxa notify 也用它，避免两条路各写一套
  const text = buildBriefText(meta, lessons, occ, exams, days, works);

  /**
   * 这里本来有个 --copy（直接进剪贴板）。
   * 实测不可靠：Windows 上把中文通过 spawnSync 的 stdin 传给 clip.exe 会被按 ANSI
   * 截断（只进去 12 个字符）；改用 powershell Set-Clipboard + [Console]::In.ReadToEnd()
   * 同样失败（剪贴板里留着旧内容，长度对不上）。
   * 删掉而不是留着 —— 一个"有时能复制"的开关比没有更糟，用户会以为内容在里面然后粘错。
   * 正文照常打到 stdout，选中复制即可。要用推送就走 cxa notify。
   */
  if (has('json')) {
    log(JSON.stringify({ ok: true, markdown: text }));
    return 0;
  }
  log(text);
  return 0;
}

/**
 * 通知：把「今天上什么课」推到手机上。
 *
 * 这是三条提醒路里的第 ③ 条 —— 比 .ics 多一层（能推富文本、能推考试倒计时），
 * 但要电脑开机。三条路都留着，用户按"不能漏的走 .ics、顺带看走的推"来选。
 *
 *   cxa notify channels         看有哪些通道、各自怎么拿 key
 *   cxa notify set --channel wecom --key xxx    保存配置
 *   cxa notify status           看当前配置（不打印 key 全文）
 *   cxa notify test             发一条测试消息，确认通
 *   cxa notify brief [--days 7] 把简报推到手机
 */
async function cmdNotify() {
  const action = (process.argv[3] || 'status').toLowerCase();

  if (action === 'channels') {
    log('可用通道（都不需要装依赖）：\n');
    for (const [id, ch] of Object.entries(CHANNELS)) {
      log(`  ${id.padEnd(12)} ${ch.label}`);
      log(`  ${' '.repeat(12)} ${ch.how}`);
      log('');
    }
    log('拿到 key 后：cxa notify set --channel <通道> --key <key>');
    log('然后：      cxa notify test');
    return 0;
  }

  if (action === 'guide') {
    const { pushGuide } = await import('./notify/guide.mjs');
    // `cxa notify guide ntfy` 与 `cxa notify guide --channel ntfy` 都认，别让人猜语法
    const ch = arg('channel', '') || process.argv[4] || '';
    log(pushGuide(ch));
    return 0;
  }

  if (action === 'setup') {
    // 一条命令走完「填 key → 立即真发一条 → 报告结果」，不让人在两条命令之间猜
    const channel = arg('channel', 'pushplus');
    const key = arg('key', '');
    const { checkKeyShape } = await import('./notify/guide.mjs');
    if (!CHANNELS[channel]) {
      log(`✖ 未知通道「${channel}」。可用：${Object.keys(CHANNELS).join(' / ')}`);
      return 2;
    }
    if (!key) {
      log(`✖ 需要 --key <token>。先跑 cxa notify guide ${channel} 看怎么拿。`);
      return 2;
    }
    const shape = checkKeyShape(channel, key);
    if (!shape.ok) {
      log(`✖ ${shape.reason}`);
      log(`  先跑 cxa notify guide ${channel}`);
      return 2;
    }
    const saved = saveConfig({ channel, key });
    log(`✓ 已保存到 ${saved.path}`);
    log('现在真发一条，验证能不能到你手机……');
    const cfg = resolveConfig();
    const r = await notify(cfg, '这是一条测试消息。\n\n如果你在微信里看到它，说明推送这条路通了。');
    if (!r.ok) {
      log(`✖ 发送失败：${r.reason}`);
      log('');
      log('排查：');
      if (channel === 'pushplus') {
        log('  1. token 是否复制完整（不要在中间加空格/换行）');
        log('  2. PushPlus 是否已关注公众号「pushplus 推送加」——没关注收不到');
        log('  3. 免费额度是否用完（code 里会写）');
        log('  4. 换个网络再试（个别网络到 pushplus.plus 会慢）');
      } else if (channel === 'ntfy') {
        log('  1. 话题名是否和手机 App 里订阅的完全一致（大小写也算）');
        log('  2. 手机能不能打开 https://ntfy.sh/<话题名>（浏览器里能看到消息就说明通）');
        log('  3. App 的通知权限、后台运行白名单是否给足');
      } else if (channel === 'ggsuper') {
        log('  1. code-200：token 错了/失效，回 App 重新复制 32 位那串');
        log('  2. code-300：**1 小时最多 3 条**，等一会儿再试（这是它真正的限制）');
        log('  3. code-400：接收方当天次数用完了，明天再来');
        log('  4. 手机没收到但返回 80000000：查 App 的通知权限 / 后台白名单');
      } else if (channel === 'url') {
        log('  1. 地址是否完整（含 https://，别漏尾部那段随机 ID）');
        log('  2. 对方是否要特定参数名（有的要 text=、有的要 content=）——这种得看它的文档');
        log('  3. 这条通道没有统一业务码，2xx 也可能只是"收下了但没推给你"');
        log('  4. App 的通知权限 / 后台自启动 是否放行');
      } else {
        log('  1. key 是否复制完整（不要在中间加空格/换行）');
        log('  2. 换一个网络再试');
        log('  3. cxa notify guide ' + channel + ' 看该通道的具体要求');
      }
      return 1;
    }
    log('✓ 服务端已受理');
    log('');
    log('**以你手机真的收到为准**：收到了才算这条路通。没收到先查这两条：');
    log('  1. ⚠️ **去手机设置 → 通知 → 这个 App → 允许通知**（最常见就是这里没开）');
    log('  2. 看看「勿扰 / 专注模式 / 后台限制」有没有把通知拦了');
    log('');
    log('开了权限再验一次：cxa notify test');
    return 0;
  }

  if (action === 'set') {
    const patch = {};
    if (arg('channel')) patch.channel = arg('channel');
    if (arg('key')) patch.key = arg('key');
    if (arg('webhook')) patch.webhook = arg('webhook');
    if (arg('title')) patch.title = arg('title');
    if (!Object.keys(patch).length) {
      log('✖ 至少给一个：--channel / --key / --webhook / --title');
      return 2;
    }
    if (patch.channel && !CHANNELS[patch.channel]) {
      log(`✖ 未知通道「${patch.channel}」。可用：${Object.keys(CHANNELS).join(' / ')}`);
      return 2;
    }
    const { path } = saveConfig(patch);
    log(`✓ 已保存到 ${path}`);
    log(describeConfig(resolveConfig()));
    return 0;
  }

  if (action === 'status') {
    const cfg = resolveConfig();
    log('当前通知配置：');
    log(describeConfig(cfg));
    if (!cfg.channel || (!cfg.key && !cfg.webhook)) {
      log('');
      log('还没配好。先看有哪些通道：cxa notify channels');
    }
    return 0;
  }

  if (action === 'test') {
    const cfg = resolveConfig();
    if (!cfg.channel) {
      log('✖ 还没设通道。先跑 cxa notify channels 挑一个');
      return 2;
    }
    const text = `这是一条测试消息。\n\n如果你在手机上看到它，说明「cxa notify」这条路通了。\n时间：${new Date().toLocaleString('zh-CN')}`;
    log(`正在通过 ${cfg.channel} 发送…`);
    const r = await notify(cfg, text);
    if (!r.ok) {
      log(`✖ 发送失败：${r.reason}`);
      log('');
      log('排查顺序：');
      log('  1. key 有没有复制全（前后别带空格）');
      log('  2. 通道选的是不是当前 key 对应的那个');
      log('  3. 群机器人有没有被踢出群 / 是否被限流');
      return 1;
    }
    if (cfg.channel === 'file') {
      log(`✓ 已写入 ${r.path}（${r.bytes} 字节）。任何 AI 客户端读这个文件就能拿到，不用谁去连谁。`);
    } else {
      log('✓ 发送成功。去手机上看看有没有收到。');
    }
    return 0;
  }

  if (action === 'brief') {
    const cfg = resolveConfig();
    if (!cfg.channel) {
      log('✖ 还没设通道。先跑 cxa notify channels');
      return 2;
    }
    const days = num('days', 7);
    const r = await fetchSchedule(request);
    if (!r.ok) {
      log(`✖ 读取课表失败：${r.reason}`);
      return 1;
    }
    const { meta, lessons } = r;
    const occ = expandOccurrences(meta, lessons);
    const ex = await pendingExams();
    const exams = ex.ok ? ex.exams : [];
    const text = buildBriefText(meta, lessons, occ, exams, days);

    if (has('dry-run')) {
      log('（--dry-run：不发送，下面是会推出去的内容）\n');
      log(text);
      return 0;
    }

    log(`正在通过 ${cfg.channel} 推送简报…`);
    const sent = await notify(cfg, text);
    if (!sent.ok) {
      log(`✖ 发送失败：${sent.reason}`);
      return 1;
    }
    log('✓ 已推送。');
    return 0;
  }

  log('用法：cxa notify <channels|set|status|test|brief>');
  return 2;
}

/**
 * 通知中心。
 *
 * 价值最高的是 `--work`：作业列表接口（mooc2/work/list）需要动态签名 enc，很难啃，
 * 但**通知的附件里已经带了作业入口**（examOrWorkId / courseId / clazzId / url）。
 * 所以这是拿作业清单的兜底通路。
 */
async function cmdNotices() {
  const wantAll = has('all');
  const maxPages = num('pages', 5);

  const r = wantAll ? await fetchAllNotices(request, { maxPages }) : await fetchNoticesPage(request);
  if (!r.ok) {
    log(`✖ 读取通知失败：${r.reason}`);
    return 1;
  }

  if (has('json')) {
    if (has('work')) {
      log(JSON.stringify({ ok: true, works: pickWorkItems(r.notices) }, null, 2));
    } else {
      log(JSON.stringify({ ok: true, notices: r.notices }, null, 2));
    }
    return 0;
  }

  // --work：只列作业/考试入口
  if (has('work')) {
    const works = pickWorkItems(r.notices);
    if (!works.length) {
      log('通知里没找到作业/考试入口。');
      return 0;
    }
    log(`通知里的作业/考试 ${works.length} 条\n`);
    const p = (n) => String(n).padStart(2, '0');
    for (const w of works) {
      const t = w.startTime instanceof Date ? `${p(w.startTime.getMonth() + 1)}-${p(w.startTime.getDate())} ${p(w.startTime.getHours())}:${p(w.startTime.getMinutes())}` : '时间未知';
      log(`  [${w.kind === 'exam' ? '考试' : '作业'}] ${w.title || '(无标题)'}`);
      log(`         课程：${w.courseName || w.courseId}　开始：${t}　${w.isRead ? '已读' : '未读'}`);
      if (w.url) log(`         入口：${w.url}`);
      log('');
    }
    return 0;
  }

  const unread = r.notices.filter((n) => !n.isRead).length;
  log(`通知 ${r.notices.length} 条（未读 ${unread}）` + (wantAll ? `，翻了 ${r.pages} 页` : ''));
  if (!wantAll && r.hasMore) log('  还有更早的，加 --all 翻页拉更多');
  log('');

  const p = (n) => String(n).padStart(2, '0');
  for (const n of r.notices) {
    const d = n.insertTime;
    const when = d instanceof Date ? `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}` : '?';
    log(`${n.isRead ? '     ' : '[未读]'} ${when}  ${n.courseName || n.receivers[0]?.name || '（无课程名）'}`);
    if (n.title) log(`        ${n.title}`);
    for (const a of n.attachments) {
      log(`        ${a.kind === 'exam' ? '考试' : '作业'}：${a.title}`);
    }
  }
  log('');
  log('提示：--work 只看作业/考试入口；--all 翻页；--json 机读');
  return 0;
}

/**
 * 备考档案：把一门课的课件、考试、作业、通知聚合成一份 Markdown。
 *
 * **不生成复习内容**——它只做聚合与排序。哪些是重点取决于老师考纲和你自己的
 * 掌握程度，程序不知道；自称"自动生成重点"的工具在没有考纲时只能编，编出来的
 * 重点会把复习方向带偏，比没有更糟。所以档案末尾附一段可粘给 AI 的提示词。
 */
/**
 * 收集「每章视频总时长」。
 *
 * 开一次浏览器拿章节列表（章节页是 JS 渲染的），然后并发请求每章的 cards 接口
 * 取任务点，把视频的 `attDuration` 秒数累加。
 *
 * 为什么要这么绕：实测探测确认学习通**没有「课时」字段**
 * （cards 接口 200，扫了 86 个 JSON 键 + 中文关键词 + data-* 属性，全无），
 * 但任务点里有 `attDuration`（单个视频的秒数，实测 435 秒 = 7分15秒）。
 * 累加它近似"老师在这章讲了多少"。
 *
 * **诚实边界**：这是"视频时长"，不是"学时"。没做成视频的章是 0，不代表不重要。
 * 所以它只进表格当参考列，**不参与信号分级**。
 */
async function collectVideoMinutes(course, degradedCtx) {
  const session = await ChromeSession.launch({ headless: true, cookies: loadCookies() });
  let chapters = [];
  try {
    const ch = await listChapters(session, {
      courseId: course.courseId,
      classId: course.clazzId,
      personId: course.personId || course.cpi,
    });
    chapters = (ch.chapters || []).filter((c) => c.knowledgeId);
  } finally {
    await session.close();
  }

  if (!chapters.length) {
    degradedCtx.push('视频时长（章节列表为空）');
    return null;
  }

  // 并发 5 个，别把对方服务器打太狠
  const allJobs = [];
  const BATCH = 5;
  for (let i = 0; i < chapters.length; i += BATCH) {
    const batch = chapters.slice(i, i + BATCH);
    const rs = await Promise.all(
      batch.map((c) =>
        fetchJobs({
          courseId: course.courseId,
          clazzId: course.clazzId,
          cpi: course.personId || course.cpi,
          knowledgeId: c.knowledgeId,
          // **关键**：要算教学量，就必须包含已通过的视频。
          // 实测踩过：attDuration 明明在原始响应里，却因 `isPassed: true`
          // 被 fetchJobs 默认过滤掉，导致"23 章只解析出 5 个作业、0 个视频"。
          includePassed: true,
        }).catch(() => ({ jobs: [] })),
      ),
    );
    for (const r of rs) allJobs.push(...(r.jobs || []));
  }

  // 空结果必须显形 —— 静默返回空 Map 是最糟的：
  // 档案里会显示一排「—」，用户以为是"这门课没视频"，其实是解析失败。
  // （实测：cards 接口直接请求能拿到 attDuration，但 fetchJobs 返回 0 个 job，
  //  说明 parseCards 没吃下这批数据 —— 这是个已知未修的问题。）
  if (!allJobs.length) {
    degradedCtx.push(`视频时长（${chapters.length} 个章节都没解析出任务点）`);
    return null;
  }

  const map = aggregateVideoMinutes(allJobs);
  if (!map.size) {
    degradedCtx.push(`视频时长（有 ${allJobs.length} 个任务点，但没有一个是能识别章号的视频）`);
    return null;
  }
  return map;
}

async function cmdExam() {
  const rc = await resolveCourseArg();
  if (!rc.ok) {
    log(`✖ ${rc.reason}`);
    return 2;
  }
  const course = rc.course;

  log(`正在收集「${course.name}」的资料…`);

  // 四个来源并行拉，任一失败只降级不中断
  const [matRes, exRes, ntRes, schRes] = await Promise.all([
    listMaterials(course),
    pendingExams(),
    fetchNoticesPage(request),
    fetchSchedule(request),
  ]);

  // collectAllFiles 是 async（要递归进子目录），必须 await —— 漏了会拿到 Promise，
  // 表现出来是「课件 undefined 份」
  const materials = matRes.ok ? await collectAllFiles(matRes.items, course) : [];
  const exams = exRes.ok ? filterExamsByCourse(exRes.exams, course) : [];
  const allWorks = ntRes.ok ? pickWorkItems(ntRes.notices) : [];
  const works = filterWorksByCourse(allWorks, course);
  const notices = ntRes.ok ? ntRes.notices : [];

  // 先声明 degraded（视频时长那段也会往里 push，所以要放在它前面）
  const degraded = [];
  if (!matRes.ok) degraded.push(`资料区（${matRes.reason}）`);
  if (!exRes.ok) degraded.push(`考试（${exRes.reason}）`);
  if (!ntRes.ok) degraded.push(`通知（${ntRes.reason}）`);
  if (!schRes.ok) degraded.push(`课表（${schRes.reason}）`);
  const degradedCtx = degraded;

  // 课表用于"上课时间"一节
  let meta = null;
  if (schRes.ok) {
    meta = { lessons: schRes.lessons };
  }

  // 视频时长：需要章节列表（要浏览器）+ 每章一次 cards（纯 HTTP）。
  // 实测探测确认学习通**没有「课时」字段**，但任务点里有 `attDuration`（单个视频的秒数）。
  // 累加它近似"老师在这章讲了多少"，比"课件份数"可信。
  // 代价：多开一次浏览器 + N 次请求（23 章约 10 秒）。可用 --no-video 关掉。
  let videoMinutes = null;
  if (!has('no-video')) {
    try {
      log('  取视频时长（要开一次浏览器，约 10 秒）…');
      videoMinutes = await collectVideoMinutes(course, degradedCtx);
    } catch (e) {
      // 这一项失败不该拖垮整份档案，但要显形
      degradedCtx.push(`视频时长（${e.message}）`);
      log(`  ⚠ 视频时长取不到：${e.message}`);
    }
  }

  const md = buildDossier({ course, materials, exams, works, notices, meta, degraded, videoMinutes });

  // 统计给个摘要，让用户知道收集到了什么
  log('');
  log(`  课件 ${materials.length} 份`);
  log(`  考试 ${exams.length} 场`);
  // 这两行原先写「作业 N 条（全是这门课的）」「通知 N 条（已按课程过滤）」，
  // 在 N=0 时措辞会误导 —— 独立测试实测：CLI 说「通知 20 条（已按课程过滤）」，
  // 但档案里写「没有匹配到这门课的通知」，用户第一反应是 bug。
  // 实际是「20 条是过滤前的总数，过滤后 0 条」。措辞要说清哪个数是什么。
  log(`  作业 ${works.length} 条${works.length === 0 ? '（这门课在学习通里没有布置作业）' : '（已按课程筛选）'}`);
  log(`  通知 ${notices.length} 条${notices.length === 0 ? '（已按课程筛选后为 0 —— 不是接口失败）' : '（已按课程筛选）'}`);
  if (degraded.length) log(`  ⚠ 降级：${degraded.join('、')}`);
  log('');

  const outDir = arg('out');
  if (has('json')) {
    log(JSON.stringify({ ok: true, course, materials, exams, works, degraded }, null, 2));
    return 0;
  }
  if (outDir) {
    const fs = await import('node:fs');
    const path = await import('node:path');
    fs.mkdirSync(outDir, { recursive: true });
    const safe = String(course.name).replace(/[\\/:*?"<>|]/g, '_');
    const dest = path.join(outDir, `备考档案-${safe}.md`);
    fs.writeFileSync(dest, md, 'utf8');
    log(`✓ 已写入 ${dest}`);
    log(`  ${Buffer.byteLength(md, 'utf8')} 字节`);
    log('  粘给 AI 时建议附上档案末尾那段提示词。');
  } else {
    log(md);
    log('');
    log('提示：加 --out <目录> 写成文件');
  }
  return 0;
}

/** 递归收集资料区里所有文件（资料区有多层目录） */
async function collectAllFiles(items, course, depth = 0, prefix = '') {
  if (depth > 3) return [];
  const out = [];
  for (const it of items) {
    if (it.kind === 'folder') {
      const sub = await listMaterials(course, it);
      if (sub.ok) out.push(...(await collectAllFiles(sub.items, course, depth + 1, `${prefix}${it.name}/`)));
    } else {
      out.push({ ...it, path: `${prefix}${it.name}` });
    }
  }
  return out;
}

/**
 * 外部信息：四六级 / 计算机等级 / 考研 / 考公 / 学校入口。
 *
 * **不查实时数据，也不编具体日期。** 这些考试的时间每年每省都不同，写死的日期
 * 过一年就是错的，而错的时间会让人错过报名——比不提供更糟。
 *
 * 只给三样：官方入口、一般规律（标"通常"）、以及"现在该去查了"的提醒。
 */
async function cmdInfo() {
  const topic = (process.argv[3] || 'all').toLowerCase();
  const now = new Date();

  if (topic === 'all') {
    log('外部考试信息（只给官方入口与一般规律，**不是实时数据**）\n');
    for (const e of ALL_EXAMS) {
      const n = nextOccurrence(e, now);
      log(`  ${e.id.padEnd(9)} ${e.name}`);
      log(`  ${' '.repeat(9)} ${n ? `距下次大约 ${n.days} 天（${n.year}-${String(n.month).padStart(2, '0')}，按通常月份推算）` : '无规律数据'}`);
      log(`  ${' '.repeat(9)} 官方入口：${e.official[0].url}`);
      log('');
    }
    log('  school    你所在学校的一堆入口（官网/教务处/图书馆/大创/转专业）');
    log('');
    log('用法：cxa info <cet|ncre|kaoyan|gongkao|school>');
    log('**注意**：上面的天数按「通常几月考试」推算，不是官方公布的日期。');
    return 0;
  }

  // sources：列出范例源 + 给"怎么加新源"的提示词，让用户自己的 AI 复刻
  if (topic === 'sources') {
    const sources = listSources();
    log('内置范例源（不是全集，是"照这个写"的样例）：\n');
    let bad = 0;
    for (const s of sources) {
      const mark = s.validation.ok ? '✓' : '✗';
      if (!s.validation.ok) bad++;
      log(`  ${mark} ${s.id.padEnd(16)} [${s.kind}] ${s.name}`);
      log(`     ${s.url}`);
      log(`     范围：${s.scope}　验证：${s.verified}`);
      if (s.note) log(`     注意：${s.note}`);
      if (!s.validation.ok) for (const e of s.validation.errors) log(`     ✗ ${e}`);
    }
    log('');
    log(`共 ${sources.length} 个，${sources.length - bad} 个通过校验。`);
    log('');
    log(`源的类型：${SOURCE_KINDS.join(' / ')}`);
    log('  官方入口 —— 只给 URL，最稳，改版了链接也还在');
    log('  接口     —— 能取数据，要验 HTTP 200 + 业务码 + 数据形状');
    log('  搜索页   —— 给搜索链接，不猜域名（学校域名不统一，猜错会到仿冒站）');
    log('');
    log('模板字段（加新源照这个填，六项必填）：');
    for (const [k, v] of Object.entries(SOURCE_TEMPLATE)) {
      log(`  ${k.padEnd(11)} ${v || '(空)'}`);
    }
    log('');
    log('─'.repeat(56));
    log('想把你自己学校的资讯源加进来？把下面这段交给你的 AI：');
    log('');
    // 学校名从课表拿，拿不到就让提示词用"我所在的学校"
    const r = await fetchSchedule(request);
    let schoolName = null;
    if (r.ok) {
      const withCampus = (r.lessons || []).find((l) => l.campus);
      if (withCampus) schoolName = withCampus.campus;
    }
    log(buildAddSourcePrompt(schoolName));
    return 0;
  }

  if (topic === 'school') {
    // 从课表里拿学校名
    const r = await fetchSchedule(request);
    let schoolName = null;
    if (r.ok && r.meta && r.meta.firstWeekDate) {
      // 学校名在 lesson 的 extend.campus
      const withCampus = (r.lessons || []).find((l) => l.campus);
      schoolName = withCampus ? withCampus.campus : null;
    }
    if (!schoolName) {
      log('✖ 没能从课表里拿到学校名。');
      log('  可以手动指定：cxa info school --name "某某大学"');
      const manual = arg('name');
      if (!manual) return 2;
      schoolName = manual;
    }
    const s = schoolEntries(schoolName);
    if (!s.ok) {
      log(`✖ ${s.hint}`);
      return 2;
    }
    log(`${s.school}\n`);
    for (const e of s.entries) log(`  ${e.label}\n    ${e.url}`);
    log('');
    log(s.note);
    return 0;
  }

  const exam = ALL_EXAMS.find((e) => e.id === topic);
  if (!exam) {
    log(`✖ 未知主题「${topic}」。可用：${ALL_EXAMS.map((e) => e.id).join(' / ')} / school`);
    return 2;
  }

  log(exam.name);
  log('');
  log('## 官方入口（查自己省的具体时间）');
  for (const o of exam.official) log(`  ${o.label}\n    ${o.url}`);
  log('');
  log('## 一般规律（**不是官方日期**）');
  log(`  考试月份：${exam.pattern.examMonths.join('、')} 月`);
  log(`  报名提前：${exam.pattern.signupLeadMonths}`);
  log(`  ${exam.pattern.note}`);
  log('');
  const n = nextOccurrence(exam, now);
  if (n) {
    log('## 现在该干什么');
    log(`  距下次（大约 ${n.year} 年 ${n.month} 月）还有约 **${n.days} 天**`);
    log(`  ${n.caveat}`);
    log('');
  }
  log('## 谁该关注');
  for (const w of exam.whoShouldCare) log(`  · ${w}`);
  log('');
  log('> 这个模块**不查实时数据**。报名时间由省级考试院发布，每年每省都不同。');
  log('> 点上面的官方入口查你所在省的准确时间。');
  return 0;
}

/**
 * 云盘根目录。
 *
 * 必须开浏览器：列表接口带服务端下发的 enc 签名，实测严格校验、绑定参数、
 * 反推不出（试了 43 种 md5 组合）。所以开一次 headless Chrome 抓真实请求再复用。
 * 代价约 8 秒。
 */
async function cmdPan() {
  if (has('json')) {
    log(JSON.stringify({ ok: false, error: '该命令输出人类可读文本，未提供 --json 结构', hint: '去掉 --json 运行' }));
    return 0;
  }
  log('打开 headless Chrome 抓云盘列表（约 8 秒）…');
  const wantPath = (arg('path') || '').trim();
  const r = await listPanRoot({ ChromeSession, loadCookies, request }, { path: wantPath });
  if (!r.ok) {
    const hints = {
      'no-cookie': '本地没有 cookie，先跑 cxa auth login',
      'no-listreq': '页面没发出列表请求（可能 cookie 失效，或页面结构变了）',
      'api-refused': '服务端拒绝了（enc 过期或参数不符）',
      'not-json': '返回不是 JSON',
      'no-list-field': '返回里没有 list 字段',
      'no-such-folder': `云盘里没有叫「${wantPath}」的目录`,
    };
    log(`✖ ${r.reason}${hints[r.reason] ? '　— ' + hints[r.reason] : ''}`);
    if (r.captured != null) log(`  抓到 ${r.captured} 条网络请求，但没找到云盘列表那条`);
    if ((r.candidates || []).length) {
      log('  根目录里实际有：');
      for (const c of r.candidates) log(`    · ${c}`);
    }
    return 1;
  }

  if (has('json')) {
    log(JSON.stringify({ ok: true, total: r.total, items: r.items }, null, 2));
    return 0;
  }

  // 不假装读全：total 是一共几项，items 只是这一页。两者不等时必须说清，
  // 否则用户会以为「云盘里就这么多东西」。
  const shown = r.items.length;
  const paged = r.total != null && shown < r.total;
  log(`${r.path ? `云盘 / ${r.path}` : '云盘根目录'}：共 ${r.total} 项${paged ? `，本页显示 ${shown} 项（翻页暂未实现：列表接口的 enc 要每次重取；进子目录用 --path）` : ""}\n`);
  const p = (n) => String(n).padStart(2, '0');
  for (const it of r.items) {
    const when = it.modifyDate instanceof Date
      ? `${it.modifyDate.getFullYear()}-${p(it.modifyDate.getMonth() + 1)}-${p(it.modifyDate.getDate())}`
      : '?';
    const size = it.isFolder ? '<目录>' : fmtBytes(it.size);
    log(`  ${it.isFolder ? '📁' : '📄'} ${it.name}`);
    log(`      ${size}  ${when}  ${it.suffix ? it.suffix + ' ' : ''}`);
  }
  log('');
  log('说明：列表接口的 enc 是服务端签名，每次调用都靠浏览器现取，所以这条命令约 8 秒。');
  return 0;
}

function fmtBytes(n) {
  if (!n) return '0';
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  if (n < 1024 * 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + ' MB';
  return (n / 1024 / 1024 / 1024).toFixed(2) + ' GB';
}

async function cmdMaterials() {
  if (has('json')) {
    log(JSON.stringify({ ok: false, error: '该命令输出人类可读文本，未提供 --json 结构', hint: '去掉 --json 运行' }));
    return 0;
  }
  const rc = await resolveCourseArg();
  if (!rc.ok) {
    log(`✖ ${rc.reason}`);
    return 2;
  }
  const course = rc.course;
  const keyword = arg('find');
  const saveDir = arg('download');

  if (keyword) {
    const r = await findMaterials(course, keyword, { maxDepth: num('depth', 3) });
    if (!r.ok) {
      log(`✖ 搜索失败：${r.reason}`);
      return 1;
    }
    log(`「${course.name}」里含「${keyword}」的条目 ${r.hits.length} 条（扫了 ${r.scanned} 个目录）\n`);
    for (const h of r.hits) {
      log(`  ${h.kind === 'folder' ? '[目录]' : '[文件]'} ${h.path}`);
    }
    if (saveDir) {
      const files = r.hits.filter((h) => h.kind === 'file');
      log(`\n开始下载 ${files.length} 个文件到 ${saveDir}`);
      for (const f of files) {
        const d = await downloadMaterial(course, f, saveDir);
        log(`  ${d.ok ? '✓' : '✗'} ${f.path}${d.ok ? `  ${d.bytes} 字节` : `  ${d.reason}`}`);
      }
    }
    return 0;
  }

  // 只给 --download 不给 --find：把整门课的课件递归下下来。
  // 2026-11-29 修：此前 --download 只在 --find 分支里生效，单独给会被**静默忽略**
  // （打印了帮助里写的 `--download <目录>`，却一个文件都没下）。
  if (saveDir) {
    const flat = await flattenMaterials(course, { maxDepth: num('depth', 4) });
    const files = (flat.items || []).filter((it) => it.kind !== 'folder');
    log(`\n递归扫描 ${flat.foldersScanned} 个目录，可下载文件 ${files.length} 个 → ${saveDir}`);
    const wantText = has('extract');
    const textDir = path.join(saveDir, '_text');
    let okCount = 0;
    let texted = 0;
    for (const f of files) {
      const d = await downloadMaterial(course, f, saveDir);
      if (d.ok) okCount++;
      let extra = '';
      if (d.ok && wantText) {
        // 下载只是搬到本地；「读得到正文」才是后面出速记手册的前提
        const saved = path.join(saveDir, path.basename(f.name));
        const r = extractFile(saved);
        if (r.ok) {
          fs.mkdirSync(textDir, { recursive: true });
          const outName = `${path.basename(f.name, path.extname(f.name))}.txt`;
          fs.writeFileSync(path.join(textDir, outName), r.text, 'utf8');
          texted++;
          extra = `  正文 ${r.meta.chars} 字 → _text/${outName}`;
        } else {
          extra = `  ✖ 正文提取失败：${r.reason}${r.hint ? `（${r.hint}）` : ''}`;
        }
      }
      log(`  ${d.ok ? '✓' : '✗'} ${f.path}${d.ok ? `  ${d.bytes} 字节` : `  ${d.reason}`}${extra}`);
    }
    log(
      `\n${okCount === files.length ? '✓' : '✖'} 下载完成：${okCount}/${files.length}` +
        (wantText ? `；正文提取 ${texted} 份 → ${textDir}` : ''),
    );
    return okCount === files.length ? 0 : 1;
  }

  const r = await listMaterials(course);
  if (!r.ok) {
    log(`✖ 读取资料区失败：${r.reason}`);
    return 1;
  }
  log(`「${course.name}」资料区根目录 ${r.items.length} 项\n`);
  for (const it of r.items) {
    const tag = it.kind === 'folder' ? '[目录]' : it.downloadable ? '[文件]' : '[文件·不可下载]';
    log(`  ${it.type === 'folder' || it.kind === 'folder' ? tag : tag} ${it.name}`);
  }
  log('\n提示：--find <关键词> 递归搜；加 --download <目录> 一起下载');
  return 0;
}

/** 课程进度统计（只读）：课程首页 → 统计页 → 个人排名/完成数/讨论数/学习次数/学习天数。 */
async function cmdStats() {
  const rc = await resolveCourseArg();
  if (!rc.ok) fail(rc.reason);
  const courseId = rc.course.courseId;
  const classId = rc.course.clazzId;
  const personId = rc.course.cpi || num('cpi');
  if (!personId) fail('无法确定 personId，请显式传 --cpi');

  const session = await ChromeSession.launch({ headless: !has('headed'), cookies: loadCookies() });
  try {
    const s = await fetchCourseStats(session, { courseId, classId, personId });
    if (!s.ok) {
      log('✖ ' + s.reason);
      if (s.text) log('页面开头: ' + String(s.text).slice(0, 200));
      return 1;
    }
    if (has('json')) {
      log(JSON.stringify(s));
      return 0;
    }
    log(`课程: ${rc.course.name || courseId}`);
    log(`我的排名: ${s.myRank ?? '?'} / ${s.totalStudents ?? '?'} 人`);
    log(`任务完成数: ${s.done ?? '?'}/${s.total ?? '?'}`);
    log(
      `讨论数: ${s.discussions ?? '?'} · 章节学习次数: ${s.studyTimes ?? '?'} · 学习天数: ${s.studyDays ?? '?'}`,
    );
    log('（这是进度统计，不是成绩/分数；分数看老师是否发布成绩）');
    return 0;
  } finally {
    await session.close();
  }
}

/**
 * 课程讨论区（**只读**）：课程首页 → 讨论入口 → 判空 / 取条目区原文。
 *
 * 不解析条目字段：手头没有一条真实条目样本，照编的结构写正则等于自证。
 * 现在只保证「不崩、不假空、不说假话」——有内容时把原文交出来。
 */
async function cmdDiscuss() {
  const rc = await resolveCourseArg();
  if (!rc.ok) fail(rc.reason);
  const courseId = rc.course.courseId;
  const classId = rc.course.clazzId;
  const personId = rc.course.cpi || num('cpi');
  if (!personId) fail('无法确定 personId，请显式传 --cpi');

  const postTitle = arg('post');
  const postContent = arg('content');
  const wantPost = Boolean(postTitle || postContent);

  const session = await ChromeSession.launch({ headless: !has('headed'), cookies: loadCookies() });
  try {
    // ---------- 发帖（写操作：默认只组装，不发） ----------
    if (wantPost) {
      const form = await fetchPostForm(session, {
        courseId,
        classId,
        personId,
        courseHome: ENDPOINTS.courseHome,
      });
      if (!form.ok) {
        log('✖ ' + form.reason);
        return 1;
      }
      const built = buildPostPayload(form.fields, { title: postTitle, content: postContent });
      if (!built.ok) {
        log('✖ ' + built.reason);
        return 1;
      }

      const willPost = has('yes');
      if (has('json')) {
        log(
          JSON.stringify({
            dryRun: !willPost,
            action: form.action,
            fields: maskPayload(built.payload),
          }),
        );
        if (!willPost) return 0;
      } else {
        log(`课程: ${rc.course.name || courseId}`);
        log(`发帖端点: ${form.action}`);
        log('将要提交的字段（签名已打码）：');
        for (const [k, v] of Object.entries(maskPayload(built.payload))) {
          const shown = String(v).length > 60 ? `${String(v).slice(0, 60)}…` : v;
          log(`  ${k} = ${shown}`);
        }
      }

      if (!willPost) {
        log('');
        log('这是**预演**：一条都没发。真发请加 --yes（会立刻出现在课程的讨论区，且不可撤回）。');
        return 0;
      }

      const res = await submitPost(session, { action: form.action, payload: built.payload });
      if (has('json')) {
        log(JSON.stringify({ dryRun: false, action: form.action, result: res }));
        return res && res.ok ? 0 : 1;
      }
      log('');
      if (res && res.ok) {
        log(`✓ 已提交（HTTP ${res.status}）。去课程的讨论区刷新确认。`);
        log('  注意：平台可能对内容做审核；「提交成功」不等于「已显示」。');
        return 0;
      }
      log(`✖ 提交失败：${JSON.stringify(res).slice(0, 300)}`);
      return 1;
    }

    // ---------- 读列表（只读） ----------
    const d = await fetchDiscuss(session, {
      courseId,
      classId,
      personId,
      courseHome: ENDPOINTS.courseHome,
    });
    if (!d.ok) {
      log('✖ ' + d.reason);
      if (d.sample) log('页面开头: ' + String(d.sample).slice(0, 200));
      return 1;
    }
    if (has('json')) {
      log(JSON.stringify(d));
      return 0;
    }
    log(`课程: ${rc.course.name || courseId}`);
    if (d.title) log(`讨论页: ${d.title}`);
    if (d.empty) {
      log('0 条 —— ' + d.note);
    } else {
      log(`条目区有内容（${String(d.unparsed || '').length} 字符），但条目结构未验证：`);
      log('  ' + String(d.unparsed || '').slice(0, 300));
      log('  （没有真实条目样本前不猜字段；见 docs/DISCUSS.md）');
    }
    return 0;
  } finally {
    await session.close();
  }
}

/** 签到/课堂活动状态（只读）：进行中活动 + 已结束历史。不代签。 */
async function cmdSignin() {
  // --next：只看「今天哪些时段值得查签到」，不开浏览器（课表是纯 HTTP）
  if (has('next')) {
    const t = await fetchToday({});
    // 注意：fetchToday 成功时**没有** ok 字段（返回 {date,weekday,lessons,...}），
    // 只有失败才返回 {ok:false, reason}。用 `if (!t.ok)` 判断会把成功当失败（本轮踩到，报 ✖ undefined）。
    if (t && t.ok === false) fail(t.reason || '课表读取失败');
    const before = Number(arg('before') || 15);
    const after = Number(arg('after') || 15);
    const wins = signinWindows(t.lessons, { before, after });
    const now = new Date();
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const st = windowState(wins, nowMin);
    const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    if (has('json')) {
      log(JSON.stringify({ now: hhmm, windows: wins, ...st }));
      return 0;
    }
    if (!wins.length) {
      log('今天没有课，也就没有可推断的签到窗口（老师临时发的那种不在推断内）。');
      return 0;
    }
    log(`今天 ${wins.length} 个「值得查签到」的时段（每节课前后各 ${before}/${after} 分钟，重叠已合并）：`);
    for (const w of wins) {
      const who = w.names.filter(Boolean).slice(0, 2).join(' / ');
      log(`  ${w.start}-${w.end}  ${who}`);
    }
    log('');
    if (st.inWindow) {
      log(`▶ 现在就在窗口里（到 ${st.current.end}）。查一次：cxa signin --cid <id> --clz <id>`);
    } else if (st.next) {
      log(`· 不在窗口里，下一个 ${st.next.start} 开始（还有 ${st.minutesUntilNext} 分钟）。`);
    } else {
      log('· 今天的窗口都过完了。');
    }
    log('想实时（只在这个时段里查）：cxa signin --watch --windowed --cid <id> --clz <id>');
    return 0;
  }

  const rc = await resolveCourseArg();
  if (!rc.ok) fail(rc.reason);
  const courseId = rc.course.courseId;
  const classId = rc.course.clazzId;

  // --watch --windowed：先按课表判断「现在值不值得开浏览器」。
  // 开一次浏览器要几秒且会占一个 Chrome，所以不在窗口内就别开（这是这个参数的全部意义）。
  let wins = null;
  if (has('watch') && has('windowed')) {
    try {
      const t = await fetchToday({});
      if (t && t.ok === false) log(`⚠ 课表读不到（${t.reason || '未知'}），退化为全天轮询`);
      else wins = signinWindows(t.lessons, { before: Number(arg('before') || 15), after: Number(arg('after') || 15) });
    } catch (e) {
      log(`⚠ 课表异常（${e.message}），退化为全天轮询`);
    }
    if (wins && wins.length) {
      const now = new Date();
      const st = windowState(wins, now.getHours() * 60 + now.getMinutes());
      if (!st.inWindow) {
        const when = st.next ? `下一个窗口 ${st.next.start}-${st.next.end}（${st.minutesUntilNext} 分钟后）` : '今天已经没有窗口了';
        log(`· ${when} —— 现在不开浏览器。`);
        if (!has('wait')) {
          log('  想让它等到那个时段再开始：加 --wait（会一直挂着，Ctrl+C 退出）');
          return 0;
        }
        const sleepMs = Math.max(1000, (st.minutesUntilNext || 0) * 60000);
        if (sleepMs > 6 * 3600 * 1000) {
          log('  离得太远（>6 小时），不挂着了。到点再跑。');
          return 0;
        }
        log(`  等到 ${st.next.start} 再开始（最多等 ${Math.round(sleepMs / 60000)} 分钟）…`);
        await new Promise((r) => setTimeout(r, sleepMs));
      }
    }
  }

  const session = await ChromeSession.launch({ headless: !has('headed'), cookies: loadCookies() });
  try {
    // --watch：前台持续轮询，有进行中活动立刻提示（Ctrl+C 退出；不是常驻进程）
    if (has('watch')) {
      const intervalMs = Math.max(30, Number(arg('interval') || 60)) * 1000;
      const push = has('push');
      const pushed = new Set();
      log(
        `签到守卫：每 ${intervalMs / 1000} 秒查一次（Ctrl+C 退出）${push ? ' · 新活动会推送到手机' : ''}`,
      );
      for (;;) {
        const s = await fetchSignin(session, { courseId, classId });
        const at = new Date().toLocaleTimeString('zh-CN', { hour12: false });
        if (!s.ok) {
          log(`· ${at} 读取失败：${s.reason}`);
        } else if (s.ongoing.length) {
          log(`⚠ ${at} 有 ${s.ongoing.length} 个进行中活动：`);
          for (const a of s.ongoing) log(`  [${a.type || '活动'}] ${a.sub || ''} 结束 ${a.endAt}`);
          if (push) {
            const fresh = s.ongoing.filter((a) => !pushed.has(String(a.id)));
            if (fresh.length) {
              try {
                const cfg = resolveConfig();
                const text = [
                  '**学习通签到提醒**',
                  '',
                  ...fresh.map((a) => `- [${a.type || '活动'}] ${a.sub || ''}（${a.endAt} 结束）`),
                ].join('\n');
                const r = await notify(cfg, text);
                if (r && r.ok === false) {
                  log('  ⚠ 推送未成功（先跑 cxa notify status 检查通道）');
                } else {
                  log(`  ✓ 已推送 ${fresh.length} 条`);
                }
                for (const a of fresh) pushed.add(String(a.id));
              } catch (e) {
                log('  ⚠ 推送异常：' + e.message);
              }
            }
          }
        } else {
          log(`· ${at} 无进行中（已结束 ${s.finished.length} 条）`);
        }
        await new Promise((r) => setTimeout(r, intervalMs));
      }
    }
    const s = await fetchSignin(session, { courseId, classId });
    if (!s.ok) {
      log('✖ ' + s.reason);
      return 1;
    }
    if (has('json')) {
      log(JSON.stringify(s));
      return 0;
    }
    log(`课程: ${rc.course.name || courseId}`);
    log(
      `进行中活动: ${s.ongoing.length} 个${s.ongoing.length ? '（有待完成事项，尽快处理）' : ''}`,
    );
    for (const a of s.ongoing) log(`  · [${a.type || '活动'}] ${a.sub || ''} 结束 ${a.endAt}`);
    log(`已结束活动: ${s.finished.length} 个`);
    for (const a of s.finished.slice(0, 10)) {
      log(`  · [${a.type || '活动'}] ${a.sub || ''} 结束 ${a.endAt}`);
    }
    log('（只读状态，不代签；签到请本人按老师要求完成）');
    return 0;
  } finally {
    await session.close();
  }
}

async function cmdChapters() {
  // 和 exam / materials 共用同一个解析器：`--course <课程名>` 与 `--cid/--clz` 两种写法都认。
  // 2026-11-29 修：此前这里只认 --cid/--clz，学生照其它命令的习惯写 --course 会被硬拒
  // （实测 `cxa chapters --course 大学计算机基础2024` → exit 2「需要 --cid 与 --clz」）。
  const rc = await resolveCourseArg();
  if (!rc.ok) fail(rc.reason);
  const courseId = rc.course.courseId;
  const classId = rc.course.clazzId;
  const personId = rc.course.cpi || num('cpi');
  if (!personId) fail('无法确定 personId，请显式传 --cpi');

  const session = await ChromeSession.launch({ headless: !has('headed'), cookies: loadCookies() });
  try {
    const data = await listChapters(session, { courseId, classId, personId });
    // ok 语义交给 summarizeChapters（CLI 与 MCP 共用一份）：
    // 「0 个且说不清为什么」→ ok:false（契约：解析失败返回 {ok:false, reason}）；
    // 「0 个但能说清」→ ok:true + reason。多给一个 suspicious 字段**不算**显形。
    const out = summarizeChapters(data);
    if (has('json')) {
      log(JSON.stringify(out));
      return out.ok ? 0 : 1;
    }
    if (out.progress) {
      log(`课程进度: 已完成任务点 ${out.progress.done}/${out.progress.total}`);
    } else {
      log('课程进度: (页面未给出，可能该课无任务点)');
    }
    if (out.count === 0 && out.reason) {
      log(`${out.ok ? '知识点: 0 个 ⚠' : '✗ 读不出知识点：'} ${out.reason}`);
      if (out.hint) log(`  ${out.hint}`);
      log('');
      return out.ok ? 0 : 1;
    }
    log(`知识点: ${data.chapters.length} 个\n`);
    data.chapters.forEach((c, i) => {
      log(`  ${String(i + 1).padStart(3)}. [kid ${c.knowledgeId}] ${c.title}`);
    });
    return 0;
  } finally {
    await session.close();
  }
}

function stateFile(courseId) {
  return path.join(homeDir(), `played-${courseId}.json`);
}

function loadState(courseId) {
  try {
    return JSON.parse(fs.readFileSync(stateFile(courseId), 'utf8'));
  } catch {
    return { done: [], skipped: {} };
  }
}
function saveState(courseId, state) {
  fs.mkdirSync(homeDir(), { recursive: true });
  fs.writeFileSync(stateFile(courseId), JSON.stringify(state, null, 2), { mode: 0o600 });
}

async function cmdPlay() {
  const courseId = num('cid');
  const classId = num('clz');
  if (!courseId || !classId) fail('需要 --cid 与 --clz');

  const rate = num('rate', 1.0);
  const limit = num('limit', 0);
  const onlyKid = num('kid', 0);
  const dryRun = has('dry-run');
  const noQuiz = has('no-quiz');
  const skipVideo = has('skip-video');

  const { authenticated, courses } = await listCourses();
  if (!authenticated) fail('会话失效，先跑 `cxa auth login`');
  const course = courses.find((c) => String(c.courseId) === String(courseId));
  const personId = num('cpi', course?.personId);
  if (!personId) fail('无法确定 personId，请显式传 --cpi');

  log(`课程: ${course?.name ?? courseId}`);
  // 2026-11-30 实测纠错：这条曾写「cards 直链平台不记账」，但那不是真的 ——
  // 本轮同一条路径连播 5 段、平台计数 38→43（chapters 复核 43/117），每段 +1。
  // 真正会导致「不记账」的是**视频没解码**（videoWidth=0，常见于内置/远程浏览器或 HEVC），
  // 所以提示改成「看这两个数」，而不是一句无条件的「不记账」。
  log('播放方式：CDP 驱动本机 Chrome/Edge 打开 cards 页并播到底（实测可记账）。');
  log('  判据看两个数：①videoWidth > 0（=0 说明只有封面没解码）②播完 currentTime ≥ duration-1；再看平台计数是否 +1。');
  log(
        `倍率 ${rate}x —— 平台会记录播放倍率，是否可接受由你判断` +
          (rate > 1 ? '（要稳就加 --rate 1，默认就是 1）' : '（要快可加 --rate 2，自己权衡）'),
      );

  const session = await ChromeSession.launch({ headless: !has('headed'), cookies: loadCookies() });
  try {
    const data = await listChapters(session, { courseId, classId, personId });
    // play 这里也要先判「读不读得出来」（第八位评审 P1）：
    // 课程 ID 写错时 listChapters 返回 0 个知识点，旧实现照样一路走完并 exit 0，
    // AI 会据此告诉用户「这门课没有任务点」。用与 chapters 同一份 summarizeChapters 判。
    {
      const gist = summarizeChapters(data);
      if (!gist.ok) {
        // 先核实「这个 courseId 到底在不在我的课程列表里」——写错 ID 与「页面没加载」是两回事。
        let knownCourses = null;
        try {
          const listed = await listCourses();
          if (listed && listed.authenticated && Array.isArray(listed.courses)) knownCourses = listed.courses;
        } catch { /* 核不了就不说，别把「核不了」当成「不存在」 */ }
        if (knownCourses && !knownCourses.some((c) => String(c.courseId) === String(courseId))) {
          log(`✗ 课程 ${courseId} 不在你的课程列表里（共 ${knownCourses.length} 门）。`);
          log('  跑 cxa courses 看真实 courseId / classId —— 这不是「这门课没有任务点」。');
          return 1;
        }
        log(`✗ 读不出这门课的知识点：${gist.reason || '原因不明'}`);
        if (gist.hint) log(`  ${gist.hint}`);
        log('  先跑 `cxa courses` 核对 courseId / classId（或 `cxa chapters --cid ... --clz ...` 单独验证）。');
        return 1;
      }
      if (gist.count === 0 && gist.suspicious) {
        log(`✗ 0 个知识点，且说不清为什么：${gist.reason}`);
        if (gist.hint) log(`  ${gist.hint}`);
        return 1;
      }
    }
    if (data.progress) log(`当前进度: ${data.progress.done}/${data.progress.total}`);

    let targets = data.chapters;
    if (onlyKid) targets = targets.filter((c) => String(c.knowledgeId) === String(onlyKid));
    // --from <kid>：从指定知识点开始（含它）。没有这个参数时，`--limit N` 只会取前 N 个，
    // 而一门课前面若干章往往早就做完了 —— 实测 1.1~1.5 全完成，`--limit 5` 空转一轮（提交 0、计数不变）。
    const fromKid = arg('from');
    if (fromKid) {
      const idx = targets.findIndex((c) => String(c.knowledgeId) === String(fromKid));
      if (idx < 0) {
        log(`⚠ --from 指定的知识点 ${fromKid} 不在本课程章节列表里，忽略`);
      } else {
        targets = targets.slice(idx);
        log(`从知识点 ${fromKid} 开始（共 ${targets.length} 个待走）`);
      }
    }

    // 试跑计数：这些点播了 N 秒但**没完成**，汇总里要和「完成」分开报，否则看着像失败
    let partialCount = 0;
    const state = loadState(courseId);
    // 2026-11-30 实测纠正：`doneSet` 原来从 `played-<cid>.json` **预加载**，
    // 于是「本地记着播过、平台却没记账」的点会被**永久跳过**：
    //   实证 kid=1244314979：平台扫描 jobs=2（workid + 视频 1.8），notOpen=false，
    //   但两个 jobid 都在本地 done 里 → play 直接判「没有待办任务点」，0 提交；
    //   对照 kid=1244315097（真完成）：平台扫描 jobs=0。
    // 结论：平台扫描**本身已排除已完成**的点，本地 done 只该用来做**同一轮内去重**
    // （多视频点同一个 jobid 出现两次时不要重复播），不能跨轮否定平台的判断。
    const doneFromDisk = new Set(state.done || []);
    const doneSet = new Set();
    const skipped = { ...(state.skipped || {}) };
    // 记下起点的平台计数，后面每处理一个知识点都拿它做「涨了没」的基线
    state.lastDone = data.progress?.done ?? null;

    // 任务点扫描：缓存 + 并发（以前是串行逐点，165 个点要 17 分钟，用户以为卡死）
    const scanFile = scanCacheFile(homeDir(), courseId, classId);
    const scanCache = has('refresh') ? { entries: {} } : readScanCache(scanFile);
    const scanStart = Date.now();
    let lastLog = 0;
    const scan = await scanTargets({
      targets,
      fetchJobs: (o) => fetchJobs({ courseId, clazzId: classId, cpi: personId, includePassed: false, ...o }),
      cache: scanCache,
      concurrency: num('concurrency', 6),
      onProgress: ({ done, total, hit, fetched }) => {
        if (done - lastLog >= 20 || done === total) {
          lastLog = done;
          log(`  扫描 ${done}/${total}（缓存命中 ${hit} · 实际请求 ${fetched}）`);
        }
      },
    });
    writeScanCache(scanFile, scan.cache);
    const scanSec = ((Date.now() - scanStart) / 1000).toFixed(1);
    log(
      `扫描完成：${targets.length} 个知识点 · 缓存命中 ${scan.stats.hit} / 实际请求 ${scan.stats.fetched}` +
        `${scan.stats.failed ? ` / 失败 ${scan.stats.failed}` : ''} · 用时 ${scanSec}s`,
    );
    if (scan.stats.failed) log('  ⚠ 失败的点已跳过（不静默当"没有任务点"）；重跑会重试，或用 --refresh 强制重扫');
    const scannedAt = new Map(targets.map((t, i) => [String(t.knowledgeId), scan.results[i]]));

    // 自动跳过「扫完发现没有待办任务点」的知识点，**再**套 --limit。
    // 顺序很重要：先 limit 再过滤的话，`--limit 5` 会一路取到 5 个已完成的点，等于空转
    // （2026-11-30 实测：1.1~1.5 全完成，三轮 play 都是「提交 0、计数不变」）。
    const beforeSkip = targets.length;
    // 判据必须与循环里一致：**按 jobid 过滤掉已做过的任务点**。
    // 只看 `jobs.length > 0` 是不够的 —— 扫描结果里包含已完成的 job，
    // 那些点会一路混进 --limit 的名额，进循环后被「都已完成」跳过，白占位
    // （2026-11-30 实测：--limit 6 有 5 个是这种，等于空转）。
    const pendingOf = (t) => {
      const s = scannedAt.get(String(t.knowledgeId));
      // 诊断：`cxa jobs` 说有待办、`play --kid` 却说没有（2026-11-30 实测到矛盾）。
      // 打开 CXA_DEBUG_SCAN=1 时把扫描结果摊开，用来定位是哪一侧在说谎。
      if (process.env.CXA_DEBUG_SCAN === '1') {
        const js = s && Array.isArray(s.jobs) ? s.jobs : null;
        console.error(
          `[scan-debug] kid=${t.knowledgeId} has=${s ? 'yes' : 'no'} notOpen=${s ? s.notOpen : 'n/a'} ` +
            `jobs=${js ? js.length : 'not-array'} ` +
            `states=${js ? JSON.stringify(js.map((j) => j && (j.jobid ? j.jobid.slice(0, 12) : 'no-id') + ':' + (j.state || j.status || '?'))) : '-'}`,
        );
        if (js) for (const j of js) console.error('[scan-debug]   job=' + JSON.stringify(j).slice(0, 300));
        console.error('[scan-debug]   inDoneSet=' + (js ? JSON.stringify(js.map((j) => j && doneSet.has(String(j.jobid)))) : '-'));
      }
      if (!s || s.notOpen || !Array.isArray(s.jobs)) return false;
      return s.jobs.some((j) => j && j.jobid && !doneSet.has(String(j.jobid)));
    };
    targets = targets.filter(pendingOf);
    if (targets.length !== beforeSkip) {
      log(`跳过 ${beforeSkip - targets.length} 个没有待办任务点的知识点（已完成/未开放）`);
    }
    if (limit > 0) targets = targets.slice(0, limit);
    log(`本次实际处理 ${targets.length} 个知识点（--limit ${limit || '不限'}）`);

    if (dryRun) {
      // 扫一遍才知道任务点类型；现在走缓存+并发（以前串行 165 个点要 17 分钟，像卡死）
      const tally = { video: [], document: [], read: [], quiz: [], other: [] };
      for (const r of scan.results) {
        if (!r.jobs.length) continue;
        for (const j of r.jobs) {
          const bucket = tally[j.type] ? j.type : 'other';
          tally[bucket].push(`${r.target.title}${r.jobs.length > 1 ? '#' + j.jobid : ''}`);
        }
      }
      log('');
      for (const [kind, items] of Object.entries(tally)) {
        if (items.length) log(`  ${kind.padEnd(9)} ${String(items.length).padStart(3)} 个   ${items.slice(0, 3).join(' / ')}${items.length > 3 ? ' …' : ''}`);
      }
      log('\n[dry-run] 未做任何改动。去掉 --dry-run 才会真跑。');
      return 0;
    }

    let handled = 0;
    let skippedNow = 0;
    let failed = 0;
    const pendingQuiz = [];

    // 计时：用来判断「跑了很久但平台计数一点没涨」。
    // 那种情况十有八九是人根本看不见窗口（headless），只能干等 —— 见下面回读处的提示。
    const playStart = Date.now();

    for (let i = 0; i < targets.length; i++) {
      const item = targets[i];
      log(`[${i + 1}/${targets.length}] ${item.title}`);

      // 任务点清单用前面扫描的结果（缓存 + 并发）；视频播放仍需要浏览器，playKnowledge 会自己 goto
      const scanned = scannedAt.get(String(item.knowledgeId)) || { jobs: [], notOpen: false };
      if (scanned.error) {
        log(`  ⚠ 这个知识点上次扫描失败：${scanned.error}`);
        // 扫描失败 ≠ 没有任务点：不能记成完成，跳过它等下次重扫（2026-11-29 复核发现的 bug）
        if (!scanned.jobs.length) {
          failed += 1;
          log(`  跳过（扫描失败，不记为完成——下次会重扫）`);
          continue;
        }
      }

      if (scanned.notOpen) {
        skippedNow += 1;
        log(`  跳过（章节未开放）`);
        continue;
      }
      if (!scanned.jobs.length) {
        // 没有未完成任务点 = 这个知识点已经清了
        doneSet.add(String(item.knowledgeId));
        state.done = [...new Set([...doneFromDisk, ...doneSet])];
        saveState(courseId, state);
        log(`  ✓ 无未完成任务点`);
        continue;
      }

      // 逐个任务点判断：doneSet 现在存的是 jobid（任务点级），不是 knowledgeId
      const todoJobs = scanned.jobs.filter((j) => !doneSet.has(String(j.jobid)));
      const alreadyCount = scanned.jobs.length - todoJobs.length;
      if (alreadyCount > 0) {
        log(`  （${alreadyCount} 个任务点已做过，剩 ${todoJobs.length} 个）`);
      }
      if (!todoJobs.length) {
        log(`  ✓ 此知识点的任务点都已完成`);
        continue;
      }

      let touchedThisKid = false;
      videoLoop: for (const job of todoJobs) {
        const kind = String(job.type || '').toLowerCase();

        if (kind === 'document') {
          const r = await finishDocumentJob({ courseId, clazzId: classId, job });
          if (r.ok) { handled += 1; touchedThisKid = true; log(`  ${r.verified === false ? '·' : '✓'} 文档任务点 ${job.jobid}${r.verified === false ? '（已请求，平台未回执；以计数为准）' : ''}`); }
          else { failed += 1; log(`  ✖ 文档 ${job.jobid}：${r.reason}`); }
          continue;
        }

        if (kind === 'read') {
          const r = await finishReadJob({ courseId, clazzId: classId, knowledgeId: item.knowledgeId, job });
          if (r.ok) { handled += 1; touchedThisKid = true; log(`  ✓ 阅读任务点 ${job.jobid}`); }
          else { failed += 1; log(`  ✖ 阅读 ${job.jobid}：${r.reason}`); }
          continue;
        }

        if (kind === 'video') {
          if (skipVideo) { log(`  （--skip-video，跳过视频）`); continue; }
          // 视频要真播，单独走 playKnowledge（它会自己再 goto 一次，多几秒但逻辑独立）
          // 外面再套一层抗踢自愈（recover.mjs）：被踢/被切断就回到断点续播，最多 --max-reentry 次。
          let lastMarker = -1;
          const result = await playWithRecovery(session, {
            courseId,
            classId,
            personId,
            knowledgeId: Number(item.knowledgeId),
            // 一个知识点里可能有多个视频（3.1.5 实测三个），必须把当前 job 的 jobid 传下去，
            // 否则永远播「第一个视频」：同一个播 N 遍、计数只涨 1。
            jobid: String(job.jobid || ''),
            rate,
            // 默认静音（挂课通常在后台）；--sound 才出声（第八位评审 P2：以前这个开关是空承诺）
            mute: !has('sound'),
            testSeconds: num('test-seconds', 0),
            // 抗踢：被打断最多重入几次（0 = 关掉，退化成旧行为）
            maxReentry: num('max-reentry', 3),
            // 让路：被踢后先退让再回来（默认 45s，之后按 2 的幂涨到 10 分钟）。
            // --no-yield 关掉；--yield-min N 改第一次等待的分钟数；测试模式（--test-seconds）不启用。
            yieldMs: has('no-yield') || num('test-seconds', 0) > 0 ? 0 : Math.max(0, num('yield-min', 0.75)) * 60000,
            yieldMaxMs: 600000,
            onKick: async (k) => {
              if (k.phase === 'yield') {
                log(`  · ⏸ 让路 ${Math.round((k.waitedMs || 0) / 1000)}s 再回来（你在别处用学习通时，重登重播等于抢你的线）`);
                return;
              }
              log(`  · ⚠ 中断：${kickReasonText(k.reason)}（已播 ${Math.round(k.playedSec)}s${k.missing ? `，缺 ${k.missing}s` : ''}）→ 回到断点续播`);
              // 重入前把 cookie **重新读一遍**：如果你在中断期间已经 `cxa auth login` 过，
              // 新 cookie 会当场补进这个浏览器会话，不必等本轮结束再重跑。
              try {
                const fresh = loadCookies();
                if (fresh && Object.keys(fresh).length) await session.setCookies(fresh);
              } catch {
                /* cookie 文件读不到不影响续播 */
              }
            },
            // 只在「被赶到登录页」时才会被调用；没存过账号密码就直接返回失败，不打扰用户。
            recoverLogin: has('no-relogin')
              ? undefined
              : async () => {
                  const meta = loadCredentialMeta();
                  if (!meta.ok) return { ok: false, text: '本机没保存账号密码（cxa auth save --user <账号> --stdin）' };
                  log('  · 🔁 尝试用本地保存的账号密码自动重登…');
                  const r = await autoRelogin({ logger: (m) => log('    ' + m) });
                  if (r.ok) {
                    try {
                      await session.setCookies(loadCookies());
                    } catch {
                      /* cookie 注入失败下一轮照样会判 login */
                    }
                    log(`    ✓ 已重新登录（账号 ${maskUser(r.user)}），继续这一段`);
                  } else {
                    log('    ✖ 自动重登未成功：' + (r.text || loginReasonText(r.reason)));
                  }
                  return r;
                },
            onProgress: (p) => {
              if (p.dismissed) log('  （已关闭弹窗）');
              const marker = Math.floor((p.currentTime || 0) / 30);
              if (marker !== lastMarker) {
                lastMarker = marker;
                log(`  t=${p.currentTime}/${p.duration ?? '?'}`);
              }
            },
          });
          // ---- 播完留证据（本机记录，不上报）----
          //
          // 这是「强制工作流」的一环：`cxa play` 是唯一允许写学习进度的路径，
          // 但平台那边的进度数字别人也能改（自己算 enc 发请求）。
          // 我们阻止不了，但每次真播留一条 currentTime 曲线，
          // 之后 `cxa check` 就能说「进度涨了但这儿没有对应播放记录」。
          //
          // 写失败**不影响播放**（证据是附加物，不该因为它坏了就中断刷课）。
          // 试跑（partial）也有采样，证据照记——证据是「本机真的播过」的凭据，与有没有播完无关。
          if ((result.status === 'played' || result.status === 'partial') && result.evidence) {
            const evr = recordPlayEvidence({
              jobid: item.jobid || (job && job.jobid) || '',
              knowledgeId: item.knowledgeId,
              evidence: result.evidence,
            });
            if (evr.ok) log(`  · 播放证据已记（${result.evidence.sampleCount} 个采样点）`);
            else if (evr.reason) log(`  · 播放证据没写成：${evr.reason}`);
          }
          // 倍速守护的实测要报出来：被打回几次 / 现在还在不在目标倍速
          {
            const g = result.evidence?.rateGuard;
            if (g && g.target > 1) {
              const fixes = Number(g.fixes) || 0;
              const reinstalls = Number(g.reinstalls) || 0;
              if (reinstalls > 0) {
                log(`  · ⚠ 倍速守护被页面冲掉 ${reinstalls} 次，已重装恢复（期间可能短暂掉回 1x）`);
              }
              if (fixes > 0) {
                log(
                  `  · 倍速 ${g.target}x：被平台打回 ${fixes} 次，已逐次纠回` +
                    (g.playing === false ? '（注意：采到时视频是暂停状态）' : ''),
                );
              } else if (reinstalls === 0) {
                log(`  · 倍速 ${g.target}x：全程没被打回`);
              } else {
                log(`  · 倍速 ${g.target}x：未发生倍速纠正（但守护重装过，见上）`);
              }
            } else if (rate > 1) {
              log(`  · ⚠ 没读到倍速守护统计 —— 这段可能一直在 1x 播，别当成 2x 完成了`);
            }
          }
          if (result.kicks && result.kicks.length) {
            log(
              `  · 中途被打断 ${result.kicks.length} 次（${result.kicks.map((k) => k.reason).join(' → ')}），` +
                `已断点续播，共尝试 ${result.attempts} 次`,
            );
          }
          if (result.status === 'partial') {
            // 试跑：播了 N 秒但不是任务点完成——**不能计进 handled**，否则报表说「完成 1 个」而实际没做完。
            // 也不进 doneSet：这个点下次还得真播。
            partialCount += 1;
            log(`  ◐ 试跑 ${result.seconds ?? "?"}s（未播完，不算完成；去掉 --test-seconds 才是真刷）`);
          }
          else if (result.status === 'played') {
            handled += 1;
            touchedThisKid = true;
            // 播完就把这个 jobid 记进内存 doneSet：同一知识点里若有**同一个 jobid 的重复条目**
            // （实测 3.1.3 / 3.1.4 卡片里同一个视频出现两次），否则本轮会把它再播一遍，
            // 白花 4 分钟且计数只涨 1（2026-11-30 实测：提交 5 个只 +2）。
            if (job && job.jobid) doneSet.add(String(job.jobid));
            log(`  ✓ 视频播完 ${result.seconds ?? '?'}s`);
          }
          else if (result.status === 'skipped') { skippedNow += 1; log(`  视频跳过（${result.kind}）`); }
          else if (result.status === 'kicked') {
            failed += 1;
            log(`  ✖ 被踢出，已停止重入：${result.memo || ''}`);
            log('    处理：① 手动 `cxa auth login` 扫码登录；或 ② 先 `cxa auth save --user <账号> --stdin` 存一次，之后被踢会自动重登。');
            log('    重新登录后用 --from 指定这个知识点继续（不必从头）。');
          }
          else {
            failed += 1;
            log(`  ✖ 视频 ${result.status}${result.memo ? '：' + result.memo : ''}`);
            // 同一知识点里的其余视频会一起懒加载失败：一个卡住就收手，
            // 否则每个都要空等 stallLimit（实测每个 60s、一个点三个视频就白等 2 分钟）。
            if (result.status === 'stalled') {
              log('  （同知识点其余视频一起跳过：懒加载未初始化，下一轮再试）');
              break videoLoop;
            }
          }
          continue;
        }

        // 作业 / 测验：**不自动答**，只登记，交给调用本工具的 AI。
        // 平台里的类型名是 `workid`（不是 quiz/work），实测 12 门课共 101 个。
        //
        // **不就地拼 URL** —— 实测两种拼法都不通：
        //   intoexamorwork?taskrefId=<jobid>  -> 「参数错误,验证不通过」
        //     （taskrefId 只吃纯数字，而这个 jobid 是 work-<guid>）
        //   work/doHomeWorkNew?workId=<guid>  -> 3004「没有此页面访问权限」
        //   /api/work?api=1&workId=<guid>&... -> 403（参数不止这些，拼不全）
        // 所以只登记，让用户/上层用 `cxa notices --work` 拿真实入口。
        if (kind === 'workid') {
          pendingQuiz.push({ knowledgeId: item.knowledgeId, title: item.title, jobid: job.jobid });
          log(`  ⏳ 作业任务点（待 AI 答）jobid=${job.jobid}`);
          continue;
        }

        // live（直播）与未知类型：显形跳过，不装作做过
        if (kind === 'live') {
          log(`  ⏳ 直播任务点，不自动处理`);
          continue;
        }

        skippedNow += 1;
        skipped[String(item.knowledgeId)] = kind || 'unknown';
        state.skipped = skipped;
        saveState(courseId, state);
        log(`  跳过（${kind || 'unknown'}）`);
      }

      // **以平台计数变化为准**（平台完成接口是幂等的，调用成功不等于真完成）。
      // 同时也按 jobid 记账：计数涨了就说明这一批里有生效的。
      if (touchedThisKid) {
        let grew = false;
        let nowDone = null;
        try {
          const cur = await listChapters(session, { courseId, classId, personId });
          const prevDone = state.lastDone ?? null;
          nowDone = cur.progress?.done ?? null;
          if (nowDone != null && prevDone != null) grew = nowDone > prevDone;
          log(
        `  计数: ${prevDone ?? '?'} → ${nowDone ?? '?'}${grew ? '（涨了）' : '（当场没涨，以结尾回读为准）'}`,
      );
        } catch (e) {
          log(`  计数回读失败（不记完成）：${e.message}`);
        }
        if (grew) {
          for (const j of todoJobs) {
            if (j.jobid) doneSet.add(String(j.jobid));
          }
        }
        state.lastDone = nowDone;
        state.done = [...new Set([...doneFromDisk, ...doneSet])];
        saveState(courseId, state);
      }
    }

    log('\n================ 结果 ================');
    log(`提交成功: ${handled}`);
    if (partialCount) {
      log(`试跑（未完成）: ${partialCount} 个 —— 这是 --test-seconds 的结果，不算任务点完成`);
    }
    log(`跳过: ${skippedNow}`);
    log(`失败: ${failed}`);

    // **关键**：不以「调用成功」为准，以「平台计数变化」为准。
    // 平台的完成接口是幂等的 —— 已经做过的任务点再调仍返回 200，但计数不涨。
    // 而且 `isPassed` 字段在部分课程里根本不存在（实测 236111617 就没有），
    // 所以 `parseCards` 会把已完成的也当成未完成。这里用前后读数兜住。
    try {
      log('\n回读进度核对…');
      const after = await listChapters(session, { courseId, classId, personId });
      const beforeDone = data.progress?.done ?? null;
      const afterDone = after.progress?.done ?? null;
      if (beforeDone != null && afterDone != null) {
        const delta = afterDone - beforeDone;
        log(`平台计数: ${beforeDone}/${data.progress.total} → ${afterDone}/${after.progress.total}（+${delta}）`);
        if (delta === 0 && handled > 0) {
          log('');
          log('⚠ 提交了 ' + handled + ' 个，但计数没涨。可能是：');
          log('  ① 这些任务点其实早就完成了（平台幂等，重复提交不重复计数）');
          log('  ② 服务端延迟记账 —— 隔几分钟再看一次');
          log('  ③ 会话可信度不足（细节见仓库 docs/PROGRESS-FINDINGS.md，npm 包内不含这份）');
          log('  **不要只看「提交成功」就以为清了，以这里的计数为准。**');
          // 「后台跑 + 等了够久」两个条件同时成立才提示。
          // 只满足一个都会变噪音：刚跑 10 秒就提示太吵；已经 --headed 的人不需要再被告知。
          // 「后台跑 + 等了够久」两个条件同时成立才提示（判定抽到 play/hint.mjs，可单测）
          if (shouldHintHeaded({ headed: has('headed'), elapsedMs: Date.now() - playStart, handled, delta })) {
            log('');
            for (const line of hintLines({ courseId, classId })) log(line);
          }
        } else if (delta > 0 && delta < handled) {
          log(`  注意：提交 ${handled} 个，只涨 ${delta} 个 —— 其余要么早完成了，要么只处理了一部分。`);
        }
      }
    } catch (e) {
      log(`  回读失败（不影响已完成的部分）：${e.message}`);
    }

    if (pendingQuiz.length) {
      log(`\n还有 ${pendingQuiz.length} 个作业/测验任务点没做（需要 AI 答题）：`);
      for (const q of pendingQuiz.slice(0, 20)) {
        log(`  ${q.title}`);
      }
      log('');
      log('  拿入口 URL：cxa notices --work    （复制那条作业后面的「入口:」URL）');
      log('  取题：    cxa quiz --url "<URL>" --dump');
      log('  交答案：  cxa quiz --url "<URL>" --submit \'{"1":"A"}\' --yes');
      log('');
      log('  说明：作业任务点的入口 URL 里参数比 jobid 多，没法就地拼，必须走 notices。');
    }

    const skipList = Object.entries(skipped);
    if (skipList.length) {
      log('\n未自动处理的清单：');
      for (const [kid, kind] of skipList.slice(0, 100)) {
        const item = data.chapters.find((c) => String(c.knowledgeId) === String(kid));
        log(`  [kid ${kid}] [${kind}] ${item?.title ?? ''}`);
      }
    }
    log(`\n进度状态文件: ${stateFile(courseId)}`);
    // 播过的任务点必须让扫描缓存失效：否则下一次 play 在 TTL 内仍读到「待办」，
    // 会把刚播完的视频再播一遍（2026-11-30 实测：3.1 刚播完 230s，下一轮又播一遍、计数 +0，
    // 白花 4 分钟）。这里直接删掉本课程缓存，下次重扫只要 2~3 秒。
    try {
      const cf = scanCacheFile(homeDir(), courseId, classId);
      if (cf && fs.existsSync(cf)) {
        fs.unlinkSync(cf);
        log('已清空本次课程的扫描缓存（下次 play 会重扫，避免重复播放已完成的任务点）');
      }
    } catch {}
    log('提醒：文档/阅读任务点是「一个请求就记上账」；视频要真播，且平台认不认取决于会话可信度。');
    log('      跑完用 `cxa check --json` 看计数前后有没有变。');
    return failed > 0 ? 1 : 0;
  } finally {
    await session.close();
  }
}

/**
 * 跑真实测试，拿到两个「只有跑起来才知道」的数字：单测条数、自检项数。
 * `--with-tests` 专用（单测 + 自检各约 30 秒）。
 * 拿不到的项**不填**，让判据显形为 skip，绝不猜一个数字填进去。
 * `audit` 与 `heal` 共用，避免两处各写一份、将来再次漂移。
 */
async function collectActualFromTests(cwd) {
  const { spawnSync } = await import('node:child_process');
  const out = {};
  const testFiles = fs.readdirSync(path.join(cwd, 'test')).filter((f) => f.endsWith('.test.mjs'));
  const r = spawnSync(process.execPath, ['--test', ...testFiles.map((f) => `test/${f}`)], {
    cwd, encoding: 'utf8', timeout: 300_000,
  });
  // 单测**条数**取 `# tests`，不是 `# pass`。
  // 本机实测：`# tests 878 / # pass 871 / # skipped 7 / # fail 0` —— 取 pass 会把 7 条 skip
  // 当成「不存在」，于是文档写 878（正确）反而被判红，是**假红**。
  const testOut = (r.stdout || '') + (r.stderr || '');
  const mTests = testOut.match(/# tests (\d+)/);
  const mPass = testOut.match(/# pass (\d+)/);
  if (mTests) out.unitTests = Number(mTests[1]);
  else if (mPass) out.unitTests = Number(mPass[1]); // 老版本 node 没有 # tests 时退回 pass

  // 自检项数只能从 selftest 的汇总行拿；它内部也会跑一遍单测。
  const s = spawnSync(process.execPath, ['scripts/selftest.mjs'], {
    cwd, encoding: 'utf8', timeout: 300_000,
  });
  const sOut = (s.stdout || '') + (s.stderr || '');
  // **两种汇总行都要认**（2026-11-28 修）。
  //
  // 原来只匹配 `自检全绿（N 项）`，于是：
  //   自检有一项红 → 拿不到 N → `selftestItems` 永远是 undefined → audit 永远 skip
  //   → 文档里写错的项数（比如「9 项」实际 16 项）**永远不会被发现**。
  //
  // 而 `selftest.mjs:363` 失败时输出 `✗ 自检失败 1/16 项：`，**分母就是总项数**，
  // 本来就在，只是没被读出来。这是个死锁：要修文档得先拿到项数，
  // 要拿项数得先让自检全绿，而文档写错恰恰可能让自检红。
  const sm =
    sOut.match(/自检全绿[（(](\d+)\s*项[）)]/) ||
    sOut.match(/自检失败\s*\d+\s*\/\s*(\d+)\s*项/);
  if (sm) out.selftestItems = Number(sm[1]);
  else log('  ! 两种汇总行都没解析出来：自检项数保持「跳过」');
  return out;
}

/**
 * 交付面审计：文档说的 vs 实际做的。
 *
 * ## 与 `cxa check` 的分工
 *
 * `cxa check` 查**运行时环境**（登录态、目标课程、能否连上）。
 * `cxa audit` 查**仓库自身自洽性**（文档数字、清单、过时结论）。
 * 一个问"我现在能不能用"，一个问"我对外说的对不对"。
 *
 * ## 为什么不默认跑测试
 *
 * `unitTests` / `selftestItems` 这两个数字要真跑才能得（单测 + 自检，约 60 秒）。
 * 默认快速审计（秒级），慢项显形为 `skip`（不是 pass）。
 * 要全量：`cxa audit --with-tests`，此时两项都能拿到实际值、跳过数归零。
 * 拿不到（自检没全绿）就保持 `skip` —— 判不了要显形，不能降级成绿。
 *
 * ## `--fix` 的诚实边界
 *
 * **只自动修「有唯一正确答案」的**：`manifest.pkgVersion` ↔ `package.json.version`
 * （以 package.json 为准，那是 npm 的权威源）。
 *
 * 数字写错、缺条目、过时结论**都不自动改** —— 它们要人判断该怎么写。
 * 自动改文案只会把错误改得更隐蔽。
 */
async function cmdAudit() {
  const cwd = REPO_ROOT;
  const readIf = (rel) => {
    const p = path.join(cwd, rel);
    return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null;
  };

  /* ---- 1. 收集"对外说的话"：全量交付文档 + 源码里的 USAGE ---- */
  // 2026-11-28：三套白名单曾不一致（4/5/9 份），现统一到 src/audit/rules.mjs 的 AUDIT_DOC_FILES。
  const DOC_FILES = AUDIT_DOC_FILES;
  const docs = [];
  for (const f of DOC_FILES) {
    const text = readIf(f);
    if (text) docs.push({ file: f, text });
  }
  // USAGE 也是给用户看的话，而且历史上它残留过过时结论（"平台不认账"）。
  // 只扫源码文件的 USAGE 片段，不扫整个 .mjs（里面全是内部注释，会误报）。
  const cliSrc = readIf('src/cli.mjs') || '';
  const usageMatch = cliSrc.match(/const USAGE = `([\s\S]*?)`;/);
  if (usageMatch) docs.push({ file: 'src/cli.mjs (USAGE)', text: usageMatch[1] });
  // gates 的失败提示也是"对用户说的话"，历史上残留过「CLI 播放不记账」过时结论。
  const gatesSrc = readIf('src/gates/index.mjs') || '';
  if (gatesSrc) docs.push({ file: 'src/gates/index.mjs', text: gatesSrc });

  /* ---- 2. 抽实现侧的事实 ---- */
  const cliCases = [...new Set([...cliSrc.matchAll(/case\s+'([a-z][a-z0-9-]*)'\s*:/g)].map((m) => m[1]))].sort();

  const mcpSrc = readIf('mcp/server.mjs') || '';
  // 工具名在 server.mjs 里是**不带引号的对象 key**（`cx_status: {`），
  // 不是字符串字面量。所以匹配 `cx_xxx:` 而不是 `'cx_xxx'`。
  // 文件头注释里有 `cx_status    会话自检`（无冒号），不会误抓。
  const mcpTools = [...new Set([...mcpSrc.matchAll(/\b(cx_[a-z]+)\s*:/g)].map((m) => m[1]))].sort();

  let manifest = null;
  try {
    manifest = JSON.parse(readIf('manifest.json') || 'null');
  } catch (e) {
    log(`✗ manifest.json 解析失败：${e.message}`);
    return 1;
  }
  if (!manifest) {
    log('✗ 找不到 manifest.json');
    return 1;
  }

  // 离线包体积：拿 dist 里**最新那份**的实际字节当期望值。
  // 以前只有 selftest 会算它，于是 `cxa audit` 在「离线包体积」这条上永远 skip
  // —— 文档写 365 KB 而实际 1.66 MB 也没人管（措辞不匹配时更是直接沉默跳过）。
  // 现在 CLI 自己也量：没有 dist 时给 undefined（显形 skip，不冒充通过）。
  const offlineZipMb = (() => {
    try {
      const dir = path.join(cwd, 'dist');
      if (!fs.existsSync(dir)) return undefined;
      const walk = (d) =>
        fs
          .readdirSync(d, { withFileTypes: true })
          .flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
      const zips = walk(dir)
        .filter((p) => /-offline\.zip$/i.test(p))
        .map((p) => ({ f: p, t: fs.statSync(p).mtimeMs }))
        .sort((a, b) => b.t - a.t);
      if (!zips.length) return undefined;
      return Math.round((fs.statSync(zips[0].f).size / 1024 / 1024) * 100) / 100;
    } catch {
      return undefined;
    }
  })();

  const actual = { cliCommands: cliCases.length, mcpTools: mcpTools.length, ...(offlineZipMb ? { offlineZipMb } : {}) };

  /* ---- 3. 可选：跑测试拿真实条数 ---- */
  if (has('with-tests')) {
    console.error('  跑单测 + 自检拿真实条数（约 60 秒）…'); // 走 stderr：--json 时 stdout 只能是 JSON
    Object.assign(actual, await collectActualFromTests(cwd));
  }

  /* ---- 4. 跑审计 ---- */
  const pkg = JSON.parse(readIf('package.json') || '{}');
  const audit = auditAll({ docs, manifest, cliCases, mcpTools, actual, pkgVersion: pkg.version });

  /* ---- 5. --fix：只修能唯一确定的 ---- */
  if (has('fix')) {
    let fixed = 0;
    if (pkg.version && manifest.pkgVersion !== pkg.version) {
      const beforeVer = manifest.pkgVersion;
      manifest.pkgVersion = pkg.version;
      fs.writeFileSync(path.join(cwd, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
      log(`  ✓ 已修：manifest.pkgVersion ${beforeVer} → ${pkg.version}（跟 package.json 对齐）`);
      fixed++;
    }
    if (!fixed) log('  （没有可自动修的项目）');
    const unautofixable = audit.groups
      .flatMap((g) => g.results)
      .filter((r) => r.verdict === 'fail' && !r.fixable);
    if (unautofixable.length) {
      log('');
      log(`  还有 ${unautofixable.length} 项**不能自动修**，需要人判断怎么写：`);
      for (const f of unautofixable) log(`    - ${f.label}：${f.detail}`);
    }
  }

  /* ---- 6. 输出 ---- */
  if (has('json')) {
    // `ok` 的语义必须与**退出码**一致，否则脚本按 ok 判断会放过有红项的审计。
    // 第三次评审实测：7 项 skip 时 `ok:true` + exit 0 —— 而 skip 表示「判不了」，不是「通过」。
    // 第四次评审又补一刀：这里曾同时给 `ok:false` 与 `green:true`，读 `green` 的人会判「健康」，
    // 而此刻有 6 项从未被判过。所以**不再并列一个更宽松的布尔**，改成三档状态词：
    //   status = clean（全判过且全绿）/ red（有红项）/ unjudged（无红但有判不了的）
    // 想表达「没有红项」就写 `fail === 0`，那个数字本身没有歧义。
    const clean = audit.fail === 0 && audit.skip === 0;
    const status = audit.fail > 0 ? 'red' : clean ? 'clean' : 'unjudged';
    log(
      JSON.stringify(
        {
          ok: clean,
          status,
          fail: audit.fail,
          skip: audit.skip,
          pass: audit.pass,
          note:
            audit.skip > 0
              ? `${audit.skip} 项判不了（skip 不等于通过）；要真判一次跑 cxa audit --with-tests`
              : undefined,
          ...audit,
        },
        null,
        2,
      ),
    );
    // 与文本模式同一套三态（0 全过 / 1 有红 / 3 有 skip），别让两个模式给两种退出码。
    if (audit.fail > 0) return 1;
    if (audit.skip > 0) return 3;
    return 0;
  }
  {
    log('');
    log(renderAuditReport(audit, { title: '交付面审计 · 超星学习通小助手' }));

    // 使用观察：把"用着用着积累下来的问题"归纳成建议。
    // 这是「在被使用的时候自我迭代」的出口 —— 不需要人主动做什么，
    // 只要平时用过这个工具，这里就会有东西。
    try {
      const recs = readRecords(homeDir());
      const dg = digestUsage(recs);
      log('');
      log(renderUsageSection(dg, usageAdvice(dg)));

      // Skill 健康：能算的算，判不了的显形（绝不冒充通过）
      const cov = skillCoverage(recs, manifest.capabilities);
      const feedback = recs.filter((r) => r.feedback === 'ok' || r.feedback === 'bad').map((r) => ({ value: r.feedback }));

      // 格式通过率是**可自动**的，所以真的去跑一遍（只跑不需登录的那几个，
      // 需要浏览器的跑了会拖慢 30 秒以上，没跑的就落在 notJudgeable 里）
      const formatResults = [];
      for (const [cmd, args, requiredKeys] of [
        ['audit', ['audit', '--json'], ['ok', 'status', 'groups', 'pass', 'fail', 'skip']],
        ['check', ['check', '--json'], ['ok', 'gates', 'summary']],
        ['courses', ['courses', '--json'], ['ok', 'courses']],
      ]) {
        try {
          const { spawnSync } = await import('node:child_process');
          const r = spawnSync(process.execPath, [path.join(cwd, 'src/cli.mjs'), ...args], {
            cwd,
            encoding: 'utf8',
            timeout: 60_000,
          });
          const out = (r.stdout || '').trim();
          let parsed = null;
          try {
            parsed = JSON.parse(out);
          } catch {
            /* 解析失败下面统一处理 */
          }
          const missing = parsed ? requiredKeys.filter((k) => !(k in parsed)) : ['JSON.parse'];
          formatResults.push({ cmd, ok: !!parsed && missing.length === 0, missing });
        } catch {
          formatResults.push({ cmd, ok: false, missing: ['执行失败'] });
        }
      }

      const health = judgeability({ records: recs, feedback, formatResults });
      log('');
      log(renderSkillHealth(cov, health));
    } catch {
      /* 使用观察/Skill 健康失败不影响审计结论 */
    }

    log('');
    if (audit.fail === 0) {
      log(`✓ 交付面自洽（通过 ${audit.pass}，跳过 ${audit.skip}${audit.skip ? '：跳过的判不了，不算通过' : ''}）`);
    } else {
      log(`✗ ${audit.fail} 项失败 —— 文档和实现对不上，用户会按错的预期去用`);
      log('');
      log('  能自动修的：cxa audit --fix');
      log('  修不了的，逐条改文档或改实现（改哪边取决于哪边是事实源）');
    }
  }

  // 退出码三态，与 `cxa check` 同一套约定（第三次评审 P1：旧版有 skip 也 exit 0）：
  //   0 = 全判过；1 = 有 fail（文档和实现对不上）；3 = 无 fail 但有 skip（判不了，不算通过）
  // 只判 fail 会把「7 项判不了」当成绿灯 —— 那是「skip 冒充通过」的另一种形态。
  if (audit.fail > 0) return 1;
  if (audit.skip > 0) return 3;
  return 0;
}

/**
 * 自愈：让系统**改自己的代码**。
 *
 * ## 为什么要有这个
 *
 * `cxa audit` 能发现问题，`--fix` 只能修版本号。但普通迭代（人改）有上限 ——
 * 一个人不可能每天盯着这个仓库。真正的版本迭代需要系统自己往前推一步。
 *
 * ## 安全边界（这是关键）
 *
 * **不是让模型自由生成代码**，而是跑**配方**：
 *
 * ```
 * 配方 = 探测（可判定）+ 修复（确定性字符串操作）+ 验证（能红）
 * ```
 *
 * 三段缺一不可。默认 **dry-run**，只告诉你"会改什么"，不碰文件。
 *
 * `--apply` 之后：
 * 1. 写盘
 * 2. **立刻验证**
 * 3. 验证不过 → **自动回滚**（这是最重要的一步）
 *
 * ## 为什么 `--apply` 还要再 `--yes`
 *
 * 改自己的源码是有后果的。两道开关不是防你，是防手滑和防脚本自动跑。
 */
async function cmdHeal() {
  const cwd = REPO_ROOT;
  const readIf = (rel) => {
    const p = path.join(cwd, rel);
    return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null;
  };
  const writeFile = (rel, content) => fs.writeFileSync(path.join(cwd, rel), content, 'utf8');

  const apply = has('apply');
  const commit = has('commit');
  if (commit && !apply) {
    log('✗ --commit 需要配合 --apply（不能只提交不修）');
    return 1;
  }
  if (apply && !has('yes')) {
    log('✗ 改源码要两道开关：`cxa heal --apply --yes`');
    log('  先跑 `cxa heal` 看会改什么，确认没问题再加 --apply --yes');
    return 1;
  }

  /* ---- 收集上下文 ---- */
  const cliSrc = readIf('src/cli.mjs') || '';
  const cliCases = [...new Set([...cliSrc.matchAll(/case\s+'([a-z][a-z0-9-]*)'\s*:/g)].map((m) => m[1]))].sort();

  const DOC_FILES = AUDIT_DOC_FILES;
  const docs = [];
  for (const f of DOC_FILES) {
    const t = readIf(f);
    if (t) docs.push({ file: f, text: t });
  }
  const gatesSrc2 = readIf('src/gates/index.mjs') || '';
  if (gatesSrc2) docs.push({ file: 'src/gates/index.mjs', text: gatesSrc2 });

  let manifest = null;
  try {
    manifest = JSON.parse(readIf('manifest.json') || 'null');
  } catch (e) {
    log(`✗ manifest.json 解析失败：${e.message}`);
    return 1;
  }
  const pkg = JSON.parse(readIf('package.json') || '{}');

  const actual = { cliCommands: cliCases.length };
  const mcpSrc = readIf('mcp/server.mjs') || '';
  actual.mcpTools = [...new Set([...mcpSrc.matchAll(/\b(cx_[a-z]+)\s*:/g)].map((m) => m[1]))].length;

  // 文档数字要修，必须先知道真实条数 —— 只有 --with-tests 才跑（约 60 秒）
  if (has('with-tests')) {
    console.error('  跑单测 + 自检拿真实条数（约 60 秒）…'); // 走 stderr：--json 时 stdout 只能是 JSON
    Object.assign(actual, await collectActualFromTests(cwd));
  }

  const ctx = { read: readIf, manifest, pkg, docs, actual, cliCases };

  /* ---- 跑配方 ---- */
  const result = runRecipes(ctx, { apply, writeFile: apply ? writeFile : null });

  log('');
  log(renderHealReport(result, { dryRun: !apply }));

  /* ---- 结果 ---- */
  if (result.failed.length) {
    log('✗ 有配方失败（已回滚的会恢复原样）');
    return 1;
  }

  if (!apply) {
    if (result.planned.length) {
      log(`预演完成：${result.planned.length} 个配方可修。确认无误后跑：`);
      log('');
      log('  cxa heal --apply --yes            # 真改');
      log('  cxa heal --apply --yes --commit   # 改完验证通过就提交');
      log('');
      log('  想连文档数字一起修：加 --with-tests（跑单测 + 自检，约 60 秒）');
    } else {
      // 有配方因「缺实际值」没判定时，不能说「没有问题」—— 那是假绿。
      const unavailable = result.skipped.filter((s) => /缺少实际值/.test(s.detail || ''));
      if (unavailable.length) {
        log('△ 没有可自动修的问题，但有配方没能判定（见上面的 ⚠，不等于没问题）。');
        log('');
        log('  想让它真判一次：cxa audit --with-tests（跑单测 + 自检，约 60 秒）');
      } else {
        log('✓ 没有需要自动修的问题');
      }
    }
    return 0;
  }

  if (result.applied.length) {
    log(`✓ 已修 ${result.applied.length} 项，全部验证通过`);

    // --commit：验证通过后自动提交（这是"版本迭代"闭环的最后一步）
    if (commit) {
      const { spawnSync } = await import('node:child_process');
      const ids = result.applied.map((a) => a.id).join(',');
      const msg = `chore(heal): 自愈 ${ids}\n\n由 cxa heal 自动修并验证通过：\n${result.applied.map((a) => `- ${a.title}：${a.verify}`).join('\n')}`;
      const add = spawnSync('git', ['add', '-A'], { cwd, encoding: 'utf8' });
      if (add.status !== 0) {
        log(`✗ git add 失败：${add.stderr}`);
        return 1;
      }
      // 不硬编码个人身份：原先把提交者写死成项目作者（具体账号见 git 历史），
      // 会把「谁提交的」替成别人（2026-11-29 独立复核指出）。改为用当前仓库的 git config；
      // 没配时 git 自己会报 "Please tell me who you are"，比替用户记成别人更诚实。
      const cm = spawnSync('git', ['commit', '-m', msg], {
        cwd,
        encoding: 'utf8',
      });
      if (cm.status !== 0) {
        log(`✗ git commit 失败：${cm.stderr || cm.stdout}`);
        return 1;
      }
      log(`✓ 已提交（${result.applied.length} 个配方）`);
      log('');
      log('  下一步：node scripts/selftest.mjs 确认全绿，然后 git push');
    } else {
      log('');
      log('  下一步：node scripts/selftest.mjs 确认没搞坏别的，再自己提交');
    }
  }

  return 0;
}

/**
 * `cxa feedback <ok|bad> [理由]` —— 显式标记「这次用得对不对」。
 *
 * ## 为什么需要它
 *
 * `usage.jsonl` 只记「命令跑了」，不记「跑得对不对」。
 * 比如用户问「学习通有什么课」，AI 跑了 `cxa info cet`（用错了）——
 * usage 里有一条记录，但它不是一次成功使用。
 *
 * **这是唯一能半自动拿到「任务成功率」的路**，因为没有别的信号源。
 *
 * ## 它的局限（必须说清，不夸大）
 *
 * **需要调用者主动调**。AI 不调、用户不调，就永远是零记录。
 * 所以覆盖率取决于自觉，**不能当完整统计**。
 * `judgeability()` 里已经处理了：样本 < 5 条时返回 `notJudgeable`，不给百分比。
 */
async function cmdFeedback() {
  const args = argv.slice(1);
  const verdict = (args[0] || '').toLowerCase();
  const reason = args.slice(1).join(' ').trim();

  if (verdict !== 'ok' && verdict !== 'bad') {
    log(`标记一次使用的好坏（用于 Skill 健康统计）。

用法：
  cxa feedback ok              这次用得对
  cxa feedback bad [理由]      这次用错了（理由会脱敏后记录）

说明：
  写进本机 usage.jsonl 的 feedback 字段，不上报、不联网。
  **需要主动调** —— 不调就没有数据，统计覆盖率取决于自觉。
  只有 ≥5 条反馈时才会算成功率，少了会显示「样本不足」。`);
    return 1;
  }

  const rec = makeRecord({
    cmd: 'feedback',
    ok: verdict === 'ok',
    ms: 0,
    degraded: [],
    reason, // makeRecord 内部会脱敏
  });
  rec.feedback = verdict;

  const ok = appendRecord(homeDir(), rec);
  if (!ok) {
    log('✗ 写入失败（可能是配置目录不可写）');
    return 1;
  }
  log(verdict === 'ok' ? '✓ 已记为「用得对」' : '✓ 已记为「用错了」');
  log('  下次 `cxa audit` 时会在「Skill 健康」一节里统计（≥5 条才算）。');
  return 0;
}

/**
 * `cxa quiz` —— 作业/测验的「取题」与「提交」两段式。
 *
 * ## 为什么拆成两段
 *
 * 题目文字是私有字体混淆的（`quiz.mjs:4-11`），只能看截图。
 * 而**答题要靠 LLM** —— 但驱动本工具的是豆包/DSH 这类 AI 客户端，
 * 它们本身就是 LLM，所以 **cxa 不内置模型，只做「取题」和「提交」**。
 *
 *   1. `cxa quiz --url <入口> --dump`   → 截图 + 题号 + 选项字母
 *   2. AI 看图答题
 *   3. `cxa quiz --url <入口> --submit '{"1":"A"}' --yes`
 *
 * ## 提交是不可逆的
 *
 * 所以 `--submit` 必须额外带 `--yes`，否则只打印"将要提交什么"。
 */
/**
 * 找到某知识点里作业 iframe 所在的那张卡（num），并触发平台懒加载。
 *
 * 作业任务点在 cards 页面里是 iframe（jobid 形如 work-<guid>），
 * 它的 _src 才是真接口。直接 goto _src 会 403 —— 必须在页面里把 _src 赋给 src。
 */
/**
 * `cxa jobs` —— 任务点全景（只读）。
 *
 * 为什么要有：`play --dry-run` 只给「video 105 / document 1 / other 9」，
 * 而 `other` 里到底是不是章节测验、workId 是多少、能不能自动过，学生和 AI 都看不出来。
 * 这条命令把「知识点 × 任务点」摊平，并显式标三态：可自动过 / 需作答 / 需人工。
 *
 * 它**不改平台任何状态**，只读 cards 接口；缓存与 play 共用（同一份 .cxstudy-scan）。
 */
async function cmdExt() {
  const sub = (argv[1] || 'status').toLowerCase();
  if (sub === 'status') {
    const r = scanExtensionStatus();
    if (has('json')) {
      log(JSON.stringify(r, null, 2));
      return r.summary.ok ? 0 : 1;
    }
    log(formatExtStatus(r));
    if (r.summary.verdict === 'absent') {
      log('');
      log('  装法：在你的 Chrome/Edge 里打开 chrome://extensions → 开发者模式 → 加载已解压的扩展程序');
      log('        选 extension 目录（包根或仓库里的那层，含 manifest.json）。装完再跑一次这条命令确认。');
    } else if (r.summary.verdict === 'broken') {
      log('');
      log('  处理：跑 cxa ext doctor —— 它把扩展复制到固定目录，并给出重挂的三步。');
    }
    return r.summary.ok ? 0 : 1;
  }

  if (sub === 'id') {
    const dir = arg('path');
    if (!dir) {
      log('用法：cxa ext id --path <扩展目录> [--oracle] [--json]');
      log('  回答「这个目录装进去会得到哪个 ID」。未解压扩展的 ID 由路径派生，换目录 = 换 ID = 旧 storage 看不到。');
      log('  默认只回读已装记录；加 --oracle 会让 Chrome 在临时 profile 里现场算（不动你现有配置）。');
      return 2;
    }
    const r = scanExtensionStatus();
    const hits = findIdByPath(r, dir);
    if (hits.length) {
      const out = {
        source: 'readback',
        path: path.resolve(dir),
        ids: hits.map((h) => ({ id: h.id, browser: h.browser, profile: h.profile, ok: h.ok })),
      };
      if (has('json')) log(JSON.stringify(out, null, 2));
      else {
        log(`✓ 这个目录已经装着，ID = ${hits[0].id}`);
        for (const h of hits) log(`  · ${h.browser} / ${h.profile}：${h.ok ? '可用' : '装了但用不了（' + h.why + '）'}`);
      }
      return 0;
    }
    if (has('oracle')) {
      log('… 起一个临时 Chrome 算 ID（屏幕上会一闪一个空白窗口，结束自动关掉）');
      const o = await oracleIdForPath(dir);
      if (!o.ok) {
        log('✗ ' + o.reason);
        return 1;
      }
      if (has('json')) log(JSON.stringify({ source: 'oracle', path: path.resolve(dir), id: o.id, chrome: o.chrome, ms: o.ms }, null, 2));
      else {
        log(`✓ 装这个目录会得到 ID = ${o.id}（Chrome 现场算的，${o.ms}ms）`);
        log(`  目录：${path.resolve(dir)}`);
        log('  提醒：这个 ID 只对这一个路径成立。把目录挪走再装就是另一个 ID，旧 ID 下的 storage（开关/已播记录）看不到。');
      }
      return 0;
    }
    if (has('json')) log(JSON.stringify({ source: 'none', path: path.resolve(dir), ids: [] }, null, 2));
    else {
      log('· 这个目录还没装过，回读不到 ID。');
      log('  想看「装进去会是哪个 ID」，加 --oracle（Chrome 在临时 profile 里算，不动你现有配置）。');
    }
    return 1;
  }

  if (sub === 'doctor') return cmdExtDoctor(arg('src'));

  if (sub === 'alive') {
    const mins = Number.isFinite(num('within')) ? num('within') : DEFAULT_WITHIN_MS / 60000;
    const r = checkExtensionAlive({ withinMs: Math.max(1, mins) * 60000 });
    if (has('json')) log(JSON.stringify(r, null, 2));
    else {
      log(formatExtAlive(r));
      log('');
      log('  判据：心跳 < ' + Math.max(1, mins) + ' 分钟 = 在跑；页面必须是 studentstudy+enc（不是 cards 直链）；videoWidth=0 说明只有封面没解码。');
      log('  没有心跳：确认扩展启用、页面是学习通视频页、浏览器是本机真实 Chrome/Edge（不是内置/远程）。');
    }
    return r.summary.ok ? 0 : 1;
  }

  log('用法：cxa ext status | cxa ext id --path <目录> [--oracle] | cxa ext doctor [--src <目录>] | cxa ext alive [--within <分钟>]');
  log('  status  读 Chrome/Edge 各 profile 的扩展记录：装没装、装在哪、路径还在不在。只读。');
  log('  id      这个目录装进去会得到哪个 ID（未解压扩展的 ID 由路径派生）。');
  log('  doctor  路径失效时把扩展复制到固定目录，并给出重挂三步。只复制文件，不改浏览器配置。');
  log('  alive   扩展在不在跑 + 当前页路径/解码对不对（读扩展自己写的心跳）。只读。');
  return 2;
}

/**
 * 扩展路径失效时：复制到固定目录 + 给出重挂三步。
 *
 * 为什么不能「顺手把记录里的 path 改对」：Secure Preferences 里每条都有 MAC，
 * 外部改了内容，Chrome 启动校验不过会把整条记录丢掉（比悬空更糟）。所以这里只做
 * 「文件就位 + 说清人工三步」，不做任何写入浏览器的动作。
 */
async function cmdExtDoctor(srcArg) {
  const r = scanExtensionStatus();
  const dangling = r.found.filter((f) => f.why === 'path-missing');
  if (!dangling.length) {
    log(formatExtStatus(r));
    log('');
    log(r.summary.ok ? '✓ 没有需要修的地方。' : '· 没有失效路径；要装扩展见 cxa ext status 的提示。');
    return r.summary.ok ? 0 : 1;
  }

  const target = path.join(process.env.LOCALAPPDATA || os.homedir(), 'cxstudy', 'extension');
  const src = path.resolve(srcArg || path.join(REPO_ROOT, 'extension'));
  const out = {
    flag: '扩展路径失效，扩展不会生效',
    target,
    src,
    copied: false,
    dangling: dangling.map((d) => ({ browser: d.browser, profile: d.profile, id: d.id, path: d.extPath })),
  };

  if (!fs.existsSync(src)) {
    log(`✗ 源目录不存在：${src}`);
    log('  用 --src <含 manifest.json 的扩展目录> 指一下正确位置。');
    return 1;
  }
  try {
    fs.mkdirSync(target, { recursive: true });
    fs.cpSync(src, target, { recursive: true, force: true });
    out.copied = true;
  } catch (e) {
    log('✗ 复制失败：' + (e.message || e));
    return 1;
  }

  if (has('json')) {
    log(JSON.stringify(out, null, 2));
    return 0;
  }

  log(`✗ ${out.flag}：${dangling.length} 条记录指向的目录不存在`);
  for (const d of dangling) log(`    · ${d.browser} / ${d.profile}  path=${d.extPath}`);
  log(`✓ 已把扩展复制到固定目录：${target}`);
  log('');
  log('还差一步人工（Chrome 只认界面点击，且改记录文件会被 MAC 校验判伪）：');
  log('  1. 打开 chrome://extensions，开发者模式打开');
  log('  2. 找到「超星自动连播」那条旧记录，点「移除」');
  log('  3. 点「加载已解压的扩展程序」，粘贴上面这个固定目录，回车');
  log('');
  log('做完跑一次 cxa ext status 核对。');
  log('注意：重挂后 ID 会变（ID 由路径派生），扩展自己的开关/已播记录会归零。');
  return 0;
}

async function cmdJobs() {
  const courseId = num('cid');
  const classId = num('clz');
  if (!courseId || !classId) fail('需要 --cid 与 --clz（从 `cxa courses` 拿）');

  const { authenticated, courses } = await listCourses();
  if (!authenticated) fail('会话失效，先跑 `cxa auth login`');
  const course = courses.find((c) => String(c.courseId) === String(courseId));
  const personId = num('cpi', course && course.personId);
  if (!personId) fail('无法确定 personId，请显式传 --cpi');

  const jsonOut = has('json');
  if (!jsonOut) log(`课程: ${(course && course.name) || courseId}`);

  const session = await ChromeSession.launch({
    headless: !has('headed'),
    cookies: loadCookies(),
  });
  try {
    const data = await listChapters(session, { courseId, classId, personId });
    if (data.progress && !jsonOut) log(`平台进度: 已完成任务点 ${data.progress.done}/${data.progress.total}`);
    const targets = data.chapters || [];

    const scanFile = scanCacheFile(homeDir(), courseId, classId);
    const cache = has('refresh') ? { entries: {} } : readScanCache(scanFile);
    let lastLogged = 0;
    const scan = await scanTargets({
      targets,
      fetchJobs: (o) => fetchJobs({ courseId, clazzId: classId, cpi: personId, includePassed: false, ...o }),
      cache,
      concurrency: num('concurrency', 6),
      onProgress: ({ done, total }) => {
        if (!jsonOut && (done - lastLogged >= 25 || done === total)) {
          lastLogged = done;
          log(`  扫描 ${done}/${total}`);
        }
      },
    });
    writeScanCache(scanFile, scan.cache);

    const entries = targets.map((t, i) => {
      const r = (scan.results && scan.results[i]) || {};
      return {
        knowledgeId: t.knowledgeId,
        title: t.title,
        jobs: r.jobs || [],
        error: r.error || '',
        notOpen: Boolean(r.notOpen),
      };
    });

    const only = arg('kind');
    const rows = only ? flattenTaskPoints(entries).filter((r) => r.kind === only) : flattenTaskPoints(entries);
    const summary = summarizeTaskPoints(rows);

    if (has('json')) {
      log(JSON.stringify({
        ok: true,
        course: (course && course.name) || String(courseId),
        progress: data.progress || null,
        summary: {
          total: summary.total,
          auto: summary.auto,
          unknownState: summary.unknownState,
          needsAnswer: summary.needsAnswer,
          manual: summary.manual,
          failed: summary.failed,
          byKind: summary.byKind,
        },
        rows,
      }, null, 2));
      return 0;
    }

    log('');
    log(describeSummary(summary));
    // 2026-11-30 实测：jobs 列出的行数可能**远多于**平台任务点总数
    // （现代仪器分析：9 个任务点，但扫出 30 行文档/直播 —— 多出来的是阅读材料）。
    // 不说明的话，用户会把 30 当欠账。所以这里必须把两个数摆在一起。
    if (data.progress && data.progress.total && rows.length > data.progress.total) {
      log(`  ⚠ 平台任务点总数只有 ${data.progress.total} 个，这里列出 ${rows.length} 行：多出来的多半是阅读材料，不是欠账`);
    }
    if (summary.byKind && Object.keys(summary.byKind).length) {
      log(`  明细: ${Object.entries(summary.byKind).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(' / ')}`);
    }
    log('');
    const stateText = { auto: '可自动过', 'needs-answer': '需作答', manual: '需人工' };
    for (const r of rows) {
      const bits = [`[${r.kind}]`, r.title];
      if (r.name) bits.push(`· ${r.name}`);
      const st = r.passKnown === null ? '完成状态未知' : (stateText[r.state] || r.state);
      bits.push(`(${st})`);
      if (r.workId) bits.push(`workId=${r.workId}`);
      else if (r.jobid) bits.push(`jobid=${r.jobid}`);
      if (r.error) bits.push(`⚠ ${r.error}`);
      log('  ' + bits.join(' '));
    }
    if (!rows.length) log('  （没有未完成任务点）');
    log('');
    if (summary.auto) log(`下一步·自动过：cxa play --cid ${courseId} --clz ${classId}`);
    if (summary.needsAnswer) log(`下一步·需作答：cxa quiz --cid ${courseId} --clz ${classId} --kid <知识点id> --dump（答案交给 AI，再 --submit）`);
    if (summary.failed) log(`扫描失败 ${summary.failed} 个：重跑或加 --refresh（失败不记为完成）`);
    return 0;
  } finally {
    await session.close();
  }
}

/**
 * 交卷前把「答案 + 入口」写成本地留底，返回文件路径。
 * 目录固定在 CXA_HOME/quiz-backups（跟 cookies 同层，方便一起备份）。
 */
function saveQuizBackup({ url = '', kid = null, answers = {} } = {}) {
  try {
    const dir = path.join(homeDir(), 'quiz-backups');
    const payload = makeQuizBackup({ url, kid, answers, now: Date.now() });
    return writeQuizBackup(dir, payload, Date.now());
  } catch (e) {
    // 留底失败不能挡住交卷本身，但必须显形
    return `（留底失败：${e.message}）`;
  }
}

async function cmdQuiz() {
  // ===== 模式 A：--kid（走 cards 里的作业 iframe）=====
  const kidNum = num('kid', 0);
  if (kidNum > 0) {
    const courseId = num('cid');
    const classId = num('clz');
    if (!courseId || !classId) fail('--kid 模式需要 --cid 与 --clz');

    const { authenticated, courses } = await listCourses();
    if (!authenticated) fail('会话失效，先跑 `cxa auth login`');
    const course = courses.find((c) => String(c.courseId) === String(courseId));
    const personId = num('cpi', course?.personId);
    if (!personId) fail('无法确定 personId，请显式传 --cpi');

    log(`课程: ${course?.name ?? courseId}  kid=${kidNum}`);
    const session = await ChromeSession.launch({ headless: !has('headed'), cookies: loadCookies() });
    try {
      const submitRaw = arg('submit');
      const answersFile = arg('answers');
      const saveOnly = has('save-only');
      if (submitRaw || answersFile || saveOnly) {
        let answers = {};

        // ---- 主路径：--answers <file>，读 AI 写好的 ANSWERS.json ----
        //
        // 这是「打通代答链路」的另一半。原来只能用 `--submit '{"1":"B"}'`
        // 在命令行里拼 JSON —— PowerShell 吃引号（本会话踩过两次），
        // 而且 AI 得把 20 题压成一行。改成读协议文件后：
        //   AI 读 HELP.json → 写 ANSWERS.json → cxa quiz --submit --answers <它> --yes
        if (answersFile) {
          const p = path.resolve(answersFile);
          let doc;
          try {
            doc = JSON.parse(fs.readFileSync(p, 'utf8'));
          } catch (e) {
            fail('读不了 --answers 文件：' + p + '\n  ' + e.message);
          }
          // 认三种答案文件（统一交给纯函数 answersFromDoc，可单测）：
          //   ① 本工具留底 {schema:'cxstudy.quiz-backup.v1', answers:{"1":"A"}}
          //   ② 协议 {by, answers:[{no,letters:[]}]}
          //   ③ 手写扁平 {"1":"B"}
          // 留底这条**必须**认：报错提示里就写着「用 --answers <留底> 重放」，认不了等于骗人。
          const parsedAns = answersFromDoc(doc);
          for (const [k, v] of Object.entries(parsedAns.answers)) answers[Number(k)] = v;
          if (parsedAns.source === 'backup') log(`答案来自留底（保存于 ${parsedAns.savedAt || '未知时间'}）`);
          else if (parsedAns.source === 'protocol' && parsedAns.by) log('答案来源: ' + parsedAns.by);
          if (!Object.keys(answers).length) {
            fail(
              '--answers 文件里没解析出任何答案：' +
                p +
                '\n  期望 {schema:"cxstudy.quiz-backup.v1", answers:{"1":"A"}} 或 { by, answers:[{no,letters:[]}] } 或 { "1":"B" }',
            );
          }
          log(`从 ${p} 读到 ${Object.keys(answers).length} 题答案`);
        }

        if (submitRaw) {
          try {
            Object.assign(answers, JSON.parse(submitRaw));
          } catch (e) {
            fail('--submit 不是合法 JSON：' + e.message);
          }
        }
        const mode = saveOnly ? 'save' : 'submit';
        const entries = Object.entries(answers);
        if (!entries.length && !saveOnly) fail('--submit / --answers 里没有可用的答案');

        if (mode === 'submit' && !has('yes')) {
          log('');
          log('将要提交（未提交，因为没带 --yes）：');
          for (const [no, l] of entries) log('  第 ' + no + ' 题 → ' + l);
          log('');
          log('确认无误后加 --yes 重新执行。**提交不可逆。**');
          log('想先存草稿不评分：用 --save-only 代替 --submit（不需要 --yes，可撤回）');
          return 0;
        }

        log('模式: ' + (mode === 'save' ? '暂时保存（不评分，可撤回）' : '提交（不可逆）'));
        // 提交也走「签名入口 → doHomeWorkNew 真实作答页」：两条路的 DOM 不同，
        // 2026-11-30 实测 cards-iframe 那条在判断题上读不回答案，会把整单判成失败。
        const entry = await resolveWorkEntry({ courseId, classId, personId, kid: kidNum, session });
        if (entry.ok) {
          const ki = argv.indexOf('--kid');
          if (ki >= 0) argv.splice(ki, 2);
          argv.push('--url', entry.url);
          log('已切到真实作答页（/api/work 签名入口）。');
          return cmdQuiz();
        }
        // resolveWorkEntry 依赖 iframe 的 _src；有的课没有这个属性，但 src 本身就有。
        // 2026-11-30 实测 kid 1244315078 就是这种：报「没有 work- iframe」，其实 iframe 在。
        const viaFrame = await workUrlFromFrame({ courseId, classId, personId, kid: kidNum, session });
        if (viaFrame.ok) {
          const ki2 = argv.indexOf('--kid');
          if (ki2 >= 0) argv.splice(ki2, 2);
          argv.push('--url', viaFrame.url);
          log('已从作业 iframe 的 src 取到入口，切到真实作答页。');
          return cmdQuiz();
        }
        log(`拿不到签名入口（${entry.reason} / ${viaFrame.reason}），退回 cards 页 iframe 路径。`);
        const r = await quizByKidSubmit({ courseId, classId, personId, kid: kidNum, answers, mode, session });
        if (!r.ok) {
          log('✗ ' + r.reason);
          if (r.results) for (const x of r.results) log('    第 ' + x.no + ' 题 想要 ' + x.want + ' 实际 ' + x.got + (x.ok ? ' ✓' : ' ✗'));
          return 1;
        }
        log('');
        log('点选 ' + r.results.filter((x) => x.ok).length + '/' + r.results.length + ' 题成功');
        for (const x of r.results) log('  第 ' + x.no + ' 题 想要 ' + x.want + ' 实际 ' + x.got);
        log('');
        log('按钮: ' + r.button);
        if (r.submitted) log('提交链路: ' + JSON.stringify(r.submitted));
        if (r.verdict) {
          log('回读 iframe: ' + (r.verdict.ok ? '✓ 已完成' : '✗ 仍是未完成') + (r.verdict.score ? `（成绩 ${r.verdict.score}）` : ''));
          if (r.verdict.text) log('  ' + r.verdict.text);
        }
        log('');
        log('★ 点选后的真实读回（以平台 input:checked 为准）：');
        for (const a of r.readback.slice(0, 8)) log('  第 ' + a.no + ' 题 qid=' + a.qid + ' 已选=' + JSON.stringify(a.selected));
        log('');
        log('⚠ 已点「' + (mode === 'save' ? '暂时保存' : '提交') + '」，但平台是否真收下要看作业状态：');
        log('  cxa notices --work  → 看这条作业状态变了没');
        log('  **不要只看「点了按钮」就以为成功了。**');
        return 0;
      }

      // --resolve：只把 workid 的真实签名入口 URL 解出来（只读，不进作业页）
      if (has('resolve')) {
        const r = await resolveWorkEntry({ courseId, classId, personId, kid: kidNum, session });
        if (!r.ok) {
          log('✗ ' + r.reason);
          return 1;
        }
        log(r.url);
        log('');
        log(`下一步：cxa quiz --url "${r.url}" --dump`);
        return 0;
      }

      // ---- 统一走「签名入口 → doWork 真实作答页」----
      //
      // 2026-11-30 实测：同一个 --kid，可能走两条完全不同的路——
      //   A) cards 页里的作业 iframe（旧路径，输出 {qid,qtype,letters}，界面是卡片流）
      //   B) /api/work 签名入口 → doHomeWorkNew（真实作答页，有 .TiMu/暂存/提交）
      // 两条路输出形状不同，AI 宿主解析会踩坑；而 B 才是真正能交卷的页面。
      // 所以**先试 B**，解不出来才退回 A。
      const entry = await resolveWorkEntry({ courseId, classId, personId, kid: kidNum, session });
      if (entry.ok) {
        const ki = argv.indexOf('--kid');
        if (ki >= 0) argv.splice(ki, 2);
        const ri = argv.indexOf('--resolve');
        if (ri >= 0) argv.splice(ri, 1);
        argv.push('--url', entry.url);
        return cmdQuiz();
      }
      log(`没有 workid 签名入口（${entry.reason}），退回 cards 页 iframe 路径。`);

      const r = await quizByKid({ courseId, classId, personId, kid: kidNum, session });
      if (!r.ok) {
        log('✗ ' + r.reason);
        log('（签名入口已在前面试过：' + entry.reason + '）');
        return 1;
      }
      // ---- --md：输出带 ![]() 的 markdown，让能读图的宿主一次看到全部题面 ----
      //
      // 为什么需要：纯 JSON 里只有截图**路径**，宿主得自己再读 N 次文件。
      // markdown 内嵌图之后，读图能力强的客户端一次调用就能看到全部 20 题。
      // 不能读图的客户端无视图片、仍能用下面的 JSON 与 HELP.json。
      if (has('md')) {
        const md = [];
        md.push(`# 作业题目 · kid=${kidNum}`);
        md.push('');
        md.push(`共 ${r.questions.length} 题，截图目录 \`${r.shotDir}\``);
        md.push('');
        md.push('把答案写成：`' + path.join(r.shotDir, 'ANSWERS.json') + '`');
        md.push('');
        md.push('```json');
        // 每题一行，不然 20 题会把 markdown 撑爆（第一版试过，100 行全是空壳）
        md.push('{');
        md.push('  "by": "your-client",');
        md.push('  "answers": [');
        md.push(r.questions.map((q) => `    { "no": ${q.no}, "letters": ["?"] }`).join(',\n'));
        md.push('  ]');
        md.push('}');
        md.push('```');
        md.push('');
        for (const q of r.questions) {
          const tag = q.qtype ? '多选' : '单选';
          md.push(`## 第 ${q.no} 题（${tag}，选项 ${q.letters.join('/')}，qid=${q.qid}）`);
          md.push('');
          if (q.screenshot) {
            // 用正斜杠的相对路径，markdown 渲染更稳（Windows 反斜杠在部分渲染器里会断）
            const rel = path.relative(process.cwd(), q.screenshot).split(path.sep).join('/');
            md.push(`![第 ${q.no} 题](${rel})`);
          } else {
            md.push('_（这一题截图失败，需自己打开页面看）_');
          }
          md.push('');
        }
        log(md.join('\n'));
        log('');
        log('下一步：把上面的答案 JSON 写进 ' + path.join(r.shotDir, 'ANSWERS.json') + '，然后');
        log(`  cxa quiz --cid ${courseId} --clz ${classId} --kid ${kidNum} --answers <那个文件> --save-only`);
        return 0;
      }

      log('');
      log(`共 ${r.questions.length} 题（num=${r.num}）`);
      log('');
      for (const q of r.questions) {
        const tag = q.qtype ? '多选' : '单选';
        log(`  第 ${q.no} 题  qid=${q.qid}  ${tag}  选项 ${q.letters.join('/')}  ${q.screenshot ? '截图 ' + q.screenshot : ''}`);
      }
      log('');
      log('json:');
      log(JSON.stringify({ ok: true, num: r.num, jobid: r.jobid, shotDir: r.shotDir, questions: r.questions }, null, 2));
      log('');
      log('下一步：把截图交给 AI 答题（加 --md 可一次看到全部题面）。');
      return 0;
    } finally {
      await session.close();
    }
  }

  // ===== 模式 B：--url（独立作业作答页）=====
  const url = arg('url');
  if (!url) {
    // 先用一行 ✖ 说明「缺什么」：既方便人一眼看到，也让 usage.jsonl 能记下原因
    // （没有这行时，`cxa quiz` 只打用法不说明缺参，日志里就是 ok:false + reason 空）
    log('✖ 需要 --url <作业入口URL>（或先 --cid/--clz 走模式 A）');
    log(`作业/测验的取题与提交。

用法：
  cxa quiz --url <作业入口URL> --dump                    取题（截图 + 题号 + 选项字母）
  cxa quiz --url <作业入口URL> --submit '{"1":"A"}' --yes  提交答案

作业入口 URL 从哪来：
  cxa notices --work        # 列出所有作业/考试，每条带「入口:」URL

说明：
  · 题目文字经平台字体混淆，只能看截图。--dump 会把每题截成 PNG 落到配置目录。
  · **cxa 不内置 LLM** —— 答案由调用这个工具的 AI 给出。
  · 提交不可逆，所以 --submit 必须带 --yes；不带时只打印将要提交的内容。
  · 只支持有选项的题（单选/多选）。实践报告、简答这类没选项的会标 answerable:false。`);
    return 1;
  }

  const isSubmit = has('submit');
  const isDump = has('dump') || !isSubmit;

  const session = await ChromeSession.launch({ headless: !has('headed'), cookies: loadCookies() });
  try {
    log(`打开: ${url.slice(0, 120)}`);
    await session.goto(url, 12000);
    const finalUrl = await session.evaluate('location.href');
    const title = await session.evaluate('document.title');
    log(`落点: ${String(finalUrl).slice(0, 120)}`);
    log(`标题: ${title}`);

    // 平台有两种页面：\"作业作答\"（能填）与 \"作业详情\"（只读，可能已截止/已提交）。
    // 两者都有 .TiMu，但详情页没有 ul.Zy_ulTop 选项容器 —— 直接抓会误报题目。
    const isDetail = /详情/.test(String(title));
    if (isDetail) {
      log('');
      log('⚠ 这是「作业详情」页（只读），不是「作业作答」页。');
      log('  常见原因：该作业已截止 / 已提交 / 不允许再修改。');
      log('  在这里取题或提交都不会生效。');
      return 1;
    }

    // ---- 取题 ----
    if (isDump) {
      const raw = await session.evaluate(LIST_QUESTIONS_JS);
      let questions = [];
      try {
        questions = JSON.parse(raw);
      } catch {
        fail('抓题失败：' + String(raw).slice(0, 200));
      }
      if (!Array.isArray(questions) || !questions.length) {
        log('✗ 这个页面没有抓到题目（可能是空页面、已提交、或不是答题页）');
        return 1;
      }

      const workId = (String(finalUrl).match(/workId=(\d+)/) || [])[1] || 'unknown';
      const shotDir = path.join(homeDir(), 'quiz-shots', String(workId));
      fs.mkdirSync(shotDir, { recursive: true });

      const out = [];
      for (const q of questions) {
        // answerable 只看「真的抓到了选项字母」——选项元素不等于可点选（主观题也有 li）
        const rawLetters = Array.isArray(q.options) ? q.options.map((o) => o && o.letter).filter(Boolean) : [];
        const cls = classifyDumpQuestion({ no: q.no, qtype: q.qtype, letters: rawLetters });
        let shotPath = null;
        if (q.rect && q.rect.w > 10 && q.rect.h > 10) {
          try {
            const b64 = await session.screenshot({ clip: q.rect });
            shotPath = path.join(shotDir, 'q' + q.no + '.png');
            fs.writeFileSync(shotPath, Buffer.from(b64, 'base64'));
          } catch (e) {
            log(`  第 ${q.no} 题截图失败：${e.message}`);
          }
        }
        out.push({
          no: cls.no,
          qtype: q.qtype || '',
          kind: cls.kind,
          // 题干文字：主观题尤其需要（截图之外给 AI 一段可读的题面）
          stem: cleanStem(q.stem),
          textUnreliable: q.textUnreliable === true,
          answerable: cls.answerable,
          letters: cls.letters,
          screenshot: shotPath,
        });
      }

      const answerableCount = out.filter((q) => q.answerable).length;
      if (answerableCount === 0) {
        log('');
        log('⚠ 这个作业一题都没有选项。常见于：计算题 / 实践报告 / 简答题。');
        log('  cxa 只负责把题干截清楚（见 screenshot），不代写；题干可发给 AI 求讲解，答案自己写。');
      }
      log('');
      log(`共 ${out.length} 题，其中 ${answerableCount} 题有选项（可点选作答），${out.length - answerableCount} 题是主观题（计算/简答/实践，没有选项）`);
      log('');
      for (const q of out) {
        log(`  第 ${q.no} 题  ${q.answerable ? '选项 ' + q.letters.join('/') : '（无选项）'}  ${q.screenshot ? '截图 ' + q.screenshot : '（无截图）'}`);
      }
      log('');
      log('json:');
      log(JSON.stringify({ ok: true, workId, title, questions: out }, null, 2));
      log('');
      if (answerableCount === 0) {
        log('下一步：这批题都没有选项，cxa 提交不了。');
        log('  做法：把 screenshot 里的题干发给 AI 求讲解/核对思路，答案自己在页面上写。');
      } else {
        log('下一步：把截图发给 AI 答题，然后：');
        log("  cxa quiz --url <同一个URL> --submit '{\"1\":\"A\"}' --yes");
      }
      return 0;
    }

    // ---- 提交 ----
    const rawAns = arg('submit');
    let answers;
    try {
      answers = JSON.parse(rawAns);
    } catch (e) {
      fail('--submit 的值不是合法 JSON：' + e.message);
    }
    const entries = Object.entries(answers);
    if (!entries.length) fail('--submit 传了空对象');

    // 交卷前先本地留底：平台不会替你保答案，崩了就全没了（2026-10-26 #学习通崩了# 有实证）。
    const backupPath = saveQuizBackup({ url: arg('url'), answers });
    log(`· 答案已留底：${backupPath}`);
    log('  （万一提交失败/页面崩了，用同一条命令加 --answers "' + backupPath + '" 重放，不用重想）');


    if (!has('yes')) {
      log('');
      log('将要提交（未提交，因为没带 --yes）：');
      for (const [no, letters] of entries) log(`  第 ${no} 题 → ${letters}`);
      log('');
      log('确认无误后加 --yes 重新执行。**提交不可逆。**');
      return 0;
    }

    let ok = 0;
    let bad = 0;
    for (const [no, letters] of entries) {
      const arr = Array.isArray(letters) ? letters : String(letters).split('');
      const r = await session.evaluate(buildChooseJs(Number(no), arr));
      let parsed = null;
      try {
        parsed = JSON.parse(r);
      } catch {}
      if (parsed && parsed.ok) {
        ok += 1;
        log(`  第 ${no} 题 → ${arr.join('')}  ✓${parsed.stored != null ? '（stored=' + parsed.stored + '）' : ''}`);
      } else {
        bad += 1;
        log(`  第 ${no} 题 → ${arr.join('')}  ✖ ${parsed ? parsed.reason || '点选失败' : '返回非 JSON'}`);
      }
    }

    log('');
    log(`点选：成功 ${ok}，失败 ${bad}`);
    if (bad > 0) {
      log('有题点选失败，已停止，不进入提交步骤（避免交半份）。');
      return 1;
    }

    // 交卷前最后一道门（2026-11-30 加）：没答满不交半份。
    // 同类项目栽过「假提交」：点了提交、界面说已交，其实答案没落库。
    {
      let qsNow = [];
      let ansNow = [];
      try {
        qsNow = JSON.parse(await session.evaluate(LIST_QUESTIONS_JS)) || [];
      } catch {}
      try {
        ansNow = JSON.parse(await session.evaluate(READ_ANSWERS_JS)) || [];
      } catch {}
      const answeredCount = new Set(ansNow.map((a) => a.qid)).size;
      const pre = submitPrecheck({
        totalQuestions: qsNow.length,
        answeredCount,
        wantedCount: entries.length,
      });
      if (!pre.ok) {
        log('');
        log('✗ ' + pre.reason);
        log('已停在这里，**没有点保存、也没有提交**。');
        return 1;
      }
      log(`交卷前核对：${answeredCount}/${qsNow.length} 题已落答案 ✓`);
    }

    // 保存 → 提交 → 确认
    // 2026-11-30 实测：**提交前不要先暂存**。暂存会让页面刷新 token/状态，
    // 之后 toadd + form1submit 发出去的 POST 不被接受（页面停在待完成）。
    // 只有显式 --save-only 才保存；提交路径直接 toadd → submitCheckTimes。
    if (has('save-only')) {
      log('保存…');
      const saved = await session.evaluate(SAVE_QUIZ_JS);
      log('  保存返回: ' + String(saved).slice(0, 160));
      return 0;
    }

    log('提交…');
    // 2026-11-30 实测最稳的路径：**直接调页面自己的两个函数**
    //   toadd([''])           —— 校验答案并弹出「确认提交」框
    //   submitCheckTimes()    —— 真正 form1submit() → POST /work/addStudentWorkNewWeb
    // 点按钮 + 找弹层选择器那套会因为异步渲染与 visibility 判断落空（试过 5 次重试仍落空）。
    const submitted = await session.evaluate(`(function(){
      try {
        if (typeof toadd === 'function') { toadd(['']); } else { return JSON.stringify({ ok:false, reason:'没有 toadd' }); }
      } catch (e) { return JSON.stringify({ ok:false, reason:'toadd 抛错: ' + e.message }); }
      return JSON.stringify({ ok:true, via:'toadd' });
    })()`);
    log('  提交(1/2 toadd): ' + String(submitted).slice(0, 160));

    // 第二步：直接调 submitCheckTimes()（它才真正 form1submit）。
    // 不走「找弹层按钮」是因为弹层异步渲染 + visibility 判断，实测 5 次重试都落空。
    await new Promise((s) => setTimeout(s, 800));
    const confirmed = await session.evaluate(`(function(){
      try {
        if (typeof submitCheckTimes === 'function') { submitCheckTimes(); return JSON.stringify({ ok:true, via:'submitCheckTimes' }); }
        if (typeof form1submit === 'function') { form1submit(); return JSON.stringify({ ok:true, via:'form1submit' }); }
        return JSON.stringify({ ok:false, reason:'页面没有 submitCheckTimes / form1submit' });
      } catch (e) { return JSON.stringify({ ok:false, reason:'提交函数抛错: ' + e.message }); }
    })()`);
    log('  提交(2/2 确认): ' + String(confirmed).slice(0, 160));

    await new Promise((s) => setTimeout(s, 3500));
    // 提交后回读页面：只有「已完成 / 本次成绩」才算真的交上去了。
    const after = String(
      await session.evaluate(
        `JSON.stringify({url: location.href.slice(0, 140), text: (document.body && document.body.innerText || '').replace(/\\s+/g,' ').slice(0, 300)})`,
      ),
    );
    let afterObj = {};
    try { afterObj = JSON.parse(after); } catch {}
    const txt = afterObj.text || '';
    const done = /已完成/.test(txt);
    // 2026-11-30 实测：有的作业设了及格线，提交成功但分不够时页面写「未达到及格线，请重做」。
    // 这不是提交失败——POST 已发出、答案已落，别再按链路 bug 去查（曾为此白查四轮）。
    const belowPass = /未达到及格线|未及格/.test(txt);
    log('');
    log(`回读页面: ${done ? '✓ 已完成' : belowPass ? '△ 提交成功但未达及格线' : '✗ 仍是未完成'}`);
    if (txt) log('  ' + txt.slice(0, 160));
    if (belowPass) {
      log('  平台原文：未达到及格线，请重做 —— 提交是成功的，**分数不够**。');
      log('  下一步：换更准的答案重做；题面有字体混淆时先用更高分辨率裁图再 OCR。');
    }
    const score = txt.match(/本次成绩[：:]\s*([\d.]+)/);
    if (score) log(`  本次成绩: ${score[1]}`);
    if (!done && !belowPass) {
      log('');
      log('⚠ 提交动作已发出，但页面没显示「已完成」——**不要当成交上了**。');
      log('  核对：cxa notices --work，或重新打开该作业看状态。');
    }
    return done ? 0 : 1;
  } finally {
    await session.close();
  }
}

/** 今日聚合：调用 api 层 fetchToday（CLI/MCP 共用），再打印（文本/--json 两态）。 */
async function cmdToday() {
  const out = await fetchToday({
    courseId: num('cid'),
    classId: num('clz'),
    personId: num('cpi'),
    withInbox: has('inbox'),
  });
  // fetchToday 在「认证类失败」时会返回 {ok:false, reason}——不能继续打印「今天没课」
  if (out.ok === false) {
    log('✖ ' + out.reason);
    for (const w of out.warnings || []) log('  · ' + w);
    return 1;
  }
  // --urgent：把「只剩几小时」算出来（怕漏交才是学生真痛点，光列作业名不够）。
  // 截止时间只有作业页有（通知里没有），所以要按课程开一次浏览器去取；
  // 只对**今天待办里出现过的课**取，避免为 54 门课各开一次。
  if (has('urgent')) {
    try {
      out.urgent = await collectUrgent(out, { headed: has('headed'), personId: num('cpi') });
    } catch (e) {
      out.warnings.push('快到期计算失败：' + e.message);
      out.urgent = [];
    }
  }

  if (has('json')) {
    log(JSON.stringify(out));
    return 0;
  }
  log(`📅 ${out.date}（${out.weekday}）`);
  log('');
  if (out.lessons.length) {
    log('今天有课：');
    for (const l of out.lessons) log(`  ${l.start}-${l.end}  ${l.name}  ${l.location}`);
  } else {
    log('今天没课');
  }
  log('');

  // 签到提醒（零额外请求）：课表已经在手，用同一套窗口算法算「现在值不值得去查签到」。
  // 为什么不直接在 today 里开浏览器查：那要多 10 秒，而 today 是「一屏看今天」，
  // 大多数时候根本没有签到；真要查时再跑 cxa signin（它才是会开浏览器的那条）。
  if (out.lessons.length) {
    const sb = Number(arg('before') || 15);
    const sa = Number(arg('after') || 15);
    const wins = signinWindows(out.lessons, { before: sb, after: sa });
    const nowD = new Date();
    const nowMin = nowD.getHours() * 60 + nowD.getMinutes();
    const st = windowState(wins, nowMin);
    out.signin = { windows: wins.length, ...st };
    if (st.inWindow) {
      // 连排的两节课同名，不去重会显示「习近平… / 习近平…」
      const who = [...new Set((st.current.names || []).filter(Boolean))].slice(0, 2).join(' / ');
      log(
        '🎯 现在可能是签到窗口（' +
          st.current.start +
          '-' +
          st.current.end +
          (who ? '，' + who : '') +
          '）→ 查一次：cxa signin --cid <id> --clz <id>',
      );
    } else if (st.next && st.minutesUntilNext <= 30) {
      log('⏳ ' + st.minutesUntilNext + ' 分钟后进入签到窗口（' + st.next.start + '）');
    } else if (st.next) {
      log('· 下一个签到窗口 ' + st.next.start + '（' + st.minutesUntilNext + ' 分钟后）');
    } else if (wins.length) {
      log('· 今天的签到窗口都过完了（老师临时发的那种不在推断内）');
    }
  }
  log('');
  if (out.exams.length) {
    log('最近考试：');
    for (const e of out.exams) {
      const when = e.days === 0 ? '今天' : e.days > 0 ? `还有 ${e.days} 天` : `${-e.days} 天前`;
      log(`  ${e.start}  ${e.name}  （${when}）`);
    }
    if ((out.examTotal || 0) > out.exams.length) {
      log(`  …还有 ${out.examTotal - out.exams.length} 场未显示（cxa exams 看全量）`);
    }
    log('');
  }
  if (out.work.length) {
    log('待办 / 作业：');
    for (const w of out.work) log(`  [${w.course || '课程' + (w.courseId || '?')}] ${w.title}`);
    if ((out.workTotal || 0) > out.work.length) {
      log(`  …还有 ${out.workTotal - out.work.length} 条未显示（cxa work --all 看全量）`);
    }
    log('');
  }
  if (out.urgent) {
    log('');
    if (!out.urgent.length) {
      log('⏰ 快到期：没有「待做」且有截止时间的作业');
    } else {
      log('⏰ 快到期（只列「待做」，按截止时间排序）');
      for (const u of out.urgent) {
        const tag =
          u.hoursLeft < 0
            ? `✗ 已逾期 ${Math.abs(u.hoursLeft).toFixed(1)} 小时`
            : u.hoursLeft <= 24
              ? `⚠ 还剩 ${u.hoursLeft.toFixed(1)} 小时`
              : `还剩 ${(u.hoursLeft / 24).toFixed(1)} 天`;
        log(`  ${tag}  ${u.course} · ${u.title}  截止 ${u.endAt}${dueSuffix(u.endAt)}`);
      }
      const soon = out.urgent.filter((u) => u.hoursLeft >= 0 && u.hoursLeft <= 24).length;
      const over = out.urgent.filter((u) => u.hoursLeft < 0).length;
      log(`  合计 ${out.urgent.length} 条：${soon} 条 24 小时内 · ${over} 条已逾期`);
    }
  }
  if (out.signin) {
    log(
      out.signin.ongoing
        ? `⚠ 签到：有 ${out.signin.ongoing} 个进行中活动，尽快处理`
        : `签到：无进行中（已结束 ${out.signin.finished} 条）`,
    );
  }
  if (out.inbox) {
    log(`最近站内信：${out.inbox.total} 条${out.inbox.hasMore ? '（页面还有更多）' : ''}`);
    for (const m of out.inbox.items) log(`  ${m.time}  [${m.from}] ${m.title}`);
    log('（cxa inbox 看全部；只读，不代发）');
  }
  if (out.warnings.length) {
    log('');
    for (const w of out.warnings) log(`⚠ ${w}`);
  }
  return 0;
}

/**
 * 算「还剩几小时」：只对今天待办里出现过的课去取作业页（截止时间只有作业页有）。
 * 只收「待做/未交/进行中」——「待批阅」表示已交、等老师批，不该算进逾期提醒。
 */
async function collectUrgent(today, { headed = false, personId } = {}) {
  const ids = [...new Set((today.work || []).map((w) => w.courseId).filter(Boolean))];
  if (!ids.length) return [];
  const { courses } = await listCourses({ cookies: loadCookies() });
  const byId = new Map((courses || []).map((c) => [String(c.courseId), c]));
  const session = await ChromeSession.launch({ headless: !headed, cookies: loadCookies() });
  const out = [];
  try {
    for (const id of ids) {
      const c = byId.get(String(id));
      if (!c) continue;
      const r = await fetchWorkList(session, {
        courseId: c.courseId,
        // listCourses 给的键是 classId，没有 clazzId；写错过一次 → URL 里 clazzid=undefined，
        // 课程首页打不开作业入口，4 门课全部报「data 不含 getAllWork」（本次实测踩到）
        classId: c.clazzId || c.classId,
        personId: personId || c.personId || c.cpi,
      });
      if (!r.ok) {
        // 读失败要显形，不能静默当成「没有待做」
        today.warnings.push(`${c.name} 作业读取失败：${r.reason || '未知原因'}`);
        continue;
      }
      // 过滤/排序用纯函数（可单测），cli 只负责取数据
      out.push(...rankUrgent(r.works, Date.now(), c.name));
    }
  } finally {
    await session.close();
  }
  out.sort((a, b) => a.hoursLeft - b.hoursLeft);
  return out;
}

/**
 * 跨课进度一屏：每门课取「已完成任务点 x/y」，汇总成一张表。
 * 慢：每门课要开一次课程章节页（实测 waitMs=2000 够用，约 2-4 秒/门），
 * 所以默认只扫前 --limit 门（默认 20），要全量用 --all。
 */
/**
 * `cxa agent`：把客户端（exe）现在什么状态读给 AI 看。
 * 三个来源：本机 8799 接口（最新）→ launcher-status.json（次之）→ 都没有就说明「读不到」。
 */
async function cmdAgent() {
  const localApp = process.env.LOCALAPPDATA || '';
  // 数据目录的**唯一真源**是 src/launcher-paths.mjs（0.23.0 起从 cxstudy 改为 cxstudy-assistant，
  // 因为旧目录正好是官方「学习通」桌面客户端的数据目录）。
  // 旧目录仍要探测：升级前装的客户端还写在那里，不认它 = 还没重装的用户「离线模式突然失效」，
  // 而他们恰恰是最需要 `cxa agent` 告诉他怎么办的人。
  const dirs = [
    launcherDataDir(),
    path.join(localApp, 'cxstudy'),
    path.join(homeDir()),
  ];
  const port = Number(arg('port') || DEFAULT_PORT);
  let info = null;
  for (const dir of dirs) {
    info = await launcherInfo({ dir, port });
    if (info.ok) break;
  }
  if (!info) info = await launcherInfo({ port });
  // 告诉 AI 与用户「数据在哪」——它不会自己猜，也不会去翻 %LOCALAPPDATA%
  if (info) {
    info.dataDir = launcherDataDir();
    info.dataDirLegacy = path.join(localApp, 'cxstudy');
    // 客户端与引擎是两个独立产物，各自有版本号：升级 CLI 但没重装客户端时，
    // 表现成「你说有这个功能，我这没有」。这里把差异显形，别让用户自己猜。
    try {
      const pkgVersion = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
      info.engineVersion = pkgVersion;
      info.versionDrift = versionDrift(info.version, pkgVersion);
    } catch {
      // 读不到 package.json 就跳过比较，不影响 agent 本身
    }
  }
  if (has('json')) {
    log(JSON.stringify(info, null, 2));
    return info.ok ? 0 : 1;
  }
  if (!info.ok) {
    log('✖ ' + info.reason);
    log('  客户端开着的话应有 http://127.0.0.1:' + port + '/status；老版本没有这个接口，升级即可。');
    return 1;
  }
  log(`客户端：${info.name || info.app} ${info.version || '?'}（${info.source === 'http' ? '在线接口' : '状态文件'}）`);
  // 版本不一致要说出来：这一类「用户以为是一套东西、其实是两个产物」的困惑最难自查
  if (info.versionDrift && info.versionDrift.state !== 'same' && info.versionDrift.hint) {
    log(`  ⚠ ${info.versionDrift.hint}`);
  }
  if (info.pid) log(`  pid ${info.pid} · 机器 ${info.machine || '?'}`);
  if (info.updatedAt) {
    const age = info.ageMs == null ? '?' : Math.round(info.ageMs / 1000) + ' 秒前';
    log(`  最近刷新：${info.updatedAt}（${age}）${info.stale ? ' ⚠ 超 2 分钟没刷新，可能已退出' : ''}`);
  }
  if (info.probedPort) log(`  接口端口：${info.probedPort}（8799 被占时会顺延，已自动探测）`);
  if (info.loginMode) log(`  登录方式：${info.loginMode === 'pwd' ? '账号密码' : '扫码'}`);
  if (info.eventsPath) {
    log(`  回传：${info.pushEnabled ? '推送已开 · ' + (info.pushHost || '?') : '只写本地事件'}（${info.eventsPath}）`);
    log('        要接自己的通道，AI 直接跑：cxa push set <http(s)://地址>（地址只存本机，不进报告）');
  }
  if (info.config) {
    const c = info.config;
    log(`  已选课：${c.cid || '（未选）'}${c.mute ? ' · 静音' : ''}${c.headed ? ' · 显示窗口' : ''}`);
  }
  const w = info.watch;
  if (w) {
    log(`  播放：${w.status || '?'} · ${w.progress ? w.progress.done + '/' + w.progress.total : '—'}${w.current ? ' · 当前 ' + w.current : ''}`);
  } else {
    log('  播放：没有进行中的任务');
  }
  if (has('log')) {
    const text = await readHttpLog({ port });
    log('');
    log('--- 客户端日志（尾 20 行）---');
    log(text.trim().split(/\r?\n/).slice(-20).join('\n') || '（读不到日志：客户端没开或版本太老）');
  }
  return 0;
}

/**
 * cxa notes —— 读「笔记」动态页（只读）。
 * 走浏览器：个人空间左侧导航点「笔记」只换 iframe，而且只认真实鼠标事件。
 */
/**
 * cxa mcp-config —— 把「接进你的 AI」从手抄路径变成一条命令。
 *
 * 不编各家的私有字段名：只产出两种形状 —— `mcpServers`（Claude/Cursor/VS Code）
 * 或通用 `stdio` 描述符（WorkBuddy/千问/任意客户端）。见 src/mcp-config.mjs 顶部说明。
 */
/**
 * `cxa ai-card` —— 打印一段**可以直接粘进任何 AI 聊天框**的中文。
 *
 * 为什么做成命令而不是只写文档：文案里要带**真实的本机路径与版本**，
 * 手写文档会随安装位置漂移（这正是本项目反复踩的「文档数字漂移」）。
 */
async function cmdAiCard() {
  const { buildAiCard } = await import('./ai-card.mjs');
  const root = fileURLToPath(new URL('..', import.meta.url)).replace(/[\\/]+$/, '');
  const card = buildAiCard({ root });
  if (has('json')) {
    log(JSON.stringify({ ok: true, text: card.text }, null, 2));
    return 0;
  }
  log(card.text);
  log('');
  log('—— 把上面整段复制，粘进你在用的 AI（豆包 / 千问 / WorkBuddy / Claude / Cursor…）发送即可。');
  return 0;
}

async function cmdMcpConfig() {
  const opts = { serverPath: arg('server') };
  const clientId = arg('client');

  // generic 那一档带上「一段话」：不会配 MCP 的人拿这段话就能用（与 `cxa ai-card` 同源）。
  // 只加 generic（和显式 --with-card）：结构化客户端不认这个字段，塞进去会让配置变脏。
  if (clientId === 'generic' || has('with-card')) {
    const { buildAiCard } = await import('./ai-card.mjs');
    const root = fileURLToPath(new URL('..', import.meta.url)).replace(/[\\/]+$/, '');
    opts.cardText = buildAiCard({ root }).text;
  }

  if (has('all') || !clientId) {
    const all = buildAll(opts);
    const ok = all.every((c) => c.ok);
    if (has('json')) {
      log(JSON.stringify(all, null, 2));
      return ok ? 0 : 1;
    }
    log('可接入的客户端（✓ = 在当前安装位置能生成配置）');
    for (const c of all) {
      log(`  ${c.ok ? '✓' : '✗'} ${String(c.id).padEnd(15)} ${c.ok ? c.note : c.reason}`);
    }
    log('\n生成配置：cxa mcp-config --client <id> [--json]');
    return ok ? 0 : 1;
  }
  try {
    const r = buildMcpConfig(clientId, opts);
    if (has('json')) {
      log(JSON.stringify(r.config, null, 2));
    } else {
      log(`# ${r.client.label}`);
      log(r.note);
      log('');
      log(JSON.stringify(r.config, null, 2));
    }
    return 0;
  } catch (e) {
    log(`✗ ${e.message}`);
    return 1;
  }
}

/**
 * cxa assets —— 用户 AI 的资产库（学分表 / 绩点公式 / 学校字段差异）。
 *
 * 这一层是**用户的**，不是项目的：我们不产学分表、不产绩点公式，只提供一个
 * 「存得住、读得回、能审来源」的位置。空库是合法状态，不是错误。
 */
async function cmdAssets() {
  const sub = argv[1] || 'list';
  const slug = arg('slug');

  if (sub === 'list') {
    const { items, broken } = listAssets();
    if (has('json')) {
      log(JSON.stringify({ dir: assetsDir(), items, broken }, null, 2));
      return broken.length ? 1 : 0;
    }
    log(`资产目录：${assetsDir()}`);
    if (!items.length) log('（空。这是合法状态 —— 你或你的 AI 还没往里存东西）');
    for (const a of items) {
      log(
        `  ${a.slug}  [${a.kind}] ${a.title}  (${a.source}/${a.confidence}` +
          `${a.updatedAt ? ' · ' + a.updatedAt.slice(0, 10) : ''})`,
      );
    }
    for (const b of broken) log(`  ✗ ${b.file}：${b.reason}`);
    return broken.length ? 1 : 0;
  }

  if (sub === 'get') {
    if (!slug) {
      log('用法：cxa assets get --slug <名>');
      return 1;
    }
    const r = getAsset(slug);
    if (!r.ok) {
      // 三态分开报：不存在 / 坏了，处置完全不同
      log(r.reason === 'not-found' ? `✗ 没有这条资产：${slug}` : `✗ ${r.reason}`);
      return 1;
    }
    if (has('json')) log(JSON.stringify(r.asset, null, 2));
    else log(r.asset.body);
    return 0;
  }

  if (sub === 'set') {
    if (!slug) {
      log('用法：cxa assets set --slug <名> --file <内容文件> [--title <标题>] [--kind <类>]');
      return 1;
    }
    const file = arg('file');
    if (!file) {
      log('✗ 需要 --file <路径>：资产内容从这个文件读（避免命令行转义把中文搞坏）');
      return 1;
    }
    if (!fs.existsSync(file)) {
      log(`✗ 文件不存在：${file}`);
      return 1;
    }
    const r = setAsset({
      slug,
      title: arg('title') || slug,
      kind: arg('kind') || 'note',
      body: fs.readFileSync(file, 'utf8'),
      source: arg('source') || 'ai',
      confidence: arg('confidence') || 'stated',
    });
    if (!r.ok) {
      log(`✗ ${r.reason}`);
      return 1;
    }
    log(`✓ 已写入 ${r.path}`);
    log(`  类别 ${r.asset.kind} · 来源 ${r.asset.source}/${r.asset.confidence}`);
    return 0;
  }

  if (sub === 'rm') {
    if (!slug) {
      log('用法：cxa assets rm --slug <名>');
      return 1;
    }
    const r = removeAsset(slug);
    if (!r.ok) {
      log(`✗ ${r.reason}`);
      return 1;
    }
    log(r.removed ? `✓ 已删除 ${slug}` : `（${slug} 本来就不存在）`);
    return 0;
  }

  log(`不认识的子命令 "${sub}"。可用：list / get / set / rm`);
  log(`资产类别：${ASSET_KINDS.join(' / ')}`);
  return 1;
}

async function cmdNotes() {
  const { ChromeSession } = await import('./browser/cdp.mjs');
  const { loadCookies } = await import('./auth/cookies.mjs');
  const limit = num('limit') || 20;

  let session;
  try {
    session = await ChromeSession.launch({ headless: !has('headed'), cookies: loadCookies() });
    const r = await fetchNotesFeed(session);
    if (!r.ok) {
      log('✖ 没读到笔记：' + r.reason);
      if (has('json')) log(JSON.stringify(r, null, 2));
      return 1;
    }
    const notes = r.notes.slice(0, limit);
    if (has('json')) {
      log(JSON.stringify({ ok: true, total: r.total, sourceUrl: r.sourceUrl, notes }, null, 2));
      return 0;
    }
    log(`笔记：${r.total} 条（来源 ${r.sourceUrl || '动态页'}）`);
    for (const n of notes) {
      const when = n.createdAt ? n.createdAt.slice(0, 10) : '日期未知';
      log(`  · ${when}  [${n.notebook || '未分组'}]  ${n.title || '(无标题)'}`);
      if (n.excerpt) log(`      ${n.excerpt.slice(0, 80)}`);
    }
    log(`  （只读；写笔记请到网页端。${r.total > notes.length ? `还有 ${r.total - notes.length} 条未显示，加 --limit` : ''}）`);
    return 0;
  } catch (e) {
    log('✖ 读笔记失败：' + (e && e.message ? e.message : e));
    return 1;
  } finally {
    if (session) await session.close().catch(() => {});
  }
}

async function cmdPush() {
  const sub = argv[1] || 'status';
  let r;
  if (sub === 'status') r = await pushStatus();
  else if (sub === 'set') {
    const u = argv[2] || arg('url') || '';
    if (!u) {
      log('用法：cxa push set <http(s)://地址>   （地址会存本机 launcher.json，不进报告）');
      return 1;
    }
    r = await setPushUrl(u);
  } else if (sub === 'off' || sub === 'clear') r = await clearPushUrl();
  else if (sub === 'test') r = await testPush();
  else {
    log('用法：cxa push status | set <url> | off | test');
    return 1;
  }

  if (has('json')) {
    log(JSON.stringify(r, null, 2));
    return r.ok ? 0 : 1;
  }
  if (!r.ok) {
    log('✖ ' + (r.error || '操作失败'));
    return 1;
  }
  if (sub === 'test') {
    log(`✓ 已让客户端发一条测试事件（${r.source === 'client' ? '客户端在线' : '?'}）`);
    log(`  看接收端有没有收到；本地事件：${r.eventsPath || launcherDataDir() + '\\launcher-events.jsonl'}`);
    return 0;
  }
  log(`${r.pushEnabled ? '● 推送已开' : '○ 推送已关（只写本地事件）'}`);
  if (r.pushHost) log(`  接收主机：${r.pushHost}（完整地址只在本机配置里，不回显）`);
  log(`  事件文件：${r.eventsPath || launcherDataDir() + '\\launcher-events.jsonl'}`);
  log(`  生效方式：${r.source === 'client' ? '客户端在线，已立即生效' : '客户端没开，下次启动生效'}`);
  if (r.warning) log('  ⚠ ' + r.warning);
  if (r.note) log('  · ' + r.note);
  return 0;
}


async function cmdDash() {
  const all = has('all');
  const limit = Math.max(1, Number(arg('limit') || 20));
  const waitMs = Math.max(1000, Number(arg('wait') || 2000));
  const { courses } = await listCourses({ cookies: loadCookies() });
  if (!courses.length) fail('课程列表是空的：先 cxa auth status 看登录态');
  const targets = all ? courses : courses.slice(0, limit);

  const session = await ChromeSession.launch({ headless: !has('headed'), cookies: loadCookies() });
  const rows = [];
  try {
    let i = 0;
    for (const c of targets) {
      i += 1;
      if (!has('json')) log(`  扫描 ${i}/${targets.length}：${c.name} …`);
      try {
        const r = await listChapters(session, {
          courseId: c.courseId,
          classId: c.clazzId || c.classId,
          personId: c.personId || c.cpi || num('cpi'),
          waitMs,
        });
        rows.push({
          courseId: c.courseId,
          name: c.name,
          done: r.progress ? r.progress.done : null,
          total: r.progress ? r.progress.total : null,
          // 读不到要带原因，不能变成 0/0 冒充「已完成」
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

  if (has('json')) {
    log(JSON.stringify({ scanned: targets.length, totalCourses: courses.length, summary, courses: sorted }));
    return 0;
  }

  log('');
  log(`课程完成度（扫了 ${targets.length} / 共 ${courses.length} 门${all ? '，全量' : `，--all 扫全部`}）`);
  for (const r of sorted) {
    if (r.remaining === null) {
      log(`  ?        ${String(r.name).padEnd(20)} 读不到：${r.error}`);
      continue;
    }
    if (r.total === 0) {
      log(`  —        ${String(r.name).padEnd(20)} 没有任务点（0/0）`);
      continue;
    }
    const pct = r.total ? Math.round((r.done / r.total) * 100) : null;
    const mark = r.total > 0 && r.remaining === 0 ? ' ✓' : '';
    const bar = `${r.done}/${r.total}`.padEnd(10) + `${String(pct).padStart(3)}%`;
    log(`  剩余 ${String(r.remaining).padStart(4)}  ${String(r.name).padEnd(20)} ${bar}${mark}`);
  }
  log('');
  log(
    `合计：已过 ${summary.done} / ${summary.total} 任务点（${summary.pct ?? '—'}%）` +
      ` · ${summary.finished} 门全部完成 · ${summary.empty} 门没有任务点 · ${summary.unknown} 门读不到`,
  );
  if (summary.unknown) log('  （读不到不等于完成：见上面标的「读不到」及原因）');
  return 0;
}

/**
 * 错题本（本地 JSONL）：add / list / due / review / stats / import
 * 不假装能自动抓全量对错 —— 学习通作业页只给总分，不给逐题对错。
 */
async function cmdWrongs() {
  const {
    addWrong, readWrongs, foldWrongs, dueWrongs, wrongStats, reviewWrong, BOX_DAYS,
  } = await import('./api/wrongs.mjs');
  const file = path.join(homeDir(), 'wrongs.jsonl');
  const action = (process.argv[3] || 'due').toLowerCase();
  const loaded = readWrongs(file);
  const records = foldWrongs(loaded.records);
  if (loaded.badLines) log(`⚠ 有 ${loaded.badLines} 行解析不了（已跳过，不影响其余）`);

  if (action === 'add') {
    const q = arg('q') || arg('question');
    if (!q) fail('需要 --q <题干>（可选 --course / --right / --mine / --note / --tag）');
    const r = addWrong(file, {
      course: arg('course') || '',
      q,
      right: arg('right') || '',
      mine: arg('mine') || '',
      note: arg('note') || '',
      tags: arg('tag') ? String(arg('tag')).split(',') : [],
    });
    if (!r.ok) fail(r.reason);
    if (!r.added) {
      log(`· 已经有这条（key=${r.key}），没重复记。改判请用 cxa wrongs review --key ${r.key}`);
      return 0;
    }
    log(`✓ 记下 1 条（key=${r.key}）· 首次复习：${new Date(r.record.dueAt).toLocaleDateString()}`);
    return 0;
  }

  if (action === 'list') {
    const course = arg('course');
    const rows = course ? records.filter((r) => String(r.course).includes(course)) : records;
    if (has('json')) {
      log(JSON.stringify({ total: rows.length, wrongs: rows }));
      return 0;
    }
    if (!rows.length) {
      log('错题本是空的。加一条：cxa wrongs add --course <课> --q "<题干>" --right A --mine B');
      return 0;
    }
    for (const r of rows) {
      const when = r.dueAt ? new Date(r.dueAt).toLocaleDateString() : '—';
      log(`[${r.key}] ${r.course || '(未标课程)'} · ${r.q}`);
      if (r.right || r.mine) log(`        正确答案 ${r.right || '?'} · 我选的 ${r.mine || '?'}${r.note ? ' · ' + r.note : ''}`);
      log(`        盒 ${r.box ?? 0} · 下次 ${when} · 已复习 ${r.reviewCount || 0} 次`);
    }
    return 0;
  }

  if (action === 'due') {
    const { due } = dueWrongs(records);
    if (has('json')) {
      log(JSON.stringify({ due: due.length, wrongs: due }));
      return 0;
    }
    if (!due.length) {
      log(`今天没有到期的错题（共 ${records.length} 条）。cxa wrongs stats 看分布`);
      return 0;
    }
    log(`今天该看 ${due.length} 道：`);
    for (const r of due) log(`  [${r.key}] ${r.course || ''} · ${r.q}`);
    log('');
    log('看完一道记结果：cxa wrongs review --key <key> --correct / --wrong');
    return 0;
  }

  if (action === 'review') {
    const key = arg('key');
    if (!key) fail('需要 --key <key>（cxa wrongs due / list 里方括号中那串）');
    if (!has('correct') && !has('wrong')) fail('要说结果：--correct（记住了）或 --wrong（又错了）');
    const r = reviewWrong(file, key, has('correct'));
    if (!r.ok) fail(r.reason);
    const d = BOX_DAYS[r.record.box];
    log(`✓ 已记：${has('correct') ? '答对' : '答错'} → 盒 ${r.record.box}，${d} 天后再看`);
    return 0;
  }

  if (action === 'stats') {
    const s = wrongStats(records);
    if (has('json')) {
      log(JSON.stringify(s));
      return 0;
    }
    log(`错题 ${s.total} 条 · 今天到期 ${s.due} 条 · 复习过 ${s.reviewed} 条`);
    for (const c of s.courses) log(`  ${String(c.course).padEnd(20)} 共 ${c.total} · 到期 ${c.due} · 连错 ${c.wrongStreak}`);
    return 0;
  }

  if (action === 'import') {
    const f = arg('file');
    if (!f) fail('需要 --file <json>（数组，每项 {course,q,right,mine,note}）');
    const arr = JSON.parse(fs.readFileSync(f, 'utf8'));
    if (!Array.isArray(arr)) fail('文件里必须是数组');
    let added = 0;
    let dup = 0;
    for (const item of arr) {
      const r = addWrong(file, item);
      if (r.ok && r.added) added += 1;
      else if (r.ok) dup += 1;
      else log(`⚠ 跳过一条：${r.reason}`);
    }
    log(`✓ 导入完成：新增 ${added} 条，已存在 ${dup} 条`);
    return 0;
  }

  log(`错题本用法：
  cxa wrongs add --course <课> --q "<题干>" [--right A] [--mine B] [--note 错因]   （--q 也可写 --question）
  cxa wrongs due                     今天该看哪些（Leitner：1/3/7/15/30 天）
  cxa wrongs list [--course <课>] [--json]
  cxa wrongs review --key <key> --correct|--wrong
  cxa wrongs stats [--json]
  cxa wrongs import --file <json>`);
  return 0;
}

/** 作业列表（只读）：状态/分数/开始截止时间。不代做作业。 */
/** 截止时间后面那截「（还剩 3 小时）」；没有截止时间就不加，保持原样。 */
function dueSuffix(endAt) {
  const d = formatDue(endAt);
  return d ? `（${d}）` : '';
}

async function cmdWork() {
  // --all：跨课汇总（优先挑「通知里带作业」的课，省得遍历 54 门）
  if (has('all')) {
    const limit = Math.max(1, Number(arg('limit') || 5));
    const { courses } = await listCourses({ cookies: loadCookies() });
    let targets = courses;
    try {
      const { notices } = await fetchAllNotices(request, { maxPages: 2 });
      const ids = [...new Set(pickWorkItems(notices || []).map((w) => w.courseId).filter(Boolean))];
      const byId = new Map(courses.map((c) => [String(c.courseId), c]));
      const picked = ids.map((id) => byId.get(String(id))).filter(Boolean);
      if (picked.length) targets = picked;
    } catch {
      /* 通知失败就退回全部课程 */
    }
    targets = targets.slice(0, limit);
    log(`遍历 ${targets.length} 门课（每门约 10-30 秒）…`);
    const session = await ChromeSession.launch({ headless: true, cookies: loadCookies() });
    const summary = [];
    try {
      for (const c of targets) {
        const r = await fetchWorkList(session, {
          courseId: c.courseId,
          classId: c.classId,
          personId: c.personId,
        });
        summary.push(
          r.ok
            ? { course: c.name, courseId: c.courseId, works: r.works }
            : { course: c.name, courseId: c.courseId, error: r.reason },
        );
      }
    } finally {
      await session.close();
    }
    if (has('ics')) {
      const dir = arg('ics');
      const all = summary
        .filter((s) => s.works)
        .flatMap((s) => s.works.map((w) => ({ ...w, course: s.course })));
      const target = path.join(dir, 'all-work-deadlines.ics');
      fs.writeFileSync(target, workToICS(all, { name: '全部作业截止' }), 'utf8');
      log(`已写出 ${target}（${all.length} 条作业，跨 ${summary.length} 门课）`);
      return 0;
    }
    if (has('json')) {
      log(JSON.stringify({ ok: true, courses: summary }));
      return 0;
    }
    for (const s of summary) {
      if (s.error) {
        log(`\n【${s.course}】读取失败：${s.error}`);
        continue;
      }
      const todo = s.works.filter((w) => w.status === '待做' || w.status === '待批阅');
      // --due：只留「N 小时内到期且没过期」。用纯函数 isDueSoon 判，不在这里自己算时间。
      const dueHours = Number(arg('hours') || 24);
      const dueFilter = (w) => isDueSoon(w.endAt, Date.now(), dueHours);
      const shown = has('due') ? todo.filter(dueFilter) : todo;
      if (has('due') && !shown.length) {
        log(`\n【${s.course}】${dueHours} 小时内没有到期的作业`);
        continue;
      }
      // 「待批阅」是已提交、老师待批改——学生不用动，不能和「待做」混成一个数
      const doCount = s.works.filter((w) => w.status === '待做').length;
      const reviewCount = s.works.filter((w) => w.status === '待批阅').length;
      log(`\n【${s.course}】共 ${s.works.length} 条 · 待做 ${doCount} · 待批阅 ${reviewCount}`);
      for (const w of shown) log(`  [${w.status}] ${w.title} · 截止 ${w.endAt}${dueSuffix(w.endAt)}`);
    }
    return 0;
  }
  const rc = await resolveCourseArg();
  if (!rc.ok) fail(rc.reason);
  const courseId = rc.course.courseId;
  const classId = rc.course.clazzId;
  const personId = rc.course.cpi || num('cpi');

  const session = await ChromeSession.launch({ headless: !has('headed'), cookies: loadCookies() });
  try {
    const r = await fetchWorkList(session, { courseId, classId, personId });
    if (!r.ok) {
      log('✖ ' + r.reason);
      if (r.text) log('页面开头: ' + String(r.text).slice(0, 200));
      return 1;
    }
    if (has('json')) {
      log(JSON.stringify(r));
      return 0;
    }
    if (has('ics')) {
      const dir = arg('ics');
      const target = path.join(dir, 'work-deadlines.ics');
      fs.writeFileSync(target, workToICS(r.works, { name: rc.course.name || '作业截止' }), 'utf8');
      log(`已写出 ${target}`);
      log('（手机日历导入后，每条截止前 24 小时提醒）');
      return 0;
    }
    // --due：只留「N 小时内到期且没过期」。判据用纯函数 isDueSoon，不在这里自己算时间。
    const dueHours = Number(arg('hours') || 24);
    const dueFilter = (w) => isDueSoon(w.endAt, Date.now(), dueHours);
    const shown = has('due') ? r.works.filter(dueFilter) : r.works;
    if (has('due')) {
      log(
        `课程: ${rc.course.name || courseId} · ${dueHours} 小时内到期的作业 ${shown.length} 条` +
          `（全部 ${r.works.length} 条）`,
      );
      if (!shown.length) {
        log(`${dueHours} 小时内没有到期的作业——但别只看这一条，下面这条命令能看全部：`);
        log('  cxa work --cid … --clz …   （不带 --due 就是全量）');
      }
    } else {
      log(`课程: ${rc.course.name || courseId} · 作业 ${r.works.length} 条`);
    }
    // 快到期排序：剩余时间升序（算不出的排最后，不参与比较）
    const ordered = [...shown].sort((a, b) => {
      const ta = a.endAt ? new Date(a.endAt.replace(/-/g, '/')).getTime() : Infinity;
      const tb = b.endAt ? new Date(b.endAt.replace(/-/g, '/')).getTime() : Infinity;
      return ta - tb;
    });
    for (const w of ordered) {
      const score = w.score != null ? ` ${w.score}分` : '';
      log(`  [${w.status}${score}] ${w.title}`);
      log(`      截止 ${w.endAt}${dueSuffix(w.endAt)}`);
    }
    log('（只读列表，不代做作业）');
    return 0;
  } finally {
    await session.close();
  }
}

/** 课程考试列表（只读）：状态/时间/分数。不代考。 */
async function cmdExamList() {
  // --all：跨课汇总考试（优先挑「通知里带考试」的课，省得遍历 54 门）
  if (has('all')) {
    const limit = Math.max(1, Number(arg('limit') || 5));
    const { courses } = await listCourses({ cookies: loadCookies() });
    let targets = courses;
    try {
      const { notices } = await fetchAllNotices(request, { maxPages: 2 });
      const ids = [
        ...new Set(
          pickWorkItems(notices || [])
            .filter((w) => w.kind === 'exam')
            .map((w) => w.courseId)
            .filter(Boolean),
        ),
      ];
      const byId = new Map(courses.map((c) => [String(c.courseId), c]));
      const picked = ids.map((id) => byId.get(String(id))).filter(Boolean);
      if (picked.length) targets = picked;
    } catch {
      /* 通知失败就退回全部课程 */
    }
    targets = targets.slice(0, limit);
    log(`遍历 ${targets.length} 门课（每门约 10-30 秒）…`);
    const session = await ChromeSession.launch({ headless: true, cookies: loadCookies() });
    const summary = [];
    try {
      for (const c of targets) {
        const r = await fetchExamList(session, {
          courseId: c.courseId,
          classId: c.classId,
          personId: c.personId,
        });
        summary.push(
          r.ok
            ? { course: c.name, courseId: c.courseId, exams: r.exams }
            : { course: c.name, courseId: c.courseId, error: r.reason },
        );
      }
    } finally {
      await session.close();
    }
    if (has('ics')) {
      const dir = arg('ics');
      const all = summary
        .filter((s) => s.exams)
        .flatMap((s) => s.exams.map((e) => ({ ...e, course: s.course })));
      const target = path.join(dir, 'all-exam-schedule.ics');
      fs.writeFileSync(target, examToICS(all, { name: '全部考试' }), 'utf8');
      log(`已写出 ${target}（${all.length} 场考试，跨 ${summary.length} 门课）`);
      return 0;
    }
    if (has('json')) {
      log(JSON.stringify({ ok: true, courses: summary }));
      return 0;
    }
    for (const s of summary) {
      if (s.error) {
        log(`\n【${s.course}】读取失败：${s.error}`);
        continue;
      }
      const pending = s.exams.filter((e) => e.status !== '已完成' && e.status !== '已过期');
      log(`\n【${s.course}】考试 ${s.exams.length} 条，待处理 ${pending.length} 条`);
      for (const e of pending) log(`  [${e.status}] ${e.title} · ${e.startAt} 至 ${e.endAt}`);
    }
    return 0;
  }
  const rc = await resolveCourseArg();
  if (!rc.ok) fail(rc.reason);
  const courseId = rc.course.courseId;
  const classId = rc.course.clazzId;
  const personId = rc.course.cpi || num('cpi');

  const session = await ChromeSession.launch({ headless: !has('headed'), cookies: loadCookies() });
  try {
    const r = await fetchExamList(session, { courseId, classId, personId });
    if (!r.ok) {
      log('✖ ' + r.reason);
      if (r.text) log('页面开头: ' + String(r.text).slice(0, 200));
      return 1;
    }
    if (has('json')) {
      log(JSON.stringify(r));
      return 0;
    }
    if (has('ics')) {
      const dir = arg('ics');
      const target = path.join(dir, 'exam-schedule.ics');
      fs.writeFileSync(target, examToICS(r.exams, { name: rc.course.name || '考试' }), 'utf8');
      log(`已写出 ${target}`);
      log('（手机日历导入后，每场考试开始前 1 小时提醒）');
      return 0;
    }
    log(`课程: ${rc.course.name || courseId} · 考试 ${r.exams.length} 条`);
    for (const e of r.exams) {
      const score = e.score != null ? ` ${e.score}分` : '';
      log(`  [${e.status}${score}] ${e.title}`);
      log(`      ${e.startAt} 至 ${e.endAt}`);
    }
    log('（只读列表，不代考）');
    return 0;
  } finally {
    await session.close();
  }
}

/** 成绩汇总（只读）：作业分 + 考试分（均值/最值）；不编加权/绩点。 */
async function cmdScore() {
  // --all：跨课成绩总览（优先挑「通知里带作业/考试」的课，省得遍历 54 门）
  if (has('all')) {
    const limit = Math.max(1, Number(arg('limit') || 5));
    const { courses } = await listCourses({ cookies: loadCookies() });
    let targets = courses;
    try {
      const { notices } = await fetchAllNotices(request, { maxPages: 2 });
      const ids = [...new Set(pickWorkItems(notices || []).map((w) => w.courseId).filter(Boolean))];
      const byId = new Map(courses.map((c) => [String(c.courseId), c]));
      const picked = ids.map((id) => byId.get(String(id))).filter(Boolean);
      if (picked.length) targets = picked;
    } catch {
      /* 通知失败就退回全部课程 */
    }
    targets = targets.slice(0, limit);
    if (!has('json')) log(`遍历 ${targets.length} 门课（每门约 20-40 秒）…`);
    const session = await ChromeSession.launch({ headless: true, cookies: loadCookies() });
    const rows = [];
    try {
      for (const c of targets) {
        const r = await fetchScoreSummary(session, {
          courseId: c.courseId,
          classId: c.classId,
          personId: c.personId,
        });
        rows.push(r.ok ? { course: c.name, ...r } : { course: c.name, error: r.reason });
      }
    } finally {
      await session.close();
    }
    // --csv <目录>：先于 --json 处理——两者同用时「写文件 + 出 JSON 摘要」，
    // 这样 live 矩阵能用 JSON 形态断言这个分支（z否则 --json 会把 --csv 完全跳过）。
    if (arg('csv')) {
      const dir = arg('csv');
      fs.mkdirSync(dir, { recursive: true });
      const stamp = new Date().toISOString().slice(0, 10);
      const outFile = path.join(dir, `score-${stamp}.csv`);
      // CSV 渲染与转义在 src/study/score-csv.mjs（纯函数，有单测）
      fs.writeFileSync(outFile, buildScoreCsv(rows), 'utf8');
      if (has('json')) {
        log(JSON.stringify({ ok: true, file: outFile, courses: rows.length }));
      } else {
        log(`✓ 已写 ${outFile}（${rows.length} 门课；含 BOM，Excel/WPS 可直接打开）`);
      }
      return 0;
    }

    if (has('json')) {
      log(JSON.stringify({ ok: true, courses: rows }));
      return 0;
    }
    const fmt = (v) => (v == null ? '-' : String(Math.round(v * 10) / 10));
    let totalScored = 0;
    let totalSum = 0;
    for (const r of rows) {
      if (r.error) {
        log(`\n【${r.course}】读取失败：${r.error}`);
        continue;
      }
      log(
        `\n【${r.course}】作业 ${r.work.total} 条（有分 ${r.work.scored}）平均 ${fmt(r.work.avg)} · 考试 ${r.exam.total} 条（有分 ${r.exam.scored}）`,
      );
      for (const n of r.work.scores || []) {
        totalScored++;
        totalSum += n;
      }
      for (const n of r.exam.scores || []) {
        totalScored++;
        totalSum += n;
      }
    }
    if (totalScored) {
      log(`\n跨 ${rows.length} 门课：有分 ${totalScored} 条，总平均 ${Math.round((totalSum / totalScored) * 10) / 10}`);
    }
    log('（只含已发布到学生会话的分数；加权/绩点不在此页，不编）');
    return 0;
  }
  const rc = await resolveCourseArg();
  if (!rc.ok) fail(rc.reason);
  const courseId = rc.course.courseId;
  const classId = rc.course.clazzId;
  const personId = rc.course.cpi || num('cpi');

  const session = await ChromeSession.launch({ headless: !has('headed'), cookies: loadCookies() });
  try {
    const r = await fetchScoreSummary(session, { courseId, classId, personId });
    if (!r.ok) {
      log('✖ ' + r.reason);
      return 1;
    }
    if (has('json')) {
      log(JSON.stringify(r));
      return 0;
    }
    const fmt = (v) => (v == null ? '-' : String(Math.round(v * 10) / 10));
    log(`课程: ${rc.course.name || courseId}`);
    log(
      `作业 ${r.work.total} 条（有分 ${r.work.scored}）：平均 ${fmt(r.work.avg)} · 最高 ${fmt(r.work.max)} · 最低 ${fmt(r.work.min)}`,
    );
    if (r.work.todo || r.work.pending || r.work.expired) {
      log(`  待做 ${r.work.todo} · 待批 ${r.work.pending} · 过期 ${r.work.expired}`);
    }
    log(
      `考试 ${r.exam.total} 条（有分 ${r.exam.scored}）：平均 ${fmt(r.exam.avg)} · 最高 ${fmt(r.exam.max)} · 最低 ${fmt(r.exam.min)}`,
    );
    log('（只含已发布到学生会话的分数；加权/绩点不在此页，不编）');
    if (r.workError) log('⚠ 作业页：' + r.workError);
    if (r.examError) log('⚠ 考试页：' + r.examError);
    return 0;
  } finally {
    await session.close();
  }
}

/** 能力自检：把已探通的入口各跑一次真实请求，输出「能力 × 状态」表。skip = 判不了，不是失败。 */
/** 分组任务(PBL)列表（只读）：有任务时输出页面原文，不假解析。 */
async function cmdPbl() {
  const rc = await resolveCourseArg();
  if (!rc.ok) fail(rc.reason);
  const courseId = rc.course.courseId;
  const classId = rc.course.clazzId;
  const personId = rc.course.cpi || num('cpi');

  const session = await ChromeSession.launch({ headless: !has('headed'), cookies: loadCookies() });
  try {
    const r = await fetchPbl(session, { courseId, classId, personId });
    if (!r.ok) {
      log('✖ ' + r.reason);
      return 1;
    }
    if (has('json')) {
      log(JSON.stringify(r));
      return 0;
    }
    log(`课程: ${rc.course.name || courseId} · 分组任务`);
    log(r.hasTasks ? r.text : '暂无任务');
    if (r.hasTasks) log('（结构未验证：只输出页面原文，不做假解析）');
    return 0;
  } finally {
    await session.close();
  }
}

/** 收件箱/站内信（只读）：标题/时间/发件人/已读统计。不代发、不标已读、不删信。 */
async function cmdInbox() {
  const session = await ChromeSession.launch({ headless: !has('headed'), cookies: loadCookies() });
  try {
    const r = await fetchInbox(session, { pages: num('pages', 1) });
    if (!r.ok) {
      log('✖ ' + r.reason);
      if (r.text) log('页面开头: ' + String(r.text).slice(0, 200));
      return 1;
    }
    if (has('json')) {
      log(JSON.stringify(r));
      return 0;
    }
    const pageNote = r.pagesRead > 1 ? `（翻了 ${r.pagesRead} 页）` : '';
    log(
      `收件箱 ${r.messages.length} 条${pageNote}` +
        (r.hasMore ? ' · **还有更多**：加 --pages N 继续翻（例如 `cxa inbox --pages 5`）' : ''),
    );
    for (const m of r.messages) {
      const rc = m.readCount != null ? `  已读 ${m.readCount}/${m.totalCount}` : '';
      log(`  ${m.time}  [${m.from}] ${m.title}${rc}`);
    }
    log('（只读列表，不代发、不标已读、不删信）');
    return 0;
  } finally {
    await session.close();
  }
}

async function cmdDoctor() {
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

  // 版本对齐：桌面客户端与 CLI 是**两个独立产物**。只升 CLI 不重装客户端时，
  // 表现成「你说有这个功能，我这没有」——这类困惑用户最难自查，所以进体检。
  try {
    const engineVersion = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
    const launcher = await launcherInfo({ dir: launcherDataDir() });
    const lv = launcher && launcher.version;
    const drift = versionDrift(lv, engineVersion);
    if (drift.state === 'same') {
      add('versions', 'pass', `引擎 ${engineVersion} · 客户端 ${lv}（一致）`);
    } else if (drift.state === 'unknown') {
      // 判不了就说判不了，不要算通过：客户端没开时拿不到它的版本是正常的
      add('versions', 'skip', `引擎 ${engineVersion} · 客户端版本取不到（${(launcher && launcher.ok) ? '状态里没有版本字段' : '客户端没开'}）`);
    } else {
      // 版本偏斜要**显形但不算失败**：2026-12-02 第三次外部评审实测——
      // 本机客户端 0.23.4 比这条分支 0.23.0 新，doctor 直接 exit 1 并提示「git pull 一下」，
      // 而这条分支 pull 不到 0.23.4（它在另一条 release 线上）。
      // 用户面对的是「入口根本没坏却报红 + 一条做不到的修法」。所以给 warn：说出来，但不判红。
      add('versions', 'warn', drift.hint);
    }
  } catch (e) {
    add('versions', 'skip', '版本对齐检查失败: ' + e.message);
  }

  // host：这台机器到底能不能托管播。云端/沙箱一律红——不是"配差了"，是根本不该在这儿播。
  try {
    const envInfo = describeBrowserEnv();
    add(
      'host',
      envInfo.likelyCloud ? 'fail' : 'pass',
      envInfo.likelyCloud
        ? `云端/沙箱（${envInfo.sandboxType || envInfo.platform}）：切回用户自己的电脑再跑，不要在这里播`
        : `本机（${envInfo.platform}）`,
    );
    if (!envInfo.likelyCloud) {
      const ext = scanExtensionStatus();
      const ready = (ext.found || []).filter((r) => r.ok).length;
      // 扩展也是独立产物：只 git pull 不重装扩展，症状是「播放了但进度没涨」。
      // 版本优先取 Chrome Preferences 里的 manifest.version（解压加载时目录名不是版本号），
      // 拿不到再退回「Extensions/<id>/<version>/」的目录名 —— 见 installedExtensionVersions()。
      let extDetail = ready ? `${ready} 个 profile 已挂扩展且路径有效` : '没挂扩展或路径失效：跑 cxa ext status 看，再 cxa ext doctor';
      let extStatus = ready ? 'pass' : 'fail';
      if (ready) {
        try {
          const bundled = JSON.parse(fs.readFileSync(new URL('../extension/manifest.json', import.meta.url), 'utf8')).version;
          const { versions: installed, unknown } = installedExtensionVersions(ext.found);
          if (!installed.length) {
            extDetail += unknown
              ? ' · 版本未知（ Preferences 里没有 manifest.version，目录名也不是版本号）'
              : ' · 版本未知（读不到版本字段）';
          } else if (installed.includes(bundled)) {
            extDetail += ` · v${bundled}` + (unknown ? `（另有 ${unknown} 个 profile 读不到版本）` : '');
          } else {
            extStatus = 'fail';
            extDetail += ` · 已装 v${installed.join('/')} ≠ 仓库 v${bundled}：在 chrome://extensions 里重载或重装扩展才会更新`;
          }
        } catch {
          // 读不到 extension/manifest.json 就不比版本，不影响扩展可用性判断
        }
      }
      add('extension', extStatus, extDetail);
      if (ready) {
        const alive = checkExtensionAlive({ withinMs: DEFAULT_WITHIN_MS });
        add('extalive', alive.verdict === 'alive' ? 'pass' : 'skip', formatExtAlive(alive).split('\n')[0]);
      } else {
        add('extalive', 'skip', '扩展没挂，心跳无从谈起');
      }
    }
  } catch (e) {
    add('host', 'fail', '宿主判定异常: ' + e.message);
  }

  if (hasCookie) {
    try {
      const { courses } = await listCourses({ cookies });
      add('courses', 'pass', `${courses.length} 门课`);
    } catch (e) {
      add('courses', 'fail', e.message);
    }
  } else {
    add('courses', 'skip', '未登录（先 cxa auth login）');
  }

  // --full 的纯 HTTP 部分（不依赖浏览器）
  if (has('full')) {
    if (!hasCookie) {
      add('today', 'skip', '未登录');
    } else {
      try {
        const t = await fetchToday({
          courseId: num('cid') || undefined,
          classId: num('clz') || undefined,
          withSignin: false,
        });
        const warn = (t.warnings || []).length;
        add(
          'today',
          warn ? 'fail' : 'pass',
          warn
            ? `${warn} 个来源失败：${t.warnings[0]}`
            : `待办 ${t.work?.length ?? 0}/${t.workTotal ?? 0} · 考试 ${t.exams?.length ?? 0}/${t.examTotal ?? 0}`,
        );
      } catch (e) {
        add('today', 'fail', e.message);
      }
    }
  }

  let courseId = num('cid');
  let classId = num('clz');
  let autoPickNote = '';
  // doctor: 没给 ID 时自动解析课程（--course 名字也行），否则这三项永远 skip = 没体检
  if ((!courseId || !classId) && hasCookie && (num('cid') || arg('course'))) {
    try {
      const r = await resolveCourseArg();
      if (r.ok && r.course) {
        courseId = Number(r.course.courseId);
        classId = Number(r.course.clazzId);
        autoPickNote = `（用 --course 解析到 ${r.course.name || courseId}）`;
      }
    } catch {
      /* 解析不出来就仍 skip，下面写明原因 */
    }
  }
  if (!courseId || !classId) {
    add('chapters', 'skip', '未给 --cid/--clz；补 --course <课名> 或 --cid/--clz 才会真查');
    add('stats', 'skip', '未给 --cid/--clz；补 --course <课名> 或 --cid/--clz 才会真查');
    add('signin', 'skip', '未给 --cid/--clz；补 --course <课名> 或 --cid/--clz 才会真查');
  } else if (!hasCookie) {
    add('chapters', 'skip', '未登录');
    add('stats', 'skip', '未登录');
    add('signin', 'skip', '未登录');
  } else {
    let personId = num('cpi');
    try {
      const { courses } = await listCourses({ cookies });
      personId = personId || courses.find((c) => String(c.courseId) === String(courseId))?.personId;
    } catch {
      /* personId 缺失时后续会如实报错 */
    }
    const session = await ChromeSession.launch({ headless: true, cookies });
    try {
      try {
        const data = await listChapters(session, { courseId, classId, personId });
        add('chapters', 'pass', `${data.chapters.length} 个知识点` + autoPickNote);
      } catch (e) {
        add('chapters', 'fail', e.message);
      }
      try {
        const s = await fetchCourseStats(session, { courseId, classId, personId });
        add(
          'stats',
          s.ok ? 'pass' : 'fail',
          s.ok ? `排名 ${s.myRank}/${s.totalStudents} · 完成 ${s.done}/${s.total}` : s.reason,
        );
      } catch (e) {
        add('stats', 'fail', e.message);
      }
      try {
        const s = await fetchSignin(session, { courseId, classId });
        add(
          'signin',
          s.ok ? 'pass' : 'fail',
          s.ok ? `进行中 ${s.ongoing.length} · 已结束 ${s.finished.length}` : s.reason,
        );
      } catch (e) {
        add('signin', 'fail', e.message);
      }
      // --full：把后来新增的能力也跑一遍（默认不跑，避免每次自检多花 ~60 秒）
      if (has('full')) {
        try {
          const p = await fetchPbl(session, { courseId, classId, personId, waitMs: 8000 });
          add('pbl', p.ok ? 'pass' : 'fail', p.ok ? (p.hasTasks ? '有任务（结构未验证，只输出原文）' : '暂无任务') : p.reason);
        } catch (e) {
          add('pbl', 'fail', e.message);
        }
        try {
          const i = await fetchInbox(session);
          add('inbox', i.ok ? 'pass' : 'fail', i.ok ? `${i.messages.length} 条消息${i.hasMore ? '（页面还有更多）' : ''}` : i.reason);
        } catch (e) {
          add('inbox', 'fail', e.message);
        }
      }
    } finally {
      await session.close();
    }
  }

  // 与 `cxa check` 同一套口径（上一轮只改了 check，doctor 漏了，被第五位评审点名）：
  //   ok  = 无 fail **且** 无 skip（skip 表示「没判」，不是「通过」）
  //   status = clean / red / unjudged —— 别再给一个更宽松的布尔让人读错
  const bad = rows.some((r) => r.status === 'fail');
  const skipped = rows.filter((r) => r.status === 'skip').length;
  const clean = !bad && skipped === 0;
  const status = bad ? 'red' : clean ? 'clean' : 'unjudged';
  if (has('json')) {
    log(JSON.stringify({ ok: clean, status, skipped, rows }));
    return clean ? 0 : bad ? 1 : 3;
  }
  log('能力自检 — 每个入口跑一次真实请求\n');
  for (const r of rows) log(`${r.id.padEnd(10)} ${String(r.status).padEnd(6)} ${r.detail}`);
  log('');
  log('（skip = 判不了/没给参数，不是失败；warn = 要你知道但不影响使用；fail 才真要查）');
  const hostRow = rows.find((r) => r.id === 'host');
  const extRow = rows.find((r) => r.id === 'extension');
  if (hostRow && hostRow.status === 'fail') {
    log('');
    log('→ 这台是云端/沙箱：没有你的登录态，也挂不了浏览器扩展。别在这里播，切回你自己的电脑跑；');
    log('  更省事的做法是把这句结论直接告诉用户，让他换一台机器发同一句话。');
  } else if (extRow && extRow.status === 'fail') {
    log('');
    log('→ cxa ext doctor 复制到固定目录 → chrome://extensions 重挂 → 回章节页（/mycourse/studentstudy?enc=…）。');
    log('  装不上就别用 GUI 代点播放/倍速——点得动但会把倍速打回 1x，且无法托管。');
  }
  return bad ? 1 : 0;
}

async function cmdCheck() {
  const courseId = num('cid');
  const classId = num('clz');
  const cookies = loadCookies();

  const context = { cookies, courseId, classId };

  // progress / authentic 两门需要「播放前后的进度读数」，但历史上 CLI 没给入口 ——
  // 所以这两门永远 skip 或红，等于没接。这里补上。
  //
  // 用 `--before 4 --after 7` 这种简洁写法（配合 --total），
  // 不要求用户在 shell 里传 JSON —— PowerShell 吃引号这个坑本会话踩过两次。
  const beforeDone = num('before', NaN);
  const afterDone = num('after', NaN);
  const total = num('total', NaN);
  if (Number.isFinite(beforeDone) && Number.isFinite(afterDone)) {
    const t = Number.isFinite(total) ? total : null;
    context.before = { done: beforeDone, total: t };
    context.after = { done: afterDone, total: t };
  }
  // authentic 门查证据目录；允许改，是为了能在「换一台机器/换一个目录」时
  // 干净地验证它会红（本轮的负控就是靠它做的）。
  const evidenceDir = arg('evidence-dir');
  if (evidenceDir) context.evidenceDir = evidenceDir;

  // reachable 需要浏览器 + 一个知识点，尽力而为
  if (courseId && classId) {
    try {
      const session = await ChromeSession.launch({ headless: true, cookies });
      try {
        const { courses } = await listCourses({ cookies });
        const personId = num('cpi', courses.find((c) => String(c.courseId) === String(courseId))?.personId);
        if (personId) {
          const data = await listChapters(session, { courseId, classId, personId });
          context.session = session;
          context.personId = personId;
          context.knowledgeId = data.chapters[0]?.knowledgeId;
        }
      } finally {
        // 延迟关闭，供 reachable 门复用
        context._session = session;
      }
    } catch {
      /* reachable 会以 skip 呈现 */
    }
  }

  try {
    const results = await runGates({ context });

    // `--json` 时**只**输出结构化的门结果，不混文本（否则下游解析会切错段落）
    if (has('json')) {
      const summary = summarize(results);
      log(
        JSON.stringify(
          {
            // `ok` = **全部判据都真判过且全绿**（等价于 status === 'clean'）。
            // 2026-12-02 外部评审指出：旧实现是 `fail === 0`，于是 5 门里 3 门 skip 时也 ok:true，
            // AI 客户端读 ok:true 会当成「可用」—— 正是本项目自己禁止的「判不了当通过」。
            // 只给一个布尔：ok = 全部判过且全绿。想要「有没有红项」就读 summary.fail
            // （数字没有歧义；再给一个更宽松的布尔，读它的人一定会读错 —— 第五位评审 P2）。
            ok: summary.fail === 0 && summary.skip === 0,
            judged: summary.total - summary.skip,
            gates: results.map((r) => ({ id: r.id, status: r.status, message: r.message, evidence: r.evidence || {} })),
            summary,
          },
          null,
          2,
        ),
      );
      // 退出码要能区分三种状态，否则 `cxa check && ...` / cron / AI 包装器
      // 会把「3 门没判」当成「可用」。0=全绿，3=有红项，4=没有红项但**有门没判**。
      // （2026-12-02 第二次外部评审 P1：旧实现在 2 pass / 3 skip 时仍 exit 0。）
      return summary.fail > 0 ? 3 : summary.skip > 0 ? 4 : 0;
    }

    for (const r of results) {
      const mark = r.status === 'pass' ? '✓' : r.status === 'fail' ? '✖' : '○';
      log(`${mark} ${r.id.padEnd(10)} ${r.message}`);
      if (r.status !== 'pass' && Object.keys(r.evidence || {}).length) {
        log(`    evidence: ${JSON.stringify(r.evidence)}`);
      }
    }
    const summary = summarize(results);
    log(`\n合计 ${summary.total} · 通过 ${summary.pass} · 失败 ${summary.fail} · 跳过 ${summary.skip}（真判了 ${summary.total - summary.skip} 门）`);
    if (summary.skip > 0 && summary.fail === 0) {
      log('注意：有门判不了 —— 这不是「通过」。退出码 4；全部判绿才是 0。');
    }
    // 0=全绿；3=有红项；4=没有红项但有门没判（判不了不当通过）
    return summary.fail > 0 ? 3 : summary.skip > 0 ? 4 : 0;
  } finally {
    if (context._session) await context._session.close();
  }
}

/**
 * 从 USAGE 里截出**某个子命令**的那一段（给 `cxa <cmd> --help` 用）。
 *
 * 为什么需要它：2026-12-02 第二次外部评审实测 `cxa play --help` 直接报「需要 --cid 与 --clz」、
 * `cxa courses --help` 直接去查课表 —— 子命令的 `--help` 被当成普通参数吞掉了。
 * 用户最常见的求助动作（「这条命令怎么用」）反而会触发真实副作用，这是硬伤。
 *
 * 实现就是「找以 `cxa <cmd>` 开头的那一行，往下收到下一个同级 `cxa ` 条目为止」，
 * 不引入新的帮助系统（USAGE 仍是唯一真源）。
 */
export function usageSection(cmd, usage = USAGE) {
  if (!cmd) return '';
  const lines = String(usage).split('\n');
  const startRe = new RegExp(`^(\\s*)cxa\\s+${cmd.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`);
  for (let i = 0; i < lines.length; i++) {
    const m = startRe.exec(lines[i]);
    if (!m) continue;
    const indent = m[1].length;
    const out = [lines[i]];
    for (let j = i + 1; j < lines.length; j++) {
      const line = lines[j];
      if (!line.trim()) {
        // 空行：只有在后面还有缩进更深的续行时才保留
        if (j + 1 < lines.length && /^\s{2,}\S/.test(lines[j + 1]) && (lines[j + 1].match(/^\s*/) || [''])[0].length > indent) {
          out.push(line);
          continue;
        }
        break;
      }
      const ind = (line.match(/^\s*/) || [''])[0].length;
      if (/^\s*cxa\s+\S/.test(line) && ind <= indent) break; // 下一个同级条目
      if (ind <= indent) break; // 同级说明（如「用法：」）也停
      out.push(line);
    }
    return out.join('\n');
  }
  return '';
}

async function main() {
  const cmd = argv[0];

  if (!cmd || cmd === '--help' || cmd === '-h' || cmd === 'help') {
    log(USAGE);
    return 0;
  }
  if (cmd === '--version' || cmd === '-v') {
    const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    log(pkg.version);
    return 0;
  }
  // 子命令的 --help：**必须先于任何真实动作**，否则 `cxa play --help` 会去开浏览器、
  // `cxa courses --help` 会去查接口（2026-12-02 评审实测）。
  if (has('help') || has('-h')) {
    const section = usageSection(cmd);
    log(section || `cxa ${cmd}：USAGE 里没有单独说明，跑 cxa --help 看全部。`);
    return 0;
  }

  switch (cmd) {
    case 'auth':
      return cmdAuth();
    case 'courses':
      return cmdCourses();
    case 'chapters':
      return cmdChapters();
    case 'stats':
      return cmdStats();
    case 'discuss':
      return cmdDiscuss();
    case 'signin':
      return cmdSignin();
    case 'exams':
      return cmdExams();
    case 'materials':
      return cmdMaterials();
    case 'schedule':
      return cmdSchedule();
    case 'remind':
      return cmdRemind();
    case 'digest':
      return cmdDigest();
    case 'handout':
      return cmdHandout();
    case 'plan':
      return cmdPlan();
    case 'brief':
      return cmdBrief();
    case 'notify':
      return cmdNotify();
    case 'notices':
      return cmdNotices();
    case 'exam':
      return cmdExam();
    case 'info':
      return cmdInfo();
    case 'pan':
      return cmdPan();
    case 'library':
      if (has('json')) {
        log(JSON.stringify({ ok: false, error: 'library 是说明书（Markdown），未提供 --json', hint: '去掉 --json 运行' }));
        return 0;
      }
      return cmdLibrary({ log, has, arg, num });
    case 'play':
      return cmdPlay();
    case 'watch':
      return cmdWatch({ log, has, arg, num, sub: argv[1] || 'status' });
    case 'today':
      return cmdToday();
    case 'agent':
      return cmdAgent();
    case 'ai-card':
      return cmdAiCard();
    case 'mcp-config':
      return cmdMcpConfig();
    case 'assets':
      return cmdAssets();
    case 'notes':
      return cmdNotes();
    case 'push':
      return cmdPush();
    case 'dash':
      return cmdDash();
    case 'wrongs':
      return cmdWrongs();
    case 'work':
      return cmdWork();
    case 'examlist':
      return cmdExamList();
    case 'score':
      return cmdScore();
    case 'pbl':
      return cmdPbl();
    case 'inbox':
      return cmdInbox();
    case 'doctor':
      return cmdDoctor();
    case 'check':
      return cmdCheck();
    case 'setup': {
      // 开箱向导：转发到 scripts/setup.mjs（保持单一实现，CLI 只做转发）
      const { runSetupWizard } = await import('./setup/run.mjs');
      return runSetupWizard(argv.slice(1));
    }
    case 'ext':
      return cmdExt();
    case 'audit':
      return cmdAudit();
    case 'heal':
      return cmdHeal();
    case 'feedback':
      return cmdFeedback();
    case 'jobs':
    return cmdJobs();
  case 'quiz':
      return cmdQuiz();
    case 'mcp': {
      await import('../mcp/server.mjs');
      return null; // mcp server 自己接管进程
    }
    default:
      log(USAGE);
      return 1;
  }
}

/**
 * 使用观察：每次命令结束静默记一行。
 *
 * 这是「在被使用的时候自我迭代」的落点 —— 不需要人记得去跑什么，
 * 用着用着就把「哪个命令最近老失败」积累下来了，等 `cxa audit` 时归纳成建议。
 *
 * **三条纪律**：
 * - 不往 stdout 打任何东西（否则污染 --json 输出）
 * - 记录失败绝不影响主命令（appendRecord 内部已 catch）
 * - 不记录任何用户数据（课程名/参数/cookie 都不进）
 */
function recordUsage(cmd, code, ms, errorMessage) {
  try {
    // 用户可以用 CXA_NO_USAGE=1 彻底关掉（文档里承诺过，必须有）
    if (process.env.CXA_NO_USAGE === '1') return;
    const ok = code === 0 || code === undefined || code === null;
    const rec = makeRecord({
      cmd: cmd === '--version' || cmd === '--help' || cmd === 'help' ? '' : cmd,
      ok,
      ms,
      degraded: [],
      reason: errorMessage || '',
    });
    // 帮助/版本这种不算一次"使用"，跳过（cmd 为空时 makeRecord 会给出空名）
    if (!rec.cmd) { __usageRecorded = true; return; }
    appendRecord(homeDir(), rec);
    __usageRecorded = true;
  } catch {
    /* 静默 —— 记录失败不能让主命令失败 */
  }
}

let __usageRecorded = false;

// 失败原因兜底采集：很多命令是 `log(错误); return 1;` 而不是 fail()，那条路径不会带 message。
// 但它们都会往 stderr 打一行 `✖ <原因>`。这里把它记下来，作为 usage 的 reason ——
// 否则日志里全是 ok:false + reason 空，事后分不清「参数敲错」还是「功能坏了」。
let __lastErrLine = '';
{
  const __origError = console.error.bind(console);
  const __origLog = console.log.bind(console);
  const capture = (args) => {
    try {
      const s = args.map((x) => (x && x.message) ? x.message : String(x)).join(' ');
      const m = s.match(/✖\s*(.+)$/);
      if (m) __lastErrLine = m[1].trim();
    } catch { /* 忽略 */ }
  };
  // 注意：本项目的 `log()` 走 stdout，且失败文案是「✖ ...」——只挂 console.error 会漏
  // （2026-12-01 实证：`cxa info --help` 打印了 ✖ 却仍记成 reason 空，因为它走 log）。
  console.error = (...args) => { capture(args); __origError(...args); };
  console.log = (...args) => { capture(args); __origLog(...args); };
}

const __usageT0 = Date.now();
const __usageCmd = argv[0] || '';

main()
  .then((code) => {
    recordUsage(__usageCmd, code, Date.now() - __usageT0, code ? __lastErrLine : '');
    if (typeof code === 'number') process.exit(code);
  })
  .catch((error) => {
    recordUsage(__usageCmd, 1, Date.now() - __usageT0, error?.message || String(error));
    console.error('✖ ' + (error?.message || error));
    process.exit(1);
  });
