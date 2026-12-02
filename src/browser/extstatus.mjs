/**
 * 扩展安装状态探测：不去点 `chrome://extensions`，直接读浏览器 profile 的 Preferences。
 *
 * ## 为什么需要
 *
 * 「扩展装没装」以前只能靠人眼看管理页、或者让 AI 截一张图。截图分辨不了两件事：
 *   - 装进了**哪台机器**的浏览器（沙箱窗口里装的，回收就没了）
 *   - 装进了这台机器的**哪个 profile**（登录学习通的往往是 Profile 1，不是 Default）
 *
 * Chrome/Edge 会把未打包扩展（location = 4）记在 profile 的 `Preferences`：
 * `extensions.settings.<id>.{path,state,manifest.name}`。读它就能给出可核验的结论。
 *
 * ## 边界
 *
 * - **只读**：不写任何浏览器文件，不改开关，不碰注册表
 * - 读不到就报「读不到」，不猜「应该装了吧」
 * - 路径失效（扩展目录被删/仓库挪走）单独标出来，这是最常见的「装了等于没装」
 */
import fs from 'node:fs';
import path from 'node:path';

/** Chrome 系里「未打包扩展」的 location 值 */
export const LOCATION_UNPACKED = 4;

/** 我们自己的扩展名特征（覆盖中英文两种写法） */
export const OWN_NAME_HINTS = ['超星', '自动连播', 'cxstudy', 'chaoxing'];

/**
 * 从一段 `Preferences` JSON 里抽出扩展条目。
 *
 * @param {string|object} prefs 文本或已解析对象
 * @returns {Array<{id, name, version, extPath, state, enabled, unpacked}>}
 */
export function parseProfileExtensions(prefs) {
  let obj = prefs;
  if (typeof obj === 'string') {
    try {
      obj = JSON.parse(obj);
    } catch {
      return [];
    }
  }
  const settings = obj?.extensions?.settings;
  if (!settings || typeof settings !== 'object') return [];

  const rows = [];
  for (const [id, v] of Object.entries(settings)) {
    if (!v || typeof v !== 'object') continue;
    const location = Number(v.location);
    const state = v.state === undefined || v.state === null ? null : Number(v.state);
    rows.push({
      id,
      name: String(v.manifest?.name || v.name || ''),
      version: String(v.manifest?.version || ''),
      location,
      extPath: typeof v.path === 'string' ? v.path : '',
      state,
      // Chrome 的 Secure Preferences 里 state 常常不写（缺省就是启用），只有显式 0 才算被禁用
      enabled: state !== 0,
      unpacked: location === LOCATION_UNPACKED,
    });
  }
  return rows;
}

export function isOwnExtension(row, hints = OWN_NAME_HINTS) {
  const hay = `${row.name} ${row.extPath}`.toLowerCase();
  return hints.some((h) => hay.includes(String(h).toLowerCase()));
}

/**
 * 判断一条记录是不是「装了但用不了」。
 *
 * 三种常见坏法：
 *   - 目录不见了（仓库挪位置 / 从沙箱里装的，沙箱已回收）
 *   - 被禁用（state 显式为 0）
 *   - 记录只剩半截（已卸载残留：没有 location / 没有 manifest / 没有 path）
 *
 * 注意：**只有未解压（location=4）才校验 path 存在**。
 * 打包装的（商店 / 注册表）path 是相对 `Extensions\<id>\<ver>_0` 的写法，
 * 组件扩展（location=5）的 path 还常常指向已被升级删掉的旧版本目录——
 * 这两种拿 path 存在性当判据会全员假红，Chromium 自己也是运行时另解析。
 */
export function judgeRow(row, exists) {
  const loc = Number(row.location);
  if (!row.extPath && !row.name) return { ok: false, why: 'stale' };
  if (loc !== LOCATION_UNPACKED) {
    // 打包安装的：能读到 manifest 或 path 就算记录完整；是否真能用由浏览器负责
    if (!row.extPath && !String(row.version || '')) return { ok: false, why: 'stale' };
    return { ok: row.enabled !== false, why: row.enabled === false ? 'disabled' : 'packed' };
  }
  if (!row.extPath) return { ok: false, why: 'no-path' };
  if (exists === false) return { ok: false, why: 'path-missing' };
  if (!row.enabled) return { ok: false, why: 'disabled' };
  return { ok: true, why: 'ok' };
}

/**
 * 从「已安装扩展的路径」里读出它的版本号（纯函数）。
 *
 * Chrome 把扩展装在 `<profile>/Extensions/<id>/<version>/`，所以**目录名就是版本号**。
 * 开发者模式（解压加载）指向源码目录，目录名是 `extension` 之类，读不出数字 → 返回 null，
 * 调用方据此显形为「开发模式/未知」，不要猜。
 *
 * 为什么要它：扩展和 CLI/客户端一样是**独立产物**。用户只 `git pull` 时，
 * 扩展还是老的，症状是「播放了但进度没涨」这类——用版本号能一句话定位。
 */
