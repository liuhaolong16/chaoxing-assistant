/**
 * `cxa library` —— 图书馆检索。
 *
 * 设计原则（用户 2026-11-28 明确）：**以方法论为主**，因为不同学校的地址肯定不一样。
 *
 * 所以：
 * - `guide` 是**核心**：教你怎么从任意学校建出 library.json
 * - `where` 是**纯查表**：只读 library.json，不联网，永不因网络失败
 * - `search` 是**尽力而为**：打 OPAC，不可达时明说「需要校园网」，不假装查过
 */
import fs from 'node:fs';
import path from 'node:path';

import { resolveClc } from '../library/clc.mjs';
import { whereByClc, validateZones, listZones } from '../library/where.mjs';
import { readLibrary, writeLibrary, libraryPath, searchHints } from '../library/school.mjs';
import { discover, staleness } from '../library/discover.mjs';

const GUIDE = `# 怎么给任意一所学校建 library.json

**核心认识**：每所学校的图书馆地址、页面格式、区域叫法都不同。
唯一通用的是**中图分类法（CLC）** —— 这一层已经内建在 cxa 里。
所以你要做的只有一件事：**把「本校的分类号 → 借阅区」这张表抽出来**。

## 五步

### 1. 找到图书馆站点
搜：\`<学校名> 图书馆\`。通常域名是 \`lib.<学校域名>\`（例：lib.ustl.edu.cn）。
认准**学校官网域名的子域**，不要用第三方导航站（编码常是 GBK 且内容是旧的）。

### 2. 找「馆藏分布」页
在图书馆站内找这几类页面（名字各校不同，但要找的就是它）：

- 馆藏分布 / 馆藏布局 / 楼层分布 / 书库分布
- 开馆时间（有时分布表就在这里）
- 读者服务 → 借阅规则

**页面形态**（三种都见过，都要能读）：
- **HTML 表格**：楼层 × 方位 的二维表（最常见）
- **图片**：一张楼层示意图，**读不出来就如实说「需要人工看图」**
- **锚点列表**：每层一节，标题里写「三楼：工业技术 TP—TV」

### 3. 抽出 zones
每个区记四样：**楼层 / 方位 / 区域名 / 覆盖的分类号区间**

\`\`\`json
{ "floor": 3, "side": "东", "name": "工业技术借阅Ⅱ区", "ranges": ["TP","TQ","TS","TT","TU","TV"] }
\`\`\`

**三种写法怎么处理**：
- 写「TP—TV 类」→ 拆成 \`["TP","TQ","TS","TT","TU","TV"]\`（**注意 TU 在 TP 之后，别漏**）
- 写「T 类除外」→ 给那个区加 \`"exclude": ["TP","TQ",...]\`
- 写「A、B、D、E、F、G 类」→ 直接就是 \`["A","B","D","E","F","G"]\`

### 4. 记来源（**必填**）
\`layoutSource\` = 你抽表的那个页面 URL，\`layoutFetchedAt\` = 抽取日期。
**没有来源的配置就是「不知道哪来的数字」** —— \`where\` 会把来源带在输出里，
这样数据过时也能追溯。

### 5. 写入并验
\`\`\`
cxa library set --file school.json
cxa library zones            # 看区间有没有重叠/空洞
cxa library where --class TP242
\`\`\`

**怎么验「抽对了」**：拿一本你确定在哪区的书，查它的索书号前缀，跑一次 \`where\`，
看结果和你实际去找书的位置是否一致。**对不上就是抽错了，不是书放错了。**

## 必须告诉用户的诚实边界

- **OPAC 常在校内网**，外网打不开。这时明说「需要连校园网」，不要假装查过。
- **过刊/特藏/工具书** 常年在另一个室（如「311室-过刊2001」表示 2001 年以前的过刊）。
  这类规则写进 zone 的 \`note\`，\`where\` 会带出来。
- **一张图里读不到的**（楼层示意图是图片），如实说「需要人工看那张图」。
`;

