/**
 * 从旧数据目录（`…\cxstudy`）迁移到新目录（`…\cxstudy-assistant`）。
 *
 * 为什么必须迁移而不是「直接换路径」：用户的推送地址在 `launcher.json` 里，
 * 直接换路径等于让所有人静默丢配置。也不能「复制完就删旧的」——旧目录里
 * **还有官方学习通客户端的 853MB 文件**，删它是破坏别人的东西。
 *
 * 所以规则是：
 *   - 只复制清单里的文件（launcher.json / events / report / status / watch/）
 *   - 新目录已有同名文件时**不覆盖**（新写入的优先）
 *   - 在旧目录留一个 `.migrated-to-<新路径>` 标记，人一看就懂
 *   - 幂等：重复调用不会重复复制，也不会报错
 */
import fs from 'node:fs';
import path from 'node:path';

import { launcherDataDir, legacyLauncherDataDir, LAUNCHER_DATA_FILES, LAUNCHER_DATA_DIRS } from '../launcher-paths.mjs';

/**
 * 递归复制目录（自己走，**不用 fs.cpSync**）。
 *
 * 实测：在本机 Node 22.23.3 / Windows 上，`fs.cpSync(dir, dest, {recursive:true})`
 * 会直接让进程原生崩溃（exit 0xC0000005 / ACCESS_VIOLATION，没有任何 JS 异常可捕获）。
 * 同一个调用换成下面的 readdir+copyFileSync 就正常。
 * 迁移是低频、小体量操作（几个文件），手写更稳也更可测。
 */
function copyDirRecursive(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, ent.name);
    const d = path.join(dest, ent.name);
    if (ent.isDirectory()) copyDirRecursive(s, d);
    else if (ent.isFile()) fs.copyFileSync(s, d);
    // 符号链接等一律跳过：迁移只搬我们自己的纯文件，不跟随链接
  }
}
export function migrateLauncherData(opts = {}) {
  const from = path.resolve(opts.from || legacyLauncherDataDir());
  const to = path.resolve(opts.to || launcherDataDir());
  const dryRun = !!opts.dryRun;
  const out = { ok: true, from, to, copied: [], skipped: [], marker: '' };

  // 没有旧目录 = 全新安装，不是错误
  if (!fs.existsSync(from)) return { ...out, reason: 'no-legacy-dir' };
  // 新旧同目录（比如用户把 CXA_LAUNCHER_HOME 指到旧目录）= 什么都不用做
  if (from === to) return { ...out, reason: 'same-dir' };

  const plan = [];
  for (const f of LAUNCHER_DATA_FILES) {
    const src = path.join(from, f);
    if (fs.existsSync(src)) plan.push({ rel: f, src, isDir: false });
  }
  for (const d of LAUNCHER_DATA_DIRS) {
    const src = path.join(from, d);
    if (fs.existsSync(src) && fs.statSync(src).isDirectory()) plan.push({ rel: d, src, isDir: true });
  }

  if (!plan.length) return { ...out, reason: 'nothing-to-migrate' };
  if (dryRun) return { ...out, copied: plan.map((p) => p.rel), reason: 'dry-run' };

  fs.mkdirSync(to, { recursive: true });
  for (const item of plan) {
    const dest = path.join(to, item.rel);
    if (fs.existsSync(dest)) {
      out.skipped.push(item.rel); // 新目录已有 → 以新的为准，不覆盖
      continue;
    }
    if (item.isDir) {
      copyDirRecursive(item.src, dest);
    } else {
      fs.copyFileSync(item.src, dest);
    }
    out.copied.push(item.rel);
  }

  // 在旧目录留痕：不是「迁移完成」的凭证，是「这里的东西搬哪去了」的说明
  const marker = path.join(from, `.migrated-to-${encodeURIComponent(to)}`);
  try {
    fs.writeFileSync(
      marker,
      `本目录里属于「超星小助手」的配置已于 ${new Date().toISOString()} 迁移到：\n${to}\n\n` +
        `注意：本目录同时是官方「学习通」桌面客户端的数据目录，\n` +
        `里面其余文件（latest/ latest_old/ RKCloudSDK/ 等）属于它，请不要删。\n`,
      'utf8',
    );
    out.marker = marker;
  } catch (e) {
    // 留痕失败不影响迁移结果，但要如实报
    out.marker = `(写入失败：${e.message})`;
  }

  return out;
}

/** 给 CLI/客户端用：如果新目录没有配置而旧目录有，就迁一次。 */
export function ensureLauncherData(opts = {}) {
  const to = path.resolve(opts.to || launcherDataDir());
  const hasConfig = fs.existsSync(path.join(to, 'launcher.json'));
  if (hasConfig) return { ok: true, migrated: false, reason: 'already-present', to };
  const r = migrateLauncherData(opts);
  return { ok: r.ok, migrated: r.copied.length > 0, ...r };
}