export function extensionVersionFromPath(extPath) {
  if (!extPath || typeof extPath !== 'string') return null;
  const parts = extPath.replace(/[\\/]+$/, '').split(/[\\/]/);
  const last = parts[parts.length - 1] || '';
  return /^\d+(\.\d+){1,3}$/.test(last) ? last : null;
}

/**
 * 汇总「已装可用的扩展分别是哪一版」——**版本从各条记录里取，不从路径猜**。
 *
 * 2026-12-02 外部评审实测到一处自相矛盾：同一台机器 `cxa ext status` 报 v0.3.1，
 * 而 `cxa doctor` 说「版本未知（开发者模式加载）」。原因是 doctor 之前只从
 * `Extensions/<id>/<version>/` 的**目录名**推版本，而解压加载的目录名不是版本号。
 * 但 Chrome 的 Preferences 里本来就有 `manifest.version`（parseProfileExtensions 已经读出来了），
 * 只是没被用上。
 *
 * 所以这里定优先级：**记录里的 manifest.version ＞ 路径目录名**；两者都拿不到才算 unknown。
 * 返回三态信息而不是空数组，调用方据此显形「未知」而不是静默当成「没有版本」。
 */
export function installedExtensionVersions(found = []) {
  const ok = (found || []).filter((r) => r && r.ok);
  const versions = [];
  let unknown = 0;
  for (const r of ok) {
    const fromPrefs = String(r.version || '').trim();
    const v = fromPrefs || extensionVersionFromPath(r.extPath);
    if (v) {
      if (!versions.includes(v)) versions.push(v);
    } else {
      unknown += 1;
    }
  }
  return { versions, unknown, usable: ok.length };
}

/** 默认会扫的浏览器根目录（Windows 为主，别的平台给空表） */
export function defaultRoots(env = process.env) {
  const home = env.HOME || env.USERPROFILE || '';
  if (process.platform === 'win32') {
    const local = env.LOCALAPPDATA || '';
    if (!local) return [];
    return [
      { browser: 'Chrome', dir: path.join(local, 'Google', 'Chrome', 'User Data') },
      { browser: 'Edge', dir: path.join(local, 'Microsoft', 'Edge', 'User Data') },
    ];
  }
  if (process.platform === 'darwin') {
    if (!home) return [];
    const app = path.join(home, 'Library', 'Application Support');
    return [
      { browser: 'Chrome', dir: path.join(app, 'Google', 'Chrome') },
      { browser: 'Edge', dir: path.join(app, 'Microsoft Edge') },
    ];
  }
  // Linux / 其它类 Unix：三条常见路径。2026-12-02 第三次迭代补上 ——
  // 此前非 Windows 一律返回 []，于是「已装」被报成「没装」，把「判不了」降级成「失败」。
  if (!home) return [];
  return [
    { browser: 'Chrome', dir: path.join(home, '.config', 'google-chrome') },
    { browser: 'Chromium', dir: path.join(home, '.config', 'chromium') },
    { browser: 'Edge', dir: path.join(home, '.config', 'microsoft-edge') },
  ];
}

