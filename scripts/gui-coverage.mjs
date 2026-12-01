// 覆盖审计（最终版）：manifest 的 41 个能力，哪些能在客户端里点到？
// 三类都算：
//   ① 功能中心的 new Item / CourseItemNew
//   ② 功能中心 AddFolderItem（digest/handout：点下去先选目录，命令是运行时拼的）
//   ③ 主窗口自带的（课程下拉 = courses；播放控制卡 = play/watch）
import fs from 'node:fs';

const manifest = JSON.parse(fs.readFileSync('manifest.json', 'utf8'));
const fc = fs.readFileSync('launcher/FeatureCenter.cs', 'utf8');
const lc = fs.readFileSync('launcher/Launcher.cs', 'utf8');

const RE = /(?:new Item|CourseItemNew)\("([^"]*)",\s*"([^"]*)",\s*"([^"]*)"/g;
const items = [...fc.matchAll(RE)].map((m) => ({ title: m[1], cmd: m[3].trim() }));
const firstWord = (cmd) => (cmd.split(/\s+/)[0] || '').trim();
const fromCenter = new Set(items.map((i) => firstWord(i.cmd)));

// ② 目录项：AddFolderItem(..., "digest")
const fromFolder = new Set([...fc.matchAll(/AddFolderItem\([^,]+,\s*"[^"]*",\s*"[^"]*",\s*"([^"]+)"/g)].map((m) => m[1]));

// ③ 主窗口：课程下拉走 courses；播放控制卡走 play/watch
const fromMainWindow = new Set();
if (/cmbCourse/.test(lc)) fromMainWindow.add('courses');
if (/watch start|watch status|cmdPlay|播放/.test(lc)) { fromMainWindow.add('play'); fromMainWindow.add('watch'); }

const caps = manifest.capabilities.map((c) => {
  const cli = String(c.cli || '').replace(/^cxa\s+/, '').trim();
  return { id: c.id, cli, word: cli.split(/\s+/)[0] || c.id, mcp: c.mcp || '' };
});
const where = (w) => (fromCenter.has(w) ? '功能中心' : fromFolder.has(w) ? '功能中心(选目录)' : fromMainWindow.has(w) ? '主窗口' : '');
const covered = caps.filter((c) => where(c.word));
const missing = caps.filter((c) => !where(c.word));

console.log(`能力 ${caps.length} ｜ 功能中心条目 ${items.length} ｜ 客户端覆盖 ${covered.length} ｜ 未覆盖 ${missing.length}\n`);
const byArea = {};
for (const c of covered) (byArea[where(c.word)] = byArea[where(c.word)] || []).push(c.word);
for (const k of Object.keys(byArea)) console.log(`[${k}] ${byArea[k].length} 个：${byArea[k].join(' ')}`);
if (missing.length) {
  console.log('\n=== 仍未覆盖（点击不到）===');
  for (const c of missing) console.log(`  ${c.id.padEnd(11)} cxa ${c.cli}`);
  process.exitCode = 1;
} else {
  console.log('\n✓ 41 个能力都能在客户端里点到');
}
