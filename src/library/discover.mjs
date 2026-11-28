/**
 * 「发现协议」—— 自进化的前半截。
 *
 * ## 用户要的闭环（2026-11-29 原话）
 *
 * 「第一次由 AI 搜索地址和登录，这一次完了之后就可以把网站存到本地，
 *   那下一次直接调用就可以了，不必再找了」
 *
 * 所以完整生命周期是：
 *
 * ```
 *   第一次      discover  → AI 去搜 → set 落盘 → （贵，但只做一次）
 *   之后每次    where     → 纯查表，毫秒级，零网络
 *   失效时      rediscover → 带着「上次是哪来的」重新搜
 * ```
 *
 * **关键：`discover` 不搜索。** 它没有 web_search 能力，也不该有 ——
 * 那是调用方（AI 客户端）的活。它输出的是一份**可执行的搜索计划**。
 *
 * ## 什么算「失效」
 *
 * 三个可判定的信号（不是「感觉不对」）：
 *
 * 1. **`where` 大面积没命中** —— 有分类号但没有任何区覆盖，说明表不全或换馆了
 * 2. **`search` 打不通** —— OPAC 地址变了，或不在校园网（两种情况要分开报）
 * 3. **配置太老** —— `layoutFetchedAt` 超过 365 天（馆藏布局平均十年不变，但一年该看一眼）
 */

/** 搜索计划的「五步」，discover / rediscover 共用 */
function buildPlan(school, prev) {
  const hints = [
    `${school} 图书馆`,
    `${school} 图书馆 馆藏分布`,
    `${school} 图书馆 馆藏布局`,
    `${school} 图书馆 OPAC 馆藏目录`,
    `${school} 图书馆 校外访问 CARSI`,
  ];

  return {
    school,
    kind: prev ? 'rediscover' : 'discover',
    previous: prev
      ? {
          libUrl: prev.libUrl || null,
          opac: prev.opac || null,
          layoutSource: prev.layoutSource || null,
          layoutFetchedAt: prev.layoutFetchedAt || null,
          zoneCount: (prev.zones || []).length,
        }
      : null,
    queries: hints,
    // 这三种页面形态，「认哪种」决定了抽法
    pageKinds: [
      {
        kind: 'html-table',
        what: '楼层 × 方位的二维表',
        how: '直接读表格单元格，一行为一个楼层，列是东西侧',
        confidence: 'high',
      },
      {
        kind: 'anchor-list',
        what: '每层一个锚点，标题里写「三楼：工业技术 TP—TV」',
        how: '读锚点文字，用正则抽楼层/方位/分类区间',
        confidence: 'high',
      },
      {
        kind: 'image',
        what: '一张楼层示意图（图片）',
        how: '**读不出来就如实说「需要人工看那张图」**，不要猜',
        confidence: 'low',
      },
    ],
    // 抽完必须过的三道检查
    checks: [
      'zones 覆盖的一级类加起来是不是大致覆盖 A–Z（缺几个可以，缺一半说明漏了）',
      '有没有「T 类除外」这类排除规则没写进 exclude',
      '拿一本已知的书，索书号前缀跑 where，和实际去找的位置对得上吗',
    ],
    // 登录这件事也要落盘（用户提到「第一次由 AI 搜索地址和登录」）
    authNote:
      'OPAC 一般不需要登录；但「校外访问」走 CARSI/学校 VPN。' +
      '若 search 打不通且确认不是地址问题，先问用户「现在连校园网了吗」，不要反复重试。',
    writeTo: 'cxa library set --file <你整理出的 json>',
  };
}

/** `cxa library discover --school X` —— 输出搜索计划（不搜索） */
export function discover(school, prev) {
  return buildPlan(String(school || '').trim(), prev || null);
}

/**
 * 判断配置是否可能失效 —— **三个可判定信号**，不是「感觉」。
 *
 * @param {object|null} lib  library.json
 * @param {{missedClasses?: string[], opacFailed?: boolean}} [signals]
 * @returns {{stale:boolean, reasons:string[], suggestions:string[]}}
 */
export function staleness(lib, signals = {}) {
  const reasons = [];
  const suggestions = [];

  if (!lib) {
    return {
      stale: true,
      reasons: ['还没有 library.json'],
      suggestions: ['跑 cxa library discover --school <学校名>，按计划建一份'],
    };
  }

  if (!Array.isArray(lib.zones) || lib.zones.length === 0) {
    reasons.push('zones 为空');
  }

  // 1. 大面积没命中
  const missed = Array.isArray(signals.missedClasses) ? signals.missedClasses : [];
  if (missed.length >= 3) {
    reasons.push(`最近有 ${missed.length} 个分类号没命中（${missed.slice(0, 5).join(' ')}）`);
    suggestions.push('可能表不全或换馆了：跑 cxa library rediscover，重新核对馆藏分布页');
  }

  // 2. OPAC 打不通
  if (signals.opacFailed) {
    reasons.push('OPAC 打不通');
    suggestions.push(
      '先分清两件事：①地址变了 → rediscover；②在校外 → 连校园网或走 CARSI/VPN 再试',
    );
  }

  // 3. 配置太老
  const fetched = lib.layoutFetchedAt ? Date.parse(lib.layoutFetchedAt) : NaN;
  if (Number.isFinite(fetched)) {
    const days = Math.floor((Date.now() - fetched) / 86400000);
    if (days > 365) {
      reasons.push(`馆藏表是 ${days} 天前抽的`);
      suggestions.push('馆藏布局通常十年不变，但一年该看一眼：对比一下 layoutSource 页面有没有改');
    }
  } else {
    reasons.push('没有 layoutFetchedAt（不知道这份表是什么时候的）');
    suggestions.push('补上来源和日期：cxa library set --source <URL>');
  }

  // 没有 layoutSource 也算问题（没来源的配置就是「不知道哪来的数字」）
  if (!lib.layoutSource) {
    reasons.push('没有 layoutSource（不知道数据哪来的）');
    suggestions.push('补：cxa library set --source <你抽表的那个页面 URL>');
  }

  return { stale: reasons.length > 0, reasons, suggestions };
}
