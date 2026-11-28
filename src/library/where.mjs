/**
 * 「这个分类号在哪个借阅区」—— **纯查表，不联网，永不因网络失败**。
 *
 * ## 为什么这一层是方法论的核心
 *
 * 每所学校的 OPAC 地址不同、馆藏页格式不同，**但「分类号 → 区域」这一步是纯逻辑**：
 *
 *   输入  TP242（《机器人技术与智能系统》的索书号前缀）
 *   对照  zones 里每个区间的 ranges
 *   输出  三楼 · 东侧 · 工业技术借阅Ⅱ区 · 依据「TP—TV 类」
 *
 * 所以**换一所学校，只换 school.json，代码一行不改**。
 *
 * ## 判据（这三条是这一层的全部价值）
 *
 * 1. **最长前缀优先** —— `TP242` 同时可能命中 `T`、`TP` 两个区间，必须取 `TP` 那个。
 * 2. **歧义必须报** —— 同一个分类号命中两个区间（数据写错），不静默取第一个。
 * 3. **没命中就说没命中** —— 不猜「大概在三楼」，返回 `matched: false` + 缺哪个段。
 */

/** 把 ranges 里的写法规范化（去空格、转大写） */
function norm(s) {
  return String(s || '')
    .replace(/\s/g, '')
    .toUpperCase();
}

/**
 * 一个分类号落进哪个区。
 *
 * @param {string} code              分类号，如 TP242 / I512.44
 * @param {object} school            school.json
 * @returns {{
 *   matched: boolean,
 *   zone: object|null,
 *   by: string|null,              命中的那个 range，如 'TP'
 *   candidates: object[],         所有命中的区间（用来报歧义）
 *   reason: string|null,          没命中时说明
 * }}
 */
export function whereByClc(code, school) {
  const s = norm(code);
  if (!s) {
    return { matched: false, zone: null, by: null, candidates: [], reason: '分类号为空' };
  }

  const zones = Array.isArray(school?.zones) ? school.zones : [];
  if (zones.length === 0) {
    return {
      matched: false,
      zone: null,
      by: null,
      candidates: [],
      reason: 'school.json 里没有 zones —— 先跑 cxa library guide，按方法论建一份',
    };
  }

  const hits = [];
  for (const z of zones) {
    const ranges = (Array.isArray(z.ranges) ? z.ranges : []).map(norm).filter(Boolean);
    const excludes = (Array.isArray(z.exclude) ? z.exclude : []).map(norm).filter(Boolean);

    for (const nr of ranges) {
      if (!s.startsWith(nr)) continue;
      // 「T 类除外」：如果命中的区间同时也落在本区的 exclude 里，跳过
      //
      // 注意这里**不能用 array.indexOf 之类先找再删** ——
      // 2026-11-28 踩过：写成 `hits.splice(hits.findIndex(...), 1)`，
      // findIndex 返回 -1 时 splice(-1,1) 会删掉**最后一个元素**，
      // 把别的区的命中误删了，表现为「TP242 没有任何区覆盖」。
      // 正确做法是**在 push 之前就判掉**，不做事后删除。
      if (excludes.some((ne) => s.startsWith(ne) && ne.length >= nr.length)) continue;
      hits.push({ zone: z, by: nr, len: nr.length });
    }
  }

  if (hits.length === 0) {
    const top = s.match(/^[A-Z]/)?.[0] || '';
    return {
      matched: false,
      zone: null,
      by: null,
      candidates: [],
      reason:
        `没有任何区覆盖「${s}」（一级类 ${top || '?'}）。` +
        `可能这份 school.json 没覆盖该分类，或书目分类号不属于本馆分区体系。`,
    };
  }

  // 最长前缀优先
  hits.sort((a, b) => b.len - a.len);
  const best = hits[0];
  const same = hits.filter((h) => h.len === best.len);

  if (same.length > 1) {
    return {
      matched: false,
      zone: null,
      by: best.by,
      candidates: same.map((h) => h.zone),
      reason:
        `分类号「${s}」同时命中 ${same.length} 个区（` +
        same.map((h) => `${h.zone.floor ?? '?'}楼${h.zone.side || ''}${h.zone.name || ''}`).join(' / ') +
        `）—— school.json 的区间重叠了，需要修。`,
    };
  }

  return { matched: true, zone: best.zone, by: best.by, candidates: [best.zone], reason: null };
}

