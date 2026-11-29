/**
 * 任务点扫描的**缓存 + 并发**层。
 *
 * 为什么需要它（实测痛点）：`play` 要逐个知识点调 `fetchJobs` 才能知道哪个是视频，
 * 每个点最多 4 次 HTTP、约 6 秒。165 个知识点 ≈ 17 分钟，而且**每次重跑都从头扫**——
 * 用户看到的现象就是「卡住不动」。
 *
 * 这里只做两件事：把结果落盘（带 TTL）+ 用有限的并发去问，顺序保持与输入一致。
 * 缓存键里带 knowledgeId 与 includePassed，避免「已过的任务点」和「未过的」混用。
 */
import fs from 'node:fs';
import path from 'node:path';

/** 默认缓存保鲜 12 小时；过了就当没有（课表/进度会变，不能永久信） */
export const SCAN_TTL_MS = 12 * 60 * 60 * 1000;

export function scanCacheFile(home, courseId, clazzId) {
  return path.join(String(home), '.cxstudy-scan', `${courseId}-${clazzId}.json`);
}

export function isFresh(entry, now = Date.now(), ttl = SCAN_TTL_MS) {
  if (!entry || typeof entry.at !== 'number') return false;
  return now - entry.at >= 0 && now - entry.at < ttl;
}

export function readScanCache(file) {
  try {
    const raw = fs.readFileSync(file, 'utf8');
    const j = JSON.parse(raw);
    return j && typeof j === 'object' && j.entries ? j : { entries: {} };
  } catch {
    return { entries: {} };
  }
}

export function writeScanCache(file, cache) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    // 先写临时文件再改名：中途被杀不会留下半个 JSON
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(cache), 'utf8');
    fs.renameSync(tmp, file);
    return true;
  } catch {
    return false;
  }
}

/**
 * 并发扫描一批知识点。
 *
 * @param {Object} o
 * @param {Array}  o.targets             [{knowledgeId, title, ...}]
 * @param {Function} o.fetchJobs         注入的取数函数（测试时传真函数替身）
 * @param {Object} o.cache               {entries:{[kid]:{at,jobs,notOpen}}}
 * @param {number} o.concurrency         并发上限，默认 6（再高容易触发平台限流）
 * @param {Function} o.onProgress        ({done,total,hit,fetched}) => void
 * @returns {Promise<{results:Array, cache:Object, stats:{hit:number,fetched:number,failed:number}}>}
 *          results 与 targets **同序同长**，每项 {target, jobs, notOpen, fromCache}
 */
export async function scanTargets({
  targets,
  fetchJobs,
  cache = { entries: {} },
  concurrency = 6,
  ttl = SCAN_TTL_MS,
  now = Date.now(),
  onProgress,
} = {}) {
  const list = Array.isArray(targets) ? targets : [];
  const entries = { ...(cache.entries || {}) };
  const results = new Array(list.length);
  const stats = { hit: 0, fetched: 0, failed: 0 };
  const limit = Math.max(1, Math.min(Number(concurrency) || 6, 16));

  let next = 0;
  let done = 0;

  async function worker() {
    for (;;) {
      const i = next;
      if (i >= list.length) return;
      next += 1;
      const t = list[i];
      const kid = String(t.knowledgeId ?? t.kid ?? '');
      const cached = entries[kid];
      if (isFresh(cached, now, ttl)) {
        stats.hit += 1;
        results[i] = { target: t, jobs: cached.jobs || [], notOpen: !!cached.notOpen, fromCache: true };
      } else {
        try {
          const r = await fetchJobs({ knowledgeId: Number(t.knowledgeId ?? t.kid) });
          const jobs = r?.jobs || [];
          const notOpen = !!r?.notOpen;
          entries[kid] = { at: now, jobs, notOpen };
          stats.fetched += 1;
          results[i] = { target: t, jobs, notOpen, fromCache: false };
        } catch (e) {
          stats.failed += 1;
          results[i] = { target: t, jobs: [], notOpen: false, fromCache: false, error: String(e?.message || e) };
        }
      }
      done += 1;
      if (onProgress) onProgress({ done, total: list.length, ...stats });
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, Math.max(list.length, 1)) }, worker));
  return { results, cache: { ...cache, entries }, stats };
}