/** 列出某个 user-data 目录下的所有 profile（含 Default / Profile N） */
export function listProfiles(userDataDir) {
  let names = [];
  try {
    names = fs.readdirSync(userDataDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  } catch {
    return [];
  }
  const out = [];
  for (const name of names) {
    const prefFile = path.join(userDataDir, name, 'Preferences');
    if (!fs.existsSync(prefFile)) continue;
    // 2026-11-30 实测：Windows 上真实装了扩展的条目记在 `Secure Preferences`，
    // 普通 `Preferences` 里 extensions.settings 常常是空的。两个都要读，缺一个就会误报"没装"。
    const files = [prefFile];
    const secureFile = path.join(userDataDir, name, 'Secure Preferences');
    if (fs.existsSync(secureFile)) files.push(secureFile);
    out.push({ profile: name, prefFile, files });
  }
  return out;
}

/**
 * 扫一遍所有浏览器 profile。
 *
 * @param {object} opts
 * @param {Array<{browser:string,dir:string}>} [opts.roots] 默认取 defaultRoots()
 * @param {(p:string)=>boolean} [opts.exists] 存在性判定（测试注入）
 * @returns {{profiles:Array, found:Array, summary:object}}
 */
export function scanExtensionStatus(opts = {}) {
  const roots = opts.roots ?? defaultRoots();
  const exists = opts.exists ?? ((p) => {
    try {
      return fs.existsSync(p);
    } catch {
      return false;
    }
  });
  const readFile = opts.readFile ?? ((p) => fs.readFileSync(p, 'utf8'));

  const profiles = [];
  const found = [];

  for (const root of roots) {
    for (const p of listProfiles(root.dir)) {
      let rows = [];
      for (const f of p.files ?? [p.prefFile]) {
        try {
          const part = parseProfileExtensions(readFile(f));
          // 同名 id 以后读的为准（Secure Preferences 更权威）
          for (const r of part) {
            const at = rows.findIndex((x) => x.id === r.id);
            if (at >= 0) rows[at] = r;
            else rows.push(r);
          }
        } catch {
          /* 单个文件坏掉不影响另一个 */
        }
      }
      // Secure Preferences 里 manifest 常常只剩部分字段（name 为空），从扩展目录的 manifest.json 补
      for (const r of rows) {
        if (r.unpacked && !r.name && r.extPath) {
          try {
            const mf = JSON.parse(readFile(path.join(r.extPath, 'manifest.json')));
            r.name = String(mf.name || '');
            r.version = r.version || String(mf.version || '');
          } catch {
            /* 目录已经不在了，名字留空，后面 judgeRow 会报 path-missing */
          }
        }
      }
      const own = rows.filter((r) => isOwnExtension(r));
      const listed = own.map((r) => {
        const verdict = judgeRow(r, exists(r.extPath));
        return { ...r, ok: verdict.ok, why: verdict.why };
      });
      // 已卸载残留（墓碑）：location/manifest/path 全没了，只剩 state 和权限壳子。
      // Edge 上实测 37 条里 13 条是这种东西——不扣掉就会把「扩展数」报成虚胖。
      const stale = rows.filter((r) => !r.extPath && !r.name && !r.version).length;
      profiles.push({
        browser: root.browser,
        profile: p.profile,
        dir: path.dirname(p.prefFile),
        total: rows.length,
        stale,
        own: listed,
      });
      for (const r of listed) found.push({ browser: root.browser, profile: p.profile, ...r });
    }
  }

  const okCount = found.filter((f) => f.ok).length;
  const staleTotal = profiles.reduce((n, p) => n + (p.stale || 0), 0);
  return {
    profiles,
    found,
    summary: {
      browsers: roots.length,
      profiles: profiles.length,
      installed: found.length,
      usable: okCount,
      stale: staleTotal,
      ok: okCount > 0,
      // 四态，不把「判不了」混进「没装」：
      //   ready=至少一个能用 / broken=有记录但都用不了 / absent=扫到了但确实没有 /
      //   unsupported=压根没有可扫的目录（拿不到 HOME、未知平台）→ 这是「判不了」，不是「没装」
      verdict: roots.length === 0 ? 'unsupported' : okCount > 0 ? 'ready' : found.length > 0 ? 'broken' : 'absent',
    },
  };
}

export function formatStatus(result) {
  const lines = [];
  const s = result.summary;
  if (s.verdict === 'ready') lines.push(`✓ 扩展已装好：${s.usable} 个 profile 可用`);
  else if (s.verdict === 'broken') lines.push('✗ 找到扩展记录，但都用不了（路径失效或被禁用）');
  else if (s.verdict === 'unsupported') {
    lines.push('○ 本平台暂不支持自动检测扩展（拿不到浏览器的用户数据目录）');
    lines.push('  这不是「没装」：请自己打开 chrome://extensions 看一眼，有「超星自动连播」就是装了');
  } else lines.push('✗ 没装：所有 profile 里都没有这个扩展');

  for (const p of result.profiles) {
    const tag = p.own.some((r) => r.ok) ? '✓' : p.own.length ? '✗' : '·';
    const staleNote = p.stale ? `（另 ${p.stale} 条已卸载残留，不算数）` : '';
    lines.push(`  ${tag} ${p.browser} / ${p.profile}：${p.total} 条记录${staleNote}${p.own.length ? `，其中本工具 ${p.own.length} 个` : ''}`);
    for (const r of p.own) {
      const why = r.ok
        ? `启用中，v${r.version || '?'}`
        : r.why === 'path-missing'
          ? `目录已不存在（${r.extPath}）→ 跑 cxa ext doctor`
          : r.why === 'disabled'
            ? '被禁用 → 在管理页把开关打开'
            : r.why === 'stale'
              ? '记录只剩空壳（已卸载残留），不算装'
              : r.why === 'packed'
                ? '打包装的，未解压加载才需要管'
                : '记录缺路径';
      lines.push(`      - ${r.name || r.id}  ${why}`);
    }
  }
  return lines.join('\n');
}