/**
 * 校验 school.json 的区间：**真重叠** 与 **前缀结构** 要分开。
 *
 * ## 这里踩过一次（2026-11-28）
 *
 * 第一版把所有「前缀关系」都判成重叠，于是把辽宁科技大学真实的馆藏表判红了：
 *
 *   TQ → 3楼东工业技术借阅Ⅱ区 ↔ T → 3楼西工业技术借阅Ⅰ区
 *
 * **这是正常的**：`T` 是「工业技术」大类，`TP—TV` 是其中一段。
 * `whereByClc` 用**最长前缀优先**已经解决了这个冲突（TP242 命中 TP 而不是 T）。
 *
 * 所以判据要分成两级：
 *
 * - **`overlaps`（错误）**：**两个区间的 range 完全相同**。这才真的分不清。
 * - **`nested`（提示）**：前缀关系。**合法**，但要求「短的区间心里有数」——
 *   它实际覆盖的是「减去所有更长的兄弟区间」之后的剩余部分。
 *
 * @returns {{ok:boolean, overlaps:object[], nested:object[], gaps:string[], notes:string[]}}
 */
export function validateZones(school) {
  const zones = Array.isArray(school?.zones) ? school.zones : [];
  const overlaps = [];
  const nested = [];
  const notes = [];

  const all = [];
  for (const z of zones) {
    for (const r of Array.isArray(z.ranges) ? z.ranges : []) {
      const nr = norm(r);
      if (nr) all.push({ range: nr, zone: z });
    }
  }

  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      const a = all[i];
      const b = all[j];
      if (a.zone === b.zone) continue;

      // 完全相同 = 真错（同一个号落在两个区）
      if (a.range === b.range) {
        overlaps.push({
          a: `${a.range} → ${a.zone.floor ?? '?'}楼${a.zone.side || ''}${a.zone.name || ''}`,
          b: `${b.range} → ${b.zone.floor ?? '?'}楼${b.zone.side || ''}${b.zone.name || ''}`,
          why: '两个区的区间完全相同',
        });
        continue;
      }

      // 前缀关系 = 正常结构，记成提示
      if (a.range.startsWith(b.range) || b.range.startsWith(a.range)) {
        const long = a.range.startsWith(b.range) ? a : b;
        const short = long === a ? b : a;
        nested.push({
          long: `${long.range} → ${long.zone.floor ?? '?'}楼${long.zone.side || ''}${long.zone.name || ''}`,
          short: `${short.range} → ${short.zone.floor ?? '?'}楼${short.zone.side || ''}${short.zone.name || ''}`,
        });
      }
    }
  }

  if (nested.length) {
    notes.push(
      `有 ${nested.length} 处「大区间 + 细分区间」结构（如 T 与 TP）。` +
        `这是合法的 —— where 用最长前缀优先。但请确认短区间的 exclude 写对了，` +
        `否则「T 类」会看上去也覆盖 TP。`,
    );
  }

  const TOP = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
  const covered = new Set();
  for (const { range } of all) covered.add(range[0]);
  const gaps = TOP.filter((c) => !covered.has(c));

  if (gaps.length) {
    notes.push(
      `以下一级类没有任何区间覆盖：${gaps.join(' ')} —— ` +
        `如果你的馆藏分布确实只按这几段分，那是正常的；否则说明数据不全。`,
    );
  }

  return { ok: overlaps.length === 0, overlaps, nested, gaps, notes };
}

/** 列出所有区（给 `cxa library zones` 用） */
export function listZones(school) {
  const zones = Array.isArray(school?.zones) ? school.zones : [];
  return zones.map((z) => ({
    floor: z.floor,
    side: z.side || '',
    name: z.name || '',
    ranges: (z.ranges || []).map(norm).filter(Boolean),
    exclude: (z.exclude || []).map(norm).filter(Boolean),
  }));
}
