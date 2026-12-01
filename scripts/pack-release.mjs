#!/usr/bin/env node
/**
 * 生成发布包（GitHub Release 形态）：一个目录里放「安装包 + 绿色包 + 校验和 + 一页安装说明」。
 *
 * 只做产物与清单，**不碰你的账号**：上传需要你自己来（GitHub Release / 自己的站点）。
 *
 * 用法：
 *   node scripts/pack-release.mjs              用 dist 里能对上的版本号打包
 *   node scripts/pack-release.mjs --check      只校验 dist 里有没有当前版本的产物
 *
 * 产物落在 dist/release/<version>/（D 盘，不落 C）。
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';

const ROOT = process.cwd();
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const version = pkg.version;
const DIST = path.join(ROOT, 'dist');
const OUT = path.join(DIST, 'release', version);

const setup = path.join(DIST, `cxstudy-setup-${version}.exe`);
const zip = path.join(DIST, `cxstudy-launcher-${version}.zip`);

const checkOnly = process.argv.includes('--check');

function fail(msg) {
  console.error(`✖ ${msg}`);
  process.exit(1);
}

if (!fs.existsSync(setup)) {
  fail(`dist 里没有 cxstudy-setup-${version}.exe —— 先跑 node scripts/build-launcher.mjs`);
}
if (!fs.existsSync(zip)) {
  fail(`dist 里没有 cxstudy-launcher-${version}.zip —— 先跑 node scripts/build-launcher.mjs`);
}

const mb = (f) => `${(fs.statSync(f).size / 1024 / 1024).toFixed(1)} MB`;
const sha256 = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');

/**
 * 从 zip 里读一个条目（零依赖，只解 store/deflate）。
 * 需要它是为了让产物门能真读到 BUILD-INFO —— 从 exe 里扫明文会永远读不到，那是假绿。
 */
function readZipEntry(zipPath, suffix) {
  const buf = fs.readFileSync(zipPath);
  // 找 EOCD（从尾部往前）
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return null;
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let i = 0; i < count; i += 1) {
    if (buf.readUInt32LE(p) !== 0x02014b50) return null;
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const cmtLen = buf.readUInt16LE(p + 32);
    const localOff = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    if (name.endsWith(suffix)) {
      const lNameLen = buf.readUInt16LE(localOff + 26);
      const lExtraLen = buf.readUInt16LE(localOff + 28);
      const dataStart = localOff + 30 + lNameLen + lExtraLen;
      const raw = buf.subarray(dataStart, dataStart + compSize);
      const out = method === 0 ? raw : zlib.inflateRawSync(raw);
      return out.toString('utf8');
    }
    p += 46 + nameLen + extraLen + cmtLen;
  }
  return null;
}

console.log(`版本 ${version}`);
console.log(`  安装包 ${path.basename(setup)} ${mb(setup)}`);
console.log(`  绿色包 ${path.basename(zip)} ${mb(zip)}`);

if (checkOnly) {
  // 产物门：包内 BUILD-INFO.pkgVersion 必须与 package.json 一致。
  //
  // 为什么从 zip 读而不是从 exe 读：setup.exe 是人造打包器，BUILD-INFO 在它里面**不是明文**，
  // 早先版本用 latin1 扫 exe 找 "pkgVersion"，结果永远读不到 → 打成「未读到，跳过」= 假绿。
  // zip 里 BUILD-INFO.json 是明文条目，能真读、真比。
  const info = readZipEntry(zip, 'BUILD-INFO.json');
  if (!info) {
    fail('绿色包里读不到 BUILD-INFO.json —— 产物不完整，不能发');
  }
  let pkgVersion = '';
  try {
    pkgVersion = JSON.parse(info).pkgVersion || '';
  } catch {
    fail('BUILD-INFO.json 不是合法 JSON');
  }
  if (!pkgVersion) fail('BUILD-INFO.json 里没有 pkgVersion 字段');
  if (pkgVersion !== version) {
    fail(`包内 pkgVersion=${pkgVersion}，与 package.json 的 ${version} 不一致`);
  }
  console.log(`✓ 产物与版本一致（包内 pkgVersion=${pkgVersion}）`);
  process.exit(0);
}

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

