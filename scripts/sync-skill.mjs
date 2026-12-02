#!/usr/bin/env node
/**
 * 把仓库里的技能手册同步进 DSH 技能库。
 *
 * 为什么需要：`D:\DeepSeek-Data\.dsh\skills\cxstudy-toolkit` 指向的是
 * `D:\DeepSeek\skills\cxstudy-toolkit`（一份独立副本），**不会**跟着仓库更新。
 * 实测两边 SHA256 不一致：技能库 8286 字节（旧），仓库 8991 字节（含 push、27 工具）。
 * 别的 AI 从技能库读到的是旧手册，等于「装了新代码、教了旧用法」。
 *
 * 用法：
 *   node scripts/sync-skill.mjs          同步（覆盖技能库那份 SKILL.md）
 *   node scripts/sync-skill.mjs --check  只比对，不一致退出码 1
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

const SRC = path.join(process.cwd(), 'dsh', 'skills', 'cxstudy', 'SKILL.md');
// 这里原先是写死的维护者目录（D:\DeepSeek\skills\...）—— 别人克隆下来一跑就报 ENOENT，
// 而且报错点离家很远（先算 sha、再 copy，错在 copy 才炸）。
// 改成：显式环境变量 > 家目录下的约定位置；两个都能在别人的机器上成立。
const DEST_DIR = process.env.CXA_SKILL_DIR || path.join(os.homedir(), '.cxstudy-toolkit', 'skills', 'cxstudy-toolkit');
const DEST = path.join(DEST_DIR, 'SKILL.md');

const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

if (!fs.existsSync(SRC)) {
  console.error(`✖ 仓库里没有 ${SRC}`);
  process.exit(2);
}
if (!fs.existsSync(DEST_DIR)) {
  console.error(`✖ 技能库目录不存在：${DEST_DIR}`);
  console.error('  如果换了机器，设 CXA_SKILL_DIR 指向本机技能目录');
  process.exit(2);
}

const srcHash = sha(SRC);
const destExists = fs.existsSync(DEST);
const destHash = destExists ? sha(DEST) : '(不存在)';
const same = destExists && srcHash === destHash;

console.log(`仓库：${SRC} (${fs.statSync(SRC).size} 字节) ${srcHash.slice(0, 12)}`);
console.log(`技能库：${DEST} ${destExists ? `(${fs.statSync(DEST).size} 字节) ${destHash.slice(0, 12)}` : '(不存在)'}`);

if (same) {
  console.log('✓ 一致，无需同步');
  process.exit(0);
}

if (process.argv.includes('--check')) {
  console.log('✗ 不一致：技能库那份是旧的（别的 AI 会读到旧手册）');
  process.exit(1);
}

fs.copyFileSync(SRC, DEST);
const after = sha(DEST);
if (after !== srcHash) {
  console.log('✗ 复制后哈希仍不一致，同步失败');
  process.exit(1);
}
console.log(`✓ 已同步（${destHash.slice(0, 12)} → ${after.slice(0, 12)}）`);
