/**
 * 播放证据：`cxa play` 每播完一个视频任务点，就在本机留一条可核验的记录。
 *
 * ## 为什么需要
 *
 * `cxa play` 是全项目**唯一允许写「学习进度」**的路径（真浏览器、真播放）。
 * 但平台侧的进度数字**别人也能改** —— 自己按 enc 公式签一条请求发出去就行
 * （`AGENT-CONTRACT.md` 的历史版本曾把这公式完整写在契约里）。
 *
 * 我们阻止不了别人写代码，但可以**留痕**：
 * 每次真播记一条 `currentTime` 曲线。之后 `cxa check --before N --after M`
 * 就能判断「进度涨了，但本机没有对应播放记录」—— 那这不是本工具干的。
 *
 * ## 格式
 *
 * `.cxstudy-evidence/play-<jobid>.json`：
 *
 * ```json
 * {
 *   "jobid": "work-...",
 *   "knowledgeId": "1193417377",
 *   "backedBy": "playKnowledge",
 *   "rate": 2,
 *   "startedAt": 1700000000000,
 *   "endedAt": 1700000300000,
 *   "sampleCount": 47,
 *   "playedSec": 306.4,
 *   "durationSec": 612,
 *   "samples": [{ "t": 5, "currentTime": 10.2, "paused": false }, ...]
 * }
 * ```
 *
 * `samples` 是核心 —— 一串随时间递增的 `currentTime`。
 * 伪造它要模拟整条曲线；改一个进度数字比这容易得多。
 *
 * ## 边界
 *
 * - 只落本机，不上报、不联网
 * - 目录被 `.gitignore` 排除（可能含学习时间，不该进仓库）
 * - **写失败不影响播放**（证据是附加物，不能因为它坏了就中断刷课）
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * 当前机器的指纹。
 *
 * `sandboxType` 来自宿主的 `DOUBAO_SANDBOX_TYPE`：`Local` 是用户自己的电脑，
 * 其他值（或 Linux 无显示、容器标记）都算云。
 */
export function machineInfo(env = process.env) {
  const sandboxType = env.DOUBAO_SANDBOX_TYPE || null;
  const cloud =
    (sandboxType && sandboxType !== 'Local') ||
    (process.platform !== 'win32' && !env.DISPLAY && !env.WAYLAND_DISPLAY);
  return {
    host: os.hostname(),
    platform: process.platform,
    sandboxType,
    cloud: Boolean(cloud),
  };
}

export const EVIDENCE_DIR = '.cxstudy-evidence';

/** 证据文件路径（不给目录就用 cwd 下的默认位置） */
export function evidencePath(jobid, dir) {
  const safe = String(jobid || 'unknown').replace(/[^\w.-]/g, '_');
  return path.join(dir || path.join(process.cwd(), EVIDENCE_DIR), 'play-' + safe + '.json');
}

/**
 * 落一条播放证据。**永不抛错** —— 证据写失败不该中断刷课。
 *
 * @param {object} p
 * @param {string} p.jobid
 * @param {string|number} p.knowledgeId
 * @param {object} p.evidence  playKnowledge 返回的 evidence 块
 * @param {string} [p.dir]     证据目录（测试用）
 * @returns {{ok:boolean, path?:string, reason?:string}}
 */
export function recordPlayEvidence({ jobid, knowledgeId, evidence, dir }) {
  try {
    if (!jobid) return { ok: false, reason: '缺 jobid' };
    if (!evidence || !Array.isArray(evidence.samples) || evidence.samples.length === 0) {
      return { ok: false, reason: '没有采样（可能没真播）' };
    }

    const out = evidencePath(jobid, dir);
    fs.mkdirSync(path.dirname(out), { recursive: true });

    const m = machineInfo();
    const doc = {
      jobid: String(jobid),
      knowledgeId: String(knowledgeId ?? ''),
      backedBy: evidence.backedBy || 'playKnowledge',
      rate: evidence.rate ?? null,
      startedAt: evidence.startedAt ?? null,
      endedAt: evidence.endedAt ?? null,
      sampleCount: evidence.samples.length,
      playedSec: evidence.playedSec ?? null,
      durationSec: evidence.durationSec ?? null,
      // 机器指纹：这段是在哪台机器上播的。「沙箱里播完了」和「你电脑上播完了」
      // 在平台计数里长得一模一样，靠这一行才分得开。
      machine: m,
      samples: evidence.samples.map((s) => ({
        t: s.t,
        currentTime: s.currentTime,
        paused: s.paused === true,
      })),
    };

    fs.writeFileSync(out, JSON.stringify(doc, null, 2) + '\n', 'utf8');
    return { ok: true, path: out };
  } catch (e) {
    return { ok: false, reason: e && e.message ? e.message : String(e) };
  }
}

/** 读一条证据（`cxa check` 用）。不存在返回 null，不抛错。 */
export function readPlayEvidence(jobid, dir) {
  try {
    const p = evidencePath(jobid, dir);
    if (!fs.existsSync(p)) return null;
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch {
    return null;
  }
}

/** 列出本机所有证据（`cxa check` 做「有没有任何证据」的粗判） */
export function listEvidence(dir) {
  try {
    const d = dir || path.join(process.cwd(), EVIDENCE_DIR);
    if (!fs.existsSync(d)) return [];
    return fs
      .readdirSync(d)
      .filter((f) => /^play-.+\.json$/.test(f))
      .map((f) => {
        try {
          return JSON.parse(fs.readFileSync(path.join(d, f), 'utf8'));
        } catch {
          return null;
        }
      })
      .filter(Boolean);
  } catch {
    return [];
  }
}
