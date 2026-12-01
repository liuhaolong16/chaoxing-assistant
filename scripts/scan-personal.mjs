// 「别人装了会不会看到我的数据」——把仓库里所有可能泄漏个人身份/课程的字面量扫一遍。
// 不是只看密钥扫描（它不认课程名）。
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const NEEDLES = [
  // 只放「能认出是谁」的串：课程名 / 教师名 / 真实姓名 / 校名 / 主机名
  '氢能',
  '陈星星',
  '吴秀红',
  '宋艳艳',
  '刘昊龙',
  '辽宁科技',
  'LAPTOP-NQ70RSVC',
];

const SKIP_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  '_launcher-stage',
  '.cxstudy-tmp',
  '.cxstudy-evidence',   // 本机播放取证：含主机名，属运行期数据，不入包
  '.cxstudy-questions',
  '.preview',
  '.probe',
  '.probe-tmp',
]);
const SELF = 'scripts/scan-personal.mjs'; // 特征串自己就在这个文件里，必须排除
const EXTS = new Set(['.mjs', '.js', '.cs', '.json', '.md', '.txt', '.ps1', '.bat', '.html', '.css', '.yml', '.yaml']);

const hits = [];
function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (SKIP_DIRS.has(e.name)) continue;
      walk(p);
      continue;
    }
    if (!EXTS.has(path.extname(p).toLowerCase())) continue;
    if (path.relative(ROOT, p).split(path.sep).join('/') === SELF) continue;
    let t;
    try {
      t = fs.readFileSync(p, 'utf8');
    } catch {
      continue;
    }
    for (const n of NEEDLES) {
      if (t.includes(n)) hits.push({ file: path.relative(ROOT, p), needle: n });
    }
  }
}
walk(ROOT);

console.log(`扫描 ${NEEDLES.length} 个特征串`);
if (!hits.length) {
  console.log('✓ 仓库里没有个人信息/个人课程的字面量');
} else {
  for (const h of hits) console.log(`✗ ${h.file}  命中「${h.needle}」`);
}
process.exit(hits.length ? 1 : 0);