/** `cxa library <子命令>` */
export async function cmdLibrary(deps) {
  const { log, has, arg } = deps;
  const sub = arg('_pos0') || arg('sub') || (process.argv[3] && !process.argv[3].startsWith('-') ? process.argv[3] : '');

  // ---------- guide ----------
  if (!sub || sub === 'guide') {
    log(GUIDE);
    const school = arg('school');
    if (school) {
      log('## 建议的检索词\n');
      for (const h of searchHints(school)) log(`- ${h}`);
    } else {
      log('（加 `--school 学校名` 会按校名给具体的检索词）');
    }
    return;
  }

  // ---------- discover / rediscover（自进化的前半截）----------
  //
  // **不搜索** —— 这个工具没有 web_search，也不该有（那是调用方的活）。
  // 它输出的是一份可执行的搜索计划：搜什么、认哪三种页面、抽完怎么验。
  if (sub === 'discover' || sub === 'rediscover') {
    const prev = readLibrary();
    const school = arg('school') || prev?.school;
    if (!school) {
      log('用法：cxa library discover --school <学校名>');
      log('（已经建过配置的话，rediscover 可以不传 --school，会用上次的校名）');
      process.exitCode = 1;
      return;
    }

    const plan = discover(school, sub === 'rediscover' ? prev : null);

    if (has('json')) {
      log(JSON.stringify(plan, null, 2));
      return;
    }

    log(`# ${plan.kind === 'rediscover' ? '重新发现' : '第一次发现'}：${school} 的图书馆\n`);

    if (plan.previous) {
      log('## 上次的记录（对比用）');
      log(`  图书馆站：${plan.previous.libUrl || '(没记)'}`);
      log(`  OPAC：${plan.previous.opac || '(没记)'}`);
      log(`  馆藏表来源：${plan.previous.layoutSource || '(没记)'}`);
      log(`  抽取时间：${plan.previous.layoutFetchedAt || '(没记)'}`);
      log(`  区数：${plan.previous.zoneCount}`);
      log('');
      log('**先确认这几项还对不对** —— 若地址没变，可能只是数据要刷新；若变了，按下面重新抽。');
      log('');
    }

    log('## 1. 搜这些');
    for (const q of plan.queries) log(`  - ${q}`);
    log('');

    log('## 2. 认这三种页面');
    for (const p of plan.pageKinds) {
      log(`  [${p.confidence === 'high' ? '能读' : '读不出'}] ${p.kind}：${p.what}`);
      log(`      ${p.how}`);
    }
    log('');

    log('## 3. 抽完这三道检查');
    for (const c of plan.checks) log(`  - ${c}`);
    log('');

    log('## 4. 关于登录');
    log(`  ${plan.authNote}`);
    log('');

    log('## 5. 落盘');
    log(`  ${plan.writeTo}`);
    log('');
    log('**做完这一步，以后就直接 `cxa library where --class TP242`，不再联网。**');
    return;
  }

  // ---------- where ----------
  if (sub === 'where') {
    const code = arg('class') || arg('c');
    if (!code) {
      log('用法：cxa library where --class TP242');
      log('没给分类号。如果你只知道书名，先查它的索书号前缀（OPAC 里能看到），再来问。');
      process.exitCode = 1;
      return;
    }

    const lib = readLibrary();
    if (!lib) {
      log('✖ 还没有 library.json。先跑 `cxa library guide` 看怎么建。');
      log(`  预期位置：${libraryPath()}`);
      process.exitCode = 1;
      return;
    }

    const r = whereByClc(code, lib);
    const chain = resolveClc(code);
    if (chain) log(`「${code}」= ${chain.chain.map((x) => x.name).join(' › ')}`);

    if (!r.matched) {
      log(`✖ ${r.reason}`);
      process.exitCode = 1;
      return;
    }

    log(
      `✓ ${r.zone.floor}楼${r.zone.side || ''} · ${r.zone.name || ''}` +
        `　（依据 ${r.by}${r.zone.note ? '，' + r.zone.note : ''}）`,
    );
    if (lib.layoutSource) {
      log(`  来源：${lib.layoutSource}${lib.layoutFetchedAt ? '（' + lib.layoutFetchedAt.slice(0, 10) + ' 抽取）' : ''}`);
    }
    if (has('json')) {
      log(JSON.stringify({ ok: true, code, zone: r.zone, by: r.by, school: lib.school }, null, 2));
    }
    return;
  }

  // ---------- zones ----------
  if (sub === 'zones') {
    const lib = readLibrary();
    if (!lib) {
      log('✖ 还没有 library.json。先跑 `cxa library guide`。');
      process.exitCode = 1;
      return;
    }
    const zs = listZones(lib);
    log(`# ${lib.school || '(未命名)'} 的馆藏分布（${zs.length} 个区）\n`);
    for (const z of zs) {
      log(`${String(z.floor).padStart(2)}楼 ${(z.side || '').padEnd(2)} ${z.name}`);
      log(`     覆盖：${z.ranges.join(' ')}${z.exclude.length ? `　（除外 ${z.exclude.join(' ')}）` : ''}`);
    }
    const v = validateZones(lib);
    log('');
    if (v.overlaps.length) {
      log(`✖ ${v.overlaps.length} 处真重叠（同一分类号落在两个区）：`);
      for (const o of v.overlaps) log(`   ${o.a} ↔ ${o.b}　${o.why}`);
      process.exitCode = 1;
    }
    for (const n of v.notes) log(`· ${n}`);
    return;
  }

  // ---------- show ----------
  if (sub === 'show') {
    const lib = readLibrary();
    if (!lib) {
      log('✖ 还没有 library.json。');
      log(`  位置：${libraryPath()}`);
      process.exitCode = 1;
      return;
    }
    log(JSON.stringify(lib, null, 2));
    return;
  }

  // ---------- set ----------
  if (sub === 'set') {
    const file = arg('file') || arg('f');
    let doc = null;
    if (file) {
      if (!fs.existsSync(file)) {
        log(`✖ 文件不存在：${file}`);
        process.exitCode = 1;
        return;
      }
      try {
        doc = JSON.parse(fs.readFileSync(file, 'utf8'));
      } catch (e) {
        log(`✖ 解析失败：${e.message}`);
        process.exitCode = 1;
        return;
      }
    } else {
      // 允许逐个字段改
      const old = readLibrary() || { zones: [] };
      doc = {
        ...old,
        school: arg('school') || old.school,
        libUrl: arg('lib') || old.libUrl,
        opac: arg('opac') || old.opac,
        layoutSource: arg('source') || old.layoutSource,
        zones: old.zones || [],
      };
    }

    const r = writeLibrary(doc, { force: has('force') });
    if (!r.ok) {
      log(`✖ ${r.reason}`);
      if (r.validation?.overlaps?.length) {
        for (const o of r.validation.overlaps) log(`   ${o.a} ↔ ${o.b}`);
      }
      process.exitCode = 1;
      return;
    }
    log(`✓ 已写入 ${r.path}`);
    log(`  ${doc.zones.length} 个区${doc.school ? '，' + doc.school : ''}`);
    for (const n of r.validation?.notes || []) log(`· ${n}`);
    return;
  }

  // ---------- search（尽力而为）----------
  if (sub === 'search') {
    const lib = readLibrary();
    if (!lib || !lib.opac) {
      log('✖ 还没有配置 opac 地址。先 `cxa library set --opac <URL>`');
      log('  找不到的话跑 `cxa library guide`，里面有怎么找 OPAC 的步骤。');
      process.exitCode = 1;
      return;
    }
    const title = arg('title') || arg('t');
    if (!title) {
      log('用法：cxa library search --title 机器人技术与智能系统');
      process.exitCode = 1;
      return;
    }

    const u = new URL(lib.opac);
    // 不同 OPAC 参数名不同，这里只覆盖最常见的两种；其余原样拼
    u.searchParams.set('q', title);
    u.searchParams.set('searchType', 'standard');

    log(`打 ${u.toString()} …`);
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 12000);
      const res = await fetch(u, {
        signal: ctrl.signal,
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
      });
      clearTimeout(timer);
      const text = await res.text();
      log(`HTTP ${res.status}，${text.length} 字节`);
      // **只报「打得通」，不解析** —— OPAC 的返回结构各校不同，
      // 硬解析会静默出错。把原始返回交给用户/AI 自己看。
      const out = path.join(process.cwd(), '.cxstudy-tmp');
      fs.mkdirSync(out, { recursive: true });
      const f = path.join(out, 'opac-search.html');
      fs.writeFileSync(f, text, 'utf8');
      log(`原始返回已存：${f}（自己看，或让 AI 读它）`);
      log('注意：不同学校 OPAC 的查询参数名不同，上面这个链接可能不生效 —— 若返回是首页或空结果，请手动在浏览器里搜一次，把结果页地址给我。');
    } catch (e) {
      log(`✖ 打不通：${e.message}`);
      log('');
      log('**最可能的原因：OPAC 在校内网，外网访问不到。**');
      log('请连上校园网（或学校 VPN/CARSI）后重试；');
      log('或者直接在浏览器打开上面的地址手动查。');
      process.exitCode = 1;
    }
    return;
  }

  log(`未知子命令：${sub}`);
  log('可用：guide / set / show / zones / where / search');
  process.exitCode = 1;
}
