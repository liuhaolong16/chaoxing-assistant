// 子命令 `--help` 的行为探针。
//
// 为什么单独立一道门：2026-12-02 第二次外部评审实测
//   `cxa play --help`   → 报「需要 --cid 与 --clz」并 exit 1（把 --help 当普通参数吞掉）
//   `cxa courses --help`→ **真的去查了接口**（有副作用！）
// 用户最常做的求助动作反而触发真实动作，这是硬伤，而且只靠人看 help 文案发现不了。
//
// 判据（对每个代表命令）：exit 0、输出里出现 `cxa <cmd>`、**没有出现**「需要 --」这种缺参报错。
import { spawnSync } from 'node:child_process';

const CMDS = ['play', 'courses', 'chapters', 'check', 'materials', 'exams'];
const results = [];

for (const cmd of CMDS) {
  const r = spawnSync(process.execPath, ['src/cli.mjs', cmd, '--help'], { encoding: 'utf8', timeout: 60000 });
  const out = `${r.stdout || ''}${r.stderr || ''}`;
  const problems = [];
  if (r.status !== 0) problems.push(`exit=${r.status}`);
  if (!out.includes(`cxa ${cmd}`)) problems.push('输出里没有这条命令的用法');
  if (/需要 --|缺少 --/.test(out)) problems.push('把 --help 当普通参数、报了缺参');
  results.push({ cmd, ok: problems.length === 0, problems });
  console.log(`${problems.length === 0 ? '✓' : '✗'} cxa ${cmd} --help${problems.length ? `  ← ${problems.join('；')}` : ''}`);
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} 通过`);
process.exit(failed.length ? 1 : 0);
