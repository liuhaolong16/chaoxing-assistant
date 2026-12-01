#!/usr/bin/env node
/**
 * 给 launcher/*.cs 补 UTF-8 BOM（幂等）。
 *
 * 为什么需要单独一条命令：`edit`/`write` 这类文本工具**不保留 BOM**，改一次 C# 源码
 * BOM 就没了；而 csc 对无 BOM 源按系统代码页解释，中文有风险。
 * scripts/selftest.mjs 的「桌面客户端源齐备」会检查 BOM —— 改完源码跑一下这个再提交。
 *
 * 只做字节操作（utf8 读 → 前置 EF BB BF → utf8 写），不经过 PowerShell。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const dir = path.join(ROOT, 'launcher');
const BOM = Buffer.from([0xef, 0xbb, 0xbf]);

let fixed = 0;
let ok = 0;
for (const name of fs.readdirSync(dir).filter((f) => f.endsWith('.cs'))) {
  const p = path.join(dir, name);
  const buf = fs.readFileSync(p);
  if (buf.slice(0, 3).equals(BOM)) {
    ok += 1;
    continue;
  }
  const text = buf.toString('utf8');
  if (text.includes('\uFFFD')) {
    console.error(`✖ ${name}: 不是合法 UTF-8（含替换字符），先修源文件再加 BOM`);
    process.exit(1);
  }
  fs.writeFileSync(p, Buffer.concat([BOM, Buffer.from(text, 'utf8')]));
  console.log(`✓ ${name}: 已补 BOM（${buf.length} → ${fs.statSync(p).size} 字节）`);
  fixed += 1;
}
console.log(fixed ? `补了 ${fixed} 个，${ok} 个本来就有` : `全部 ${ok} 个已带 BOM`);
