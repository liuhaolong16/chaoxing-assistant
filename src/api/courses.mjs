/**
 * 课程列表（纯 HTTP，不需要浏览器）。
 */
import { request, ENDPOINTS } from './client.mjs';

/**
 * 拉取课程列表。
 * @param {{cookies?:Record<string,string>}} [opts]
 * @returns {Promise<{authenticated:boolean, courses:Array<object>, raw?:any}>}
 */
export async function listCourses(opts = {}) {
  const res = await request(`${ENDPOINTS.courseList}?view=json&rss=1`, { cookies: opts.cookies });

  if (!res.authenticated) {
    return { authenticated: false, courses: [], raw: res.json ?? res.text };
  }

  const courses = [];
  for (const channel of res.json?.channelList || []) {
    const content = channel.content || {};
    for (const item of content.course?.data || []) {
      courses.push({
        courseId: item.id,
        classId: channel.key,
        personId: content.cpi,
        name: item.name,
        teacher: item.teacherfactor,
        students: content.studentcount,
        chatId: content.chatid,
        image: item.imageurl,
      });
    }
  }

  return { authenticated: true, courses, raw: null };
}

/**
 * 把课名归一化：去括号注释、去空白/全半角差异、去无信息的尾巴。
 *
 * 为什么需要：用户真实说法与平台课名几乎从不完全一致。
 * 实证（2026-12-02 用户反馈）：平台上是「传热传质学（理论）」，用户只会说「传热学」。
 * 旧实现是 `name.includes(keyword)` 的子串匹配 —— 「传热学」不是「传热传质学（理论）」的子串
 * （中间隔着「传质」），于是**用户搜不到自己每天都在上的课**。
 */
export function normalizeCourseName(name) {
  return String(name || '')
    .replace(/[（(][^）)]*[）)]/g, '') // 「传热传质学（理论）」→「传热传质学」
    .replace(/[\s\u3000]+/g, '')
    .replace(/[·．.、,，:：]+/g, '')
    .toLowerCase();
}

/** 去掉「学 / 课 / 课程 / 原理 / 概论」这类不承载区分度的尾巴，用于更松的比对 */
function bareName(name) {
  return normalizeCourseName(name).replace(/(课程|学|课|原理|概论|基础|导论)$/g, '');
}

/** 两个字符串的最长公共子序列长度（用于「传热学」vs「传热传质学」这类中间插字的场景） */
function lcsLen(a, b) {
  if (!a.length || !b.length) return 0;
  let prev = new Array(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i += 1) {
    const cur = [0];
    for (let j = 1; j <= b.length; j += 1) {
      cur[j] = a[i - 1] === b[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], cur[j - 1]);
    }
    prev = cur;
  }
  return prev[b.length];
}

/**
 * 给一门课算「这个关键词有多像它」，0~100。分档而不是一个连续公式，
 * 是为了让结果**可解释**（提示语里能说清是「完全一致」还是「按字对上了」）。
 */
export function courseMatchScore(courseName, keyword) {
  const q = normalizeCourseName(keyword);
  if (!q) return { score: 0, how: '' };
  const full = normalizeCourseName(courseName);
  const bare = bareName(courseName);
  const qBare = bareName(keyword);

  if (full === q || bare === qBare) return { score: 100, how: '完全一致' };
  if (full.includes(q) || (qBare.length >= 2 && bare.includes(qBare))) return { score: 88, how: '包含' };
  if (q.includes(bare) && bare.length >= 2) return { score: 80, how: '包含' };

  // 关键词的字**全部出现**在课名里（顺序不限）：传热学 → 传热传质学
  const chars = [...new Set([...qBare])];
  if (chars.length && chars.every((ch) => bare.includes(ch))) return { score: 70, how: '字都在' };

  // 子序列（顺序一致但不连续）
  const lcs = lcsLen(qBare, bare);
  const ratio = lcs / Math.max(qBare.length, 1);
  if (ratio >= 0.7) return { score: Math.round(50 + ratio * 20), how: '字都对得上' };
  if (ratio >= 0.5) return { score: Math.round(30 + ratio * 20), how: '部分对得上' };
  return { score: 0, how: '' };
}

/**
 * 按名字找课（**宽松匹配**）。
 *
 * 返回按分数降序的候选 `{course, score, how}`；调用方通常取第一个，
 * 并在「分数不足 100」时把候选念给用户听，让用户能发现「我没搜错，是名字不一样」。
 */
export function matchCourse(courses, keyword, opts = {}) {
  const minScore = opts.minScore ?? 50;
  if (!keyword) return [];
  return (courses || [])
    .map((c) => ({ course: c, ...courseMatchScore(c.name, keyword) }))
    .filter((h) => h.score >= minScore)
    .sort((a, b) => b.score - a.score || String(a.course.name).localeCompare(String(b.course.name)));
}
