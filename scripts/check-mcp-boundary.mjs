#!/usr/bin/env node
/**
 * MCP 工具的 description 必须写清「什么时候别用」。
 *
 * 为什么：A 档宿主（只读 tools/list、不读 SKILL.md 的那种）**只能看到 description**。
 * 没有边界的描述会让模型在错的场合调错的工具——例如课程列表还没拿就去查章节进度、
 * 或者拿「成绩汇总」去算绩点（学分表各校不同，算出来是错的）。
 *
 * 判据：每个 `cx_*` 工具的 description 里必须出现边界词之一。
 * 只查**词在不在**，不判断写得好不好——那需要人，机器只能保证「没漏」。
 *
 * 用法：node scripts/check-mcp-boundary.mjs [--json]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { verdict } from './lib/gate-verdict.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const AS_JSON = process.argv.includes('--json');
const SERVER = path.join(ROOT, 'mcp', 'server.mjs');

const MARKERS = ['不用于', '别用', '不要用', '不适合', '别拿'];
const src = fs.readFileSync(SERVER, 'utf8');

/** 取出每个工具块的描述文本（description: 到 inputSchema: 之间，去掉引号与加号）。 */
function tools() {
  const out = [];
  // 缩进无关（第十位评审实测：4 空格缩进时旧正则扫不到，门会假绿）
  const re = /^\s*(cx_[a-z_]+):\s*\{/gm;
  let m;
  const starts = [];
  while ((m = re.exec(src)) !== null) starts.push({ name: m[1], at: m.index });
  for (let i = 0; i < starts.length; i += 1) {
    const end = i + 1 < starts.length ? starts[i + 1].at : src.length;
    const block = src.slice(starts[i].at, end);
    const d = block.match(/description:\s*([\s\S]*?)\n\s*inputSchema:/);
    const text = d ? d[1].replace(/'/g, '').replace(/^\s*\+/gm, '').replace(/\s+/g, ' ').trim() : '';
    out.push({ name: starts[i].name, text });
  }
  return out;
}

const rows = tools();
const missing = rows.filter((r) => !MARKERS.some((k) => r.text.includes(k)));

if (AS_JSON) {
  console.log(JSON.stringify({ ok: missing.length === 0, total: rows.length, missing: missing.map((r) => r.name) }, null, 2));
} else {
  console.log(`扫了 ${rows.length} 个 MCP 工具的描述，${rows.length - missing.length} 个写了边界`);
  if (missing.length) {
    console.log(`\n✗ 这 ${missing.length} 个工具没说「什么时候别用」（A 档宿主只看得到描述）：`);
    for (const r of missing) {
      console.log(`  ${r.name}`);
      console.log(`    现在只有：${r.text.slice(0, 80)}${r.text.length > 80 ? '…' : ''}`);
    }
    console.log('\n  补一句即可，但必须是**这个工具特有**的边界，不要套话。');
  } else {
    console.log('✓ 每个工具都写了「什么时候别用」');
  }
}

verdict('mcp-boundary', missing.length === 0, `缺边界 ${missing.length} 个`);
process.exit(missing.length === 0 ? 0 : 1);
