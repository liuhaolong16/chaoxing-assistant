/**
 * `library.json` —— 每所学校一份的「馆藏分布」数据。
 *
 * ## 它是什么，不是什么
 *
 * - **是**：从学校图书馆网站抽出来的「分类号 → 借阅区」映射，一次性建好
 * - **不是**：通用知识。换一所学校必须新建一份（或手改这份）
 *
 * ## 落点
 *
 * `~/.cxstudy-toolkit/library.json`（走 `paths.mjs` 的 CXA_HOME）
 * 与 `cookies.json`、`played-*.json` 同级 —— 都是「本机状态」，不进仓库。
 *
 * ## 为什么要强制记 `layoutSource`
 *
 * 没有来源的配置就是「不知道哪来的数字」。`where` 会把它带在输出里，
 * 这样就算数据过时，用户也知道「这是 2023-09-07 那个页面的表」。
 */
import fs from 'node:fs';
import path from 'node:path';

import { homePath } from '../paths.mjs';
import { validateZones } from './where.mjs';

/** library.json 的绝对路径 */
export function libraryPath() {
  return homePath('library.json');
}

/**
 * 读配置。不存在返回 `null`（不抛错）—— 「没建过」是正常状态，不是错误。
 */
export function readLibrary() {
  try {
    const p = libraryPath();
    if (!fs.existsSync(p)) return null;
    const j = JSON.parse(fs.readFileSync(p, 'utf8'));
    if (!j || typeof j !== 'object') return null;
    return j;
  } catch {
    return null;
  }
}

/**
 * 写配置。**写之前先校验 zones**，重叠直接拒绝写 ——
 * 一份错的数据比没有数据更危险（`where` 会自信地答错）。
 *
 * @param {object} doc
 * @param {{force?:boolean}} [opts]
 * @returns {{ok:boolean, path?:string, reason?:string, validation?:object}}
 */
export function writeLibrary(doc, opts = {}) {
  const v = validateZones(doc);
  if (!v.ok && !opts.force) {
    return {
      ok: false,
      reason:
        'zones 有真重叠（同一个分类号落在两个区），拒绝写入。' +
        '要么改 ranges，要么加 exclude；确认无碍可传 --force。',
      validation: v,
    };
  }

  const out = {
    school: String(doc.school || '').trim(),
    libUrl: doc.libUrl || null,
    opac: doc.opac || null,
    layoutSource: doc.layoutSource || null,
    layoutFetchedAt: doc.layoutFetchedAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    zones: Array.isArray(doc.zones) ? doc.zones : [],
  };

  const p = libraryPath();
  fs.mkdirSync(path.dirname(p), { recursive: true });
  // 覆盖前留一份 .bak（手改错了还能回）
  if (fs.existsSync(p)) {
    try {
      fs.copyFileSync(p, p + '.bak');
    } catch {
      /* 备份失败不阻断写入 */
    }
  }
  fs.writeFileSync(p, JSON.stringify(out, null, 2) + '\n', 'utf8');
  return { ok: true, path: p, validation: v };
}

/**
 * 从「学校名」猜一个常见的图书馆域名候选。
 *
 * **这不是猜测，是给 guide 用的检索线索**：中国高校图书馆域名大体是
 * `lib.<学校域名后缀>`，但后缀本身要人确认。所以这里只产出「该搜什么」。
 */
export function searchHints(school) {
  const s = String(school || '').trim();
  if (!s) return [];
  return [
    `${s} 图书馆 馆藏分布`,
    `${s} 图书馆 馆藏布局`,
    `${s} 图书馆 OPAC 馆藏目录`,
    `${s} 图书馆 开馆时间`,
  ];
}
