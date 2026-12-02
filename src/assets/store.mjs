/**
 * 用户 AI 的资产库。
 *
 * 为什么要有这个东西：`docs/AI-NATIVE.md` 说「第三层（学分表 / 绩点公式 / 第二所学校的
 * 字段差异）放在用户 AI 自己的记忆里」，但**项目里没有任何地方承载它** ——
 * 用户的 AI 只能靠对话上下文，换个会话就失忆，每次都要重新问用户。
 *
 * 这个模块把那层落地成一个明确的、可读可写的位置：
 *   $CXA_HOME/assets/<slug>.json
 *
 * 设计约束（都来自这个项目的既有教训）：
 *   - 三态不分家：不存在 / 存在但坏了 / 存在且合法，必须能分辨（返回 {ok, reason}）
 *   - 不编数据：这里只存「用户或用户的 AI 给的事实」，我们不产学分表、不产绩点公式
 *   - 写入要可审：带 source（user/ai）与 confidence（stated/inferred），
 *     让后来的人能判断这条到底是谁说的、有多硬
 */
import fs from 'node:fs';
import path from 'node:path';

import { homeDir } from '../paths.mjs';

export const SCHEMA_VERSION = 1;
export const ASSET_KINDS = ['gpa-formula', 'credit-table', 'school-delta', 'course-alias', 'note'];
export const SOURCES = ['user', 'ai'];
export const CONFIDENCE = ['stated', 'inferred'];

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;

export function assetsDir() {
  return path.join(homeDir(), 'assets');
}

export function assetPath(slug) {
  return path.join(assetsDir(), `${slug}.json`);
}

/** 校验一条资产。返回 {ok:true} 或 {ok:false, reason}——不抛异常，调用方好区分三态。 */
export function validateAsset(a) {
  if (!a || typeof a !== 'object') return { ok: false, reason: '不是一个对象' };
  if (!SLUG_RE.test(String(a.slug || ''))) {
    return { ok: false, reason: 'slug 只能是小写字母/数字/连字符，且不超过 64 字符（例：gpa-formula）' };
  }
  if (!ASSET_KINDS.includes(a.kind)) {
    return { ok: false, reason: `kind 必须是 ${ASSET_KINDS.join(' / ')} 之一` };
  }
  const title = String(a.title ?? '');
  if (!title.trim()) return { ok: false, reason: 'title 不能为空' };
  if (title.length > 120) return { ok: false, reason: 'title 超过 120 字符' };
  const body = String(a.body ?? '');
  if (!body.trim()) return { ok: false, reason: 'body 不能为空（这条资产没有内容就没有意义）' };
  if (body.length > 20000) return { ok: false, reason: 'body 超过 20000 字符（请拆成多条资产）' };
  if (!SOURCES.includes(a.source)) return { ok: false, reason: `source 必须是 ${SOURCES.join(' / ')}` };
  if (!CONFIDENCE.includes(a.confidence)) {
    return { ok: false, reason: `confidence 必须是 ${CONFIDENCE.join(' / ')}（stated=用户说的，inferred=AI 推的）` };
  }
  return { ok: true };
}

/** 列出全部资产。坏文件单独报，不静默跳过（跳过去=看起来"没有这条"）。 */
export function listAssets() {
  const dir = assetsDir();
  if (!fs.existsSync(dir)) return { items: [], broken: [] };
  const items = [];
  const broken = [];
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith('.json')) continue;
    const p = path.join(dir, f);
    try {
      const a = JSON.parse(fs.readFileSync(p, 'utf8'));
      const v = validateAsset(a);
      if (!v.ok) {
        broken.push({ file: f, reason: v.reason });
        continue;
      }
      items.push({ slug: a.slug, title: a.title, kind: a.kind, source: a.source, confidence: a.confidence, updatedAt: a.updatedAt || null });
    } catch (e) {
      broken.push({ file: f, reason: `JSON 解析失败：${e.message}` });
    }
  }
  items.sort((x, y) => String(x.slug).localeCompare(String(y.slug)));
  return { items, broken };
}

/** 读一条。不存在 → {ok:false, reason:'not-found'}；坏了 → {ok:false, reason:'invalid: …'}。 */
export function getAsset(slug) {
  if (!SLUG_RE.test(String(slug || ''))) return { ok: false, reason: 'invalid-slug' };
  const p = assetPath(slug);
  if (!fs.existsSync(p)) return { ok: false, reason: 'not-found' };
  let a;
  try {
    a = JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch (e) {
    return { ok: false, reason: `invalid: JSON 解析失败（${e.message}）` };
  }
  const v = validateAsset(a);
  if (!v.ok) return { ok: false, reason: `invalid: ${v.reason}` };
  return { ok: true, asset: a };
}

/** 写一条（不存在就新建，存在就覆盖）。校验不过直接拒绝，不做「尽力修一下」。 */
export function setAsset(input) {
  const a = {
    schemaVersion: SCHEMA_VERSION,
    slug: String(input.slug ?? '').trim(),
    title: String(input.title ?? '').trim(),
    kind: input.kind,
    body: String(input.body ?? ''),
    source: input.source || 'ai',
    confidence: input.confidence || 'stated',
    updatedAt: new Date().toISOString(),
  };
  const v = validateAsset(a);
  if (!v.ok) return { ok: false, reason: v.reason };
  fs.mkdirSync(assetsDir(), { recursive: true });
  const p = assetPath(a.slug);
  const tmp = `${p}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(a, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, p); // 原子替换：写到一半断电不会留下半条资产
  return { ok: true, asset: a, path: p };
}

/** 删一条。不存在也算成功（幂等），但要如实说明是「本来就没有」。 */
export function removeAsset(slug) {
  if (!SLUG_RE.test(String(slug || ''))) return { ok: false, reason: 'invalid-slug' };
  const p = assetPath(slug);
  if (!fs.existsSync(p)) return { ok: true, removed: false };
  fs.unlinkSync(p);
  return { ok: true, removed: true };
}
