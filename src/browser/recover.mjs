/**
 * 抗踢自愈：被打断就重新进入 + 断点续播，最多 N 次。
 *
 * 设计边界（别越界）：
 *   - 只重入「同一个知识点、同一个 jobid」，不替用户换任务点、不改进度数字；
 *   - 断点取自本机上一轮**真实采到**的 currentTime，不猜、不推算；
 *   - 遇到「被赶到登录页」立刻停手（重登属于另一层，见 auth 计划），
 *     不在本模块里尝试任何账号密码动作；
 *   - 每次重入都计数并进证据，报表里能看见「这段是中断后续上的」。
 */
import { playKnowledge } from './player.mjs';
import { classifyOutcome, kickReasonText } from './kick.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, Math.max(0, Number(ms) || 0)));

/** 断点回退量：从「最后位置」往回退 2 秒，避免正好卡在关键帧边界导致 seek 抖动 */
export const RESUME_BACKOFF_SEC = 2;

/**
 * 播一个任务点，被打断就重入续播。
 *
 * @param {object} session ChromeSession
 * @param {object} opts playKnowledge 的全部参数 + {maxReentry, reentryDelayMs, resumeFrom, onKick, recoverLogin, play}
 *   `recoverLogin`：遇到「被赶到登录页」时的重登回调（可选）。返回 `{ok:true}` 则本层继续重入，
 *   返回 `{ok:false, text}` 则停手并把原因写进 memo。**没有这个回调就不自动重登**（默认行为）。
 * @returns {Promise<object>} 最后一次结果 + `{kicks, attempts, resumedFrom}`
 */
export async function playWithRecovery(session, opts = {}) {
  const {
    maxReentry = 3,
    reentryDelayMs = 5000,
    resumeFrom = 0,
    onKick,
    recoverLogin,
    play = playKnowledge,
    // 让路模式（不传 = 旧行为，单测不受影响）：
    //   你是同一个账号在别处（比如正在做题）被判多端，这时候立刻重登重播等于跟你抢线，
    //   所以先退让一段时间再回来。yieldMs = 第一次让路的等待，之后按 2 的幂递增到 yieldMaxMs。
    yieldMs = 0,
    yieldMaxMs = 0,
    ...playOpts
  } = opts;

  const kicks = [];
  let resumeAt = Math.max(0, Number(resumeFrom) || 0);
  let last = null;
  let yielded = 0;

  for (let attempt = 0; attempt <= maxReentry; attempt += 1) {
    if (attempt > 0) await sleep(reentryDelayMs * attempt); // 递增间隔：别把平台当靶子连打

    last = await play(session, { ...playOpts, resumeAt });
    const verdict = classifyOutcome(last);

    if (!verdict.interrupted) {
      return { ...last, kicks, attempts: attempt + 1, resumedFrom: resumeAt, yielded };
    }

    const playedSec = Number(last?.evidence?.playedSec) || 0;
    const kick = {
      attempt: attempt + 1,
      at: Date.now(),
      reason: verdict.reason,
      playedSec,
      missing: verdict.missing ?? null,
    };

    // 让路：先等一段时间再回来，而不是当场抢线。
    // 等待时长写进同一条 kick（phase='yield'），不额外再回调一次 —— 上层日志和证据只认一条。
    if (yieldMs > 0) {
      const wait = Math.min(yieldMaxMs > 0 ? yieldMaxMs : yieldMs, yieldMs * 2 ** attempt);
      kick.waitedMs = wait;
      kick.phase = 'yield';
    }

    kicks.push(kick);
    if (onKick) await onKick(kick, last);

    if (kick.waitedMs) {
      yielded += 1;
      await sleep(kick.waitedMs);
      resumeAt = Math.max(0, playedSec - RESUME_BACKOFF_SEC);
      // 让过一次之后不走「立刻重登」：重登会把你正在做题的那个会话顶掉
      continue;
    }

    // 登录态坏了重入也没用，但上层可能给了「重登回调」：
    //   - 有回调且重登成功 → 继续重入（占用一次尝试，冷却由回调自己管）
    //   - 没回调/重登失败   → 立刻交回上层，附上失败原因
    if (verdict.reason === 'login') {

      let rec = null;
      if (recoverLogin) {
        try {
          rec = await recoverLogin(kick, last);
        } catch (e) {
          rec = { ok: false, text: '重登回调抛错：' + e.message };
        }
        if (rec && rec.ok) {
          kick.relogged = true;
          resumeAt = Math.max(0, playedSec - RESUME_BACKOFF_SEC);
          continue;
        }
      }
      const why = rec?.text ? '；自动重登未成功：' + rec.text : '；未配置自动重登';
      return {
        ...last,
        status: 'kicked',
        memo: '被赶到登录页（' + kickReasonText(verdict.reason) + '）' + why,
        kicks,
        attempts: attempt + 1,
      };
    }

    resumeAt = Math.max(0, playedSec - RESUME_BACKOFF_SEC);
  }

  return {
    ...(last || {}),
    status: yielded > 0 ? 'yielded' : 'failed',
    memo:
      yielded > 0
        ? `连续被踢 ${kicks.length} 次、让路 ${yielded} 次仍未播完。多半是账号在别处（做题/考试）被判多端——等你停下，或换一段空闲时间再跑。`
        : `重入 ${maxReentry} 次仍未播完（最近一次：${last?.status || '未知'}）`,
    kicks,
    attempts: maxReentry + 1,
    yielded,
  };
}
