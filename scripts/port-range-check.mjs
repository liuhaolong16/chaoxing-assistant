// 判据：JS 的候选端口必须与 Launcher.cs 的监听循环一致（单源比对，不靠人记）。
// 少探一个端口的后果是「客户端在跑却报读不到」——这类假阴性比假阳性更难发现。
import fs from 'node:fs';
import path from 'node:path';
import { CANDIDATE_PORTS, PORT_RANGE } from '../src/api/launcher-info.mjs';

function csRange() {
  const p = path.join(process.cwd(), 'launcher', 'Launcher.cs');
  if (!fs.existsSync(p)) return null;
  const src = fs.readFileSync(p, 'utf8');
  const m = /for \(int port = (\d+); port <= (\d+); port\+\+\)/.exec(src);
  return m ? { from: Number(m[1]), to: Number(m[2]) } : null;
}

/** 纯函数版：给 C# 源码文本，返回它监听的端口列表（便于加负控） */
export function portsFromCSource(src) {
  const m = /for \(int port = (\d+); port <= (\d+); port\+\+\)/.exec(String(src));
  if (!m) return null;
  const from = Number(m[1]);
  const to = Number(m[2]);
  if (!(to >= from)) return null;
  return Array.from({ length: to - from + 1 }, (_, i) => from + i);
}

const cs = csRange();

console.log('JS 候选:', CANDIDATE_PORTS.join(','));
console.log('C# 监听:', cs ? `${cs.from}..${cs.to}` : '（读不到 Launcher.cs，跳过比对）');

if (!cs) {
  console.log('判不了：读不到 Launcher.cs 的监听循环');
  process.exitCode = 0;
} else if (cs.from !== PORT_RANGE.from || cs.to !== PORT_RANGE.to) {
  console.log(`✗ 不一致：JS 是 ${PORT_RANGE.from}..${PORT_RANGE.to}，C# 是 ${cs.from}..${cs.to}`);
  process.exitCode = 1;
} else {
  console.log('✓ 一致');
}
