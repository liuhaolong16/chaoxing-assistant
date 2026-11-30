/**
 * 「要不要提示用户加 `--headed`」的判定（纯函数，可单测）。
 *
 * ## 为什么值得单独一个模块
 * 这条提示很容易写坏，而两种坏法都很难被发现：
 *   - **太吵**：刚跑 10 秒就提示，用户还没反应过来就被念了一句
 *   - **永不触发**：条件写反了，那这功能等于没做
 * 而真跑一次 `cxa play` 要几分钟、还要登录态，**测不起**。
 * 所以把判定抽出来，用纯函数钉死边界。
 *
 * ## 什么时候该提示
 * 三个条件同时成立：
 *   1. 当前是 **headless**（`--headed` 的人已经有窗口，不需要被告知）
 *   2. **确实提交了活**（`handled > 0`；什么都没干就提示是张冠李戴）
 *   3. **平台计数一点没涨**（`delta === 0`；涨了说明在正常工作）
 *   4. **已经等了够久**（默认 3 分钟；短了就是噪音）
 *
 * 少任何一条都会变成误报 —— 这是实测出来的：同学在后台跑了十几分钟，
 * 屏幕上什么都没有，又没有任何提示告诉他可以加 `--headed`，
 * 于是只能问「我咋看不到页面」。
 */

/** 默认等多久才提示（毫秒）。3 分钟：短于这个数，用户还在预期之内。 */
export const DEFAULT_MIN_ELAPSED_MS = 180_000;

/**
 * @param {{headed?:boolean, elapsedMs:number, handled:number, delta:number, minElapsedMs?:number}} o
 * @returns {boolean} true = 该提示
 */
export function shouldHintHeaded(o) {
  const { headed = false, elapsedMs = 0, handled = 0, delta = 0, minElapsedMs = DEFAULT_MIN_ELAPSED_MS } = o || {};
  if (headed) return false; // 已经有窗口了
  if (!(handled > 0)) return false; // 没干活，别乱归因
  if (delta !== 0) return false; // 涨了就是正常，不需要提示
  return elapsedMs >= minElapsedMs; // 等够了才说
}

/** 提示正文（分行返回，便于调用方统一加缩进） */
export function hintLines({ courseId, classId }) {
  return [
    '  顺一句：你是后台跑的（headless）—— 屏幕上没有任何窗口，所以没法用眼睛判断它在干嘛。',
    '  想看它到底在播什么、卡在哪，加 --headed 重跑一次就有窗口了：',
    `    cxa play --cid ${courseId} --clz ${classId} --headed`,
  ];
}