for (const f of [setup, zip]) {
  fs.copyFileSync(f, path.join(OUT, path.basename(f)));
}

const files = fs.readdirSync(OUT).filter((f) => f !== 'SHA256SUMS.txt' && f !== 'INSTALL.md').sort();
const sums = files.map((f) => `${sha256(path.join(OUT, f))}  ${f}`).join('\n') + '\n';
fs.writeFileSync(path.join(OUT, 'SHA256SUMS.txt'), sums, 'utf8');

const install = `# 超星小助手 ${version} · 安装说明

> 一个桌面客户端 + 一套本地 CLI/MCP。**只在你自己的电脑上跑**，用你自己的 Chrome/Edge 和登录态。
> 不做代签到、不代写作业、不代考；能做的只有「读」和「真实播放」。

## 一、装（两种任选）

### A. 安装包（推荐）
1. 双击 \`cxstudy-setup-${version}.exe\`
2. 安装目录默认探测 **D 盘 → E 盘**；都没有才回退 C 盘并在界面提示
3. 要指定目录：\`cxstudy-setup-${version}.exe --silent --dest D:\\DeepSeek\\cxstudy-app\\cxstudy-assistant\`
4. 装完桌面会有「超星小助手」快捷方式

### B. 绿色包（不写注册表）
1. 解压 \`cxstudy-launcher-${version}.zip\`
2. 双击里面的 \`Launcher.exe\`

## 二、第一次用

1. 打开客户端 → 点「登录/重登」→ 用手机学习通 App 扫码（或选「保存账号密码」，本机 DPAPI 加密）
2. 课程下拉会自动读到你的课；选中后自动记下 cid/clz
3. 点「开始挂课」→ 默认后台静音播放，进度会写进「守护状态」

## 三、可选：让 AI 接管

装好之后，AI 侧有三条入口（任选）：

- **CLI**：\`cxa doctor --full\`、\`cxa today\`、\`cxa play ...\`
- **MCP**：宿主里注册 \`<安装目录>\\toolkit\\mcp\\server.mjs\`（stdio），会多出 \`cx_*\` 工具
- **客户端状态**：\`cxa agent --json\` 能看到版本 / pid / 已选课 / cli 路径

### 回传（可选，默认关）
默认只写本地 \`%LOCALAPPDATA%\\cxstudy\\launcher-events.jsonl\`，不联网。
想推到自己的端点：\`cxa push set https://你的地址/hook\`，或让 AI 自己配（\`cxa agent --json\` 里有 \`pushCli\` 字段）。
**地址只存本机，不内置、不进报告。**

## 四、校验

\`\`\`
certutil -hashfile cxstudy-setup-${version}.exe SHA256
\`\`\`
与 \`SHA256SUMS.txt\` 里那一行对比，一致再用。

## 五、已知限制（先看，别踩）

- **没有代码签名**：Windows 可能弹 SmartScreen「未知发布者」，点「更多信息 → 仍要运行」。要消掉得买证书签名。
- **客户端开着时安装器不替换 exe**（只更新 BUILD-INFO，版本号对但功能没变）→ **先关客户端再装**，装完核对 exe 时间戳。
- 第一次启动会问「要不要配回传地址」，只问一次；静默场景加 \`--no-firstrun\`。
- 浏览器动作只用本机真实 Chrome/Edge；虚拟桌面/沙箱/云桌面里会拒绝启动。

## 六、卸载

控制面板卸载，或删除安装目录；数据目录 \`%LOCALAPPDATA%\\cxstudy\` 可保留（挂课进度在里面）。
`;

fs.writeFileSync(path.join(OUT, 'INSTALL.md'), install, 'utf8');

console.log(`\n✓ 发布包已生成：${OUT}`);
for (const f of [...files, 'SHA256SUMS.txt', 'INSTALL.md']) {
  console.log(`  ${f}  ${mb(path.join(OUT, f))}`);
}
console.log('\n下一步（需要你的账号）：把这个目录里的文件上传到 GitHub Release 或你的站点。');
