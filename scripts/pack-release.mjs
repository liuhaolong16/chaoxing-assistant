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
import { writeZip } from './lib/zip-write.mjs';

const ROOT = process.cwd();
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const version = pkg.version;
const DIST = path.join(ROOT, 'dist');
const OUT = path.join(DIST, 'release', version);

const setup = path.join(DIST, `cxstudy-setup-${version}.exe`);
const zip = path.join(DIST, `cxstudy-launcher-${version}.zip`);
const offline = path.join(DIST, `chaoxing-assistant-${version}-offline.zip`);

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
// 允许「dist 根没有、但上次已经发布到 dist/release/<ver>/」的情况：重跑 pack-release 不该失败。
const offlineInOut = path.join(OUT, `chaoxing-assistant-${version}-offline.zip`);
if (!fs.existsSync(offline) && !fs.existsSync(offlineInOut)) {
  fail(`dist 里没有 chaoxing-assistant-${version}-offline.zip —— 先跑 node scripts/make-offline-zip.mjs`);
}
for (const f of ['LICENSE', 'COMMERCIAL.md', 'NOTICE.md', 'COMMERCIAL-LICENSE-TEMPLATE.md', 'licenses/NODE-LICENSE.txt']) {
  if (!fs.existsSync(path.join(ROOT, f))) fail(`仓库里缺授权文件 ${f}`);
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

// 清场前先保住「唯一一份」离线包（它就住在 OUT 里，直接 rmSync(OUT) 会把它删掉）。
const stash = path.join(DIST, `.offline-stash-${version}.zip`);
const offlineInOutBefore = path.join(OUT, `chaoxing-assistant-${version}-offline.zip`);
if (fs.existsSync(offlineInOutBefore) && !fs.existsSync(offline)) {
  fs.mkdirSync(DIST, { recursive: true });
  fs.copyFileSync(offlineInOutBefore, stash);
}
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
if (fs.existsSync(stash)) {
  fs.copyFileSync(stash, path.join(OUT, `chaoxing-assistant-${version}-offline.zip`));
  fs.rmSync(stash, { force: true });
  console.log('✓ 复用发布目录里已有的离线包（未重新生成）');
}

for (const f of [setup, zip, offline]) {
  const dest = path.join(OUT, path.basename(f));
  if (fs.existsSync(f) && path.resolve(f) !== path.resolve(dest)) fs.copyFileSync(f, dest);
}

// **只留一份**：dist 根的离线包副本删掉，避免「同名两个、哈希不同」。
// 保留发布目录那份（SHA256SUMS 校验的就是它）。
if (fs.existsSync(offline)) {
  fs.rmSync(offline, { force: true });
  console.log('✓ 已删除 dist 根的离线包副本（只保留 dist/release/<ver>/ 那份）');
}

// 授权文件随发布目录一起发；否则下载者只拿到 exe，看不到条款。
for (const f of ['LICENSE', 'COMMERCIAL.md', 'NOTICE.md', 'COMMERCIAL-LICENSE-TEMPLATE.md']) {
  fs.copyFileSync(path.join(ROOT, f), path.join(OUT, f));
}
fs.mkdirSync(path.join(OUT, 'licenses'), { recursive: true });
fs.copyFileSync(path.join(ROOT, 'licenses', 'NODE-LICENSE.txt'), path.join(OUT, 'licenses', 'NODE-LICENSE.txt'));

const install = `# 超星小助手 ${version} · 安装说明

> 一个桌面客户端 + 一套本地 CLI/MCP。**只在你自己的电脑上跑**，用你自己的 Chrome/Edge 和登录态。
> 不做代签到、不代写作业、不代考；能做的只有「读」和「真实播放」。
> 如果接手的是 AI，先读同目录的 \`AI-START-HERE.md\`。

## 〇、先选对包（发错会装不上）

| 包 | 给谁 | 里面是什么 |
|---|---|---|
| \`chaoxing-assistant-${version}-windows.zip\` | **普通 Windows 用户** | 一个文件：\`cxstudy-setup-${version}.exe\` + 说明；双击安装，**不用装 Node** |
| \`cxstudy-setup-${version}.exe\` | 普通 Windows 用户 | 安装器本体；和上面那个 zip 二选一 |
| \`cxstudy-launcher-${version}.zip\` | 不想写注册表的人 | 绿色版，解压双击 \`Launcher.exe\` |
| \`chaoxing-assistant-${version}-offline.zip\` | AI / 开发者 / macOS / Linux | **源码 + CLI**，不含 exe；解压后 \`node src/cli.mjs\` |

## 一、装（两种任选）

### A. 安装包（推荐给普通用户）
1. 双击 \`cxstudy-setup-${version}.exe\`（或 \`...-windows.zip\` 里的那个）
2. 安装目录默认探测 **D 盘 → E 盘**；都没有才回退 C 盘并在界面提示
3. 要指定目录：\`cxstudy-setup-${version}.exe --silent --dest <你的目录>\`
4. 装完桌面会有「超星小助手」快捷方式

### B. 绿色包（不写注册表）
1. 解压 \`cxstudy-launcher-${version}.zip\`
2. 双击里面的 \`Launcher.exe\`

### C. 源码 / CLI（给 AI 或非 Windows）
1. 解压 \`chaoxing-assistant-${version}-offline.zip\`
2. 在包根目录跑 \`node src/cli.mjs --version\`；要全局命令就 \`install.cmd\` / \`npm i -g .\`
3. **不要** \`npm i -g cxstudy-toolkit\`：registry 上是 0.13.0 旧版

## 二、第一次用

1. 打开客户端 → 点「登录/重登」→ 用手机学习通 App 扫码（或选「保存账号密码」，本机 DPAPI 加密）
2. 课程下拉会自动读到你的课；选中后自动记下 cid/clz
3. 点「开始挂课」→ 默认后台静音播放，进度会写进「守护状态」

## 三、可选：让 AI 接管

装好之后，AI 侧有三条入口（任选）：

- **CLI**：\`cxa doctor --full\`、\`cxa today\`、\`cxa play ...\`
- **MCP**：宿主里注册 \`<安装目录>\\toolkit\\mcp\\server.mjs\`（stdio），会多出 \`cx_*\` 工具
- **客户端状态**：\`cxa agent --json\` 能看到版本 / pid / 已选课 / cli 路径

> 一键安装不会把 \`cxa\` 加到 PATH。没配 PATH 就用
> \`"<安装目录>\\runtime\\node.exe" "<安装目录>\\toolkit\\src\\cli.mjs"\` 替换下面所有 \`cxa\`。
> 安装目录默认 \`D:\\DeepSeek\\cxstudy-app\`；找不到就看桌面快捷方式的「属性 → 起始位置」。

### 回传（可选，默认关）
默认只写本地 \`%LOCALAPPDATA%\\cxstudy-assistant\\launcher-events.jsonl\`，不联网。
想推到自己的端点：\`cxa push set https://你的地址/hook\`，或让 AI 自己配（\`cxa agent --json\` 里有 \`pushCli\` 字段）。
**地址只存本机，不内置、不进报告。**

### 手机提醒 / 推送（可选，默认关）

默认 \`notify\` 通道是 \`file\`：只写本机 \`%USERPROFILE%\\.cxstudy-toolkit\\outbox.jsonl\`，**不会弹手机**。
要让上课/作业到点弹到手机，按这四步：

1. 先看 \`toolkit\\docs\\PUSH-GUIDE.md\`：iPhone 用 Bark，Android / 微信用 PushPlus。
2. 配自己的通道并当场真发一条：\`cxa notify setup --channel pushplus --key <你的token>\`。
3. 复验：\`cxa notify test\`。**手机真的收到才算通**，HTTP 2xx 不算。
4. 先手动跑 \`cxa remind --tick --window 70\` 看内容；装计划任务前必须你同意。要真装：
   \`node scripts\\install-remind.mjs --from 07:00 --to 19:30 --every 30\` 先预演，同意后加 \`--yes\`；
   \`cxa remind --schedule windows\` 只打印命令，不执行。不想后台就导手机日历：
   \`cxa schedule --ics <目录> --alarm 20\`。

token 只存本机，不随包分发；每个用户用自己的通道，不能共用作者的 token。
完整步骤见 \`toolkit\\docs\\PUSH-GUIDE.md\`，两条路对比见 \`REMIND-DELIVERY.md\`。

## 四、校验

\`\`\`
certutil -hashfile cxstudy-setup-${version}.exe SHA256
certutil -hashfile chaoxing-assistant-${version}-offline.zip SHA256
\`\`\`
与 \`SHA256SUMS.txt\` 里对应那一行对比，一致再用。**离线 zip 也在校验清单里**。

## 五、已知限制（先看，别踩）

- **没有代码签名**：Windows 可能弹 SmartScreen「未知发布者」，点「更多信息 → 仍要运行」。要消掉得买证书签名。
- **客户端开着时安装器不替换 exe**（只更新 BUILD-INFO，版本号对但功能没变）→ **先关客户端再装**，装完核对 exe 时间戳。
- 第一次启动会问「要不要配回传地址」，只问一次；静默场景加 \`--no-firstrun\`。
- 浏览器动作只用本机真实 Chrome/Edge；虚拟桌面/沙箱/云桌面里会拒绝启动。

## 六、授权（先看）

个人自用免费。对外分发、机构部署、商业售卖、SaaS、白标/OEM，必须先取得作者书面授权，
并展示授权编号和署名声明。

- “LICENSE”：授权条款
- “COMMERCIAL.md”：授权类型、申请流程、报价原则
- “NOTICE.md”：版权、第三方许可证、无隶属关系
- “COMMERCIAL-LICENSE-TEMPLATE.md”：商业授权书模板

0.23.3 及之前以 MIT 发布的副本继续适用 MIT；MIT 许可证不可撤回。

## 七、卸载

控制面板卸载，或删除安装目录；数据目录 \`%LOCALAPPDATA%\\cxstudy-assistant\` 可保留（挂课进度在里面）。
`;

fs.writeFileSync(path.join(OUT, 'INSTALL.md'), install, 'utf8');

// Windows 一键包：只放安装器 + 说明，给“只会双击”的人。源码离线包保持轻量，不背 33MB exe。
const winName = `chaoxing-assistant-${version}-windows.zip`;
const winDir = `chaoxing-assistant-${version}-windows`;
const winReadme = `超星小助手 ${version} · Windows 一键安装包
========================================

这个包只有一个作用：让普通 Windows 用户双击就能装。

## 怎么装

1. 解压本 zip。
2. 双击 ${winDir}\\cxstudy-setup-${version}.exe。
3. 安装器默认装到 D 盘（没有就 E 盘）；要指定目录用：
   cxstudy-setup-${version}.exe --silent --dest <你的目录>
4. 装完桌面出现「超星小助手」，双击它。

不需要装 Node，安装器自带运行环境。

## 可选：手机提醒 / 推送

装完先打开客户端登录。默认**不推送**，只写本机 outbox；要让上课/作业到点弹到手机：

1. 先看 \`toolkit\\docs\\PUSH-GUIDE.md\`（iPhone 用 Bark，Android / 微信用 PushPlus）。
2. 用自己的 token 配通道：\`cxa notify setup --channel pushplus --key <你的token>\`。
3. \`cxa notify test\`，手机真的收到才算通。
4. \`cxa remind --tick --window 70\` 看内容；装计划任务前先问你的 AI，要装就预演：
   \`node scripts\\install-remind.mjs --from 07:00 --to 19:30 --every 30\`，同意后加 \`--yes\`；
   不要时用手机日历：\`cxa schedule --ics <目录> --alarm 20\`。

一键安装不会把 \`cxa\` 加到 PATH。没配 PATH 就用
\`"<安装目录>\\runtime\\node.exe" "<安装目录>\\toolkit\\src\\cli.mjs"\` 替换上面的 \`cxa\`。
安装目录默认 \`D:\\DeepSeek\\cxstudy-app\`。

让 AI 接手：先读 \`AI-START-HERE.md\`；装完后也可以读 \`toolkit\\docs\\AI-安装引导.md\`。

## 授权

个人自用免费。对外分发、机构部署、商业售卖、SaaS、白标/OEM，必须先取得作者书面授权，
并展示授权编号和署名声明。安装后可在安装目录的 “toolkit\\LICENSE”、“toolkit\\COMMERCIAL.md”
看到完整条款；本 zip 也附了 “LICENSE”、“COMMERCIAL.md”、“NOTICE.md” 和授权书模板。

0.23.3 及之前以 MIT 发布的副本继续适用 MIT；MIT 许可证不可撤回。

## 注意

- Windows 可能弹 SmartScreen「未知发布者」→ 更多信息 → 仍要运行（没有代码签名）。
- 装之前先关掉正在运行的「超星小助手」，否则 exe 不会被替换。
- 这个包是安装器；装完后 \`<安装目录>\\toolkit\` 里有 CLI / MCP，AI 可用
  \`"<安装目录>\\runtime\\node.exe" "<安装目录>\\toolkit\\src\\cli.mjs"\` 调用。
  要给 macOS/Linux 或不想安装，拿 \`chaoxing-assistant-${version}-offline.zip\`。

SHA256 见发布目录（本 zip 的上一级）里的 SHA256SUMS.txt —— 它不在 zip 内，
因为清单要包含这个 zip 自己的哈希。只拿到 zip 时可用系统自带命令自算：

    certutil -hashfile chaoxing-assistant-${version}-windows.zip SHA256

再与发布页上 SHA256SUMS.txt 里对应那一行对比。
`;

writeZip(path.join(OUT, winName), [
  { name: `${winDir}/README-FIRST.txt`, data: `\uFEFF${winReadme}` },
  { name: `${winDir}/INSTALL.md`, data: install },
  { name: `${winDir}/AI-START-HERE.md`, data: fs.readFileSync(path.join(ROOT, 'docs', 'AI-START-HERE.md')) },
  { name: `${winDir}/docs/PUSH-GUIDE.md`, data: fs.readFileSync(path.join(ROOT, 'docs', 'PUSH-GUIDE.md')) },
  { name: `${winDir}/docs/AI-安装引导.md`, data: fs.readFileSync(path.join(ROOT, 'docs', 'AI-安装引导.md')) },
  { name: `${winDir}/LICENSE`, data: fs.readFileSync(path.join(ROOT, 'LICENSE')) },
  { name: `${winDir}/COMMERCIAL.md`, data: fs.readFileSync(path.join(ROOT, 'COMMERCIAL.md')) },
  { name: `${winDir}/NOTICE.md`, data: fs.readFileSync(path.join(ROOT, 'NOTICE.md')) },
  { name: `${winDir}/COMMERCIAL-LICENSE-TEMPLATE.md`, data: fs.readFileSync(path.join(ROOT, 'COMMERCIAL-LICENSE-TEMPLATE.md')) },
  { name: `${winDir}/licenses/NODE-LICENSE.txt`, data: fs.readFileSync(path.join(ROOT, 'licenses', 'NODE-LICENSE.txt')) },
  { name: `${winDir}/cxstudy-setup-${version}.exe`, data: fs.readFileSync(setup) },
]);

const files = fs.readdirSync(OUT)
  .filter((f) => f !== 'SHA256SUMS.txt' && fs.statSync(path.join(OUT, f)).isFile())
  .sort();
files.push('licenses/NODE-LICENSE.txt');
const sums = files.map((f) => `${sha256(path.join(OUT, f))}  ${f}`).join('\n') + '\n';
fs.writeFileSync(path.join(OUT, 'SHA256SUMS.txt'), sums, 'utf8');

console.log(`\n✓ 发布包已生成：${OUT}`);
for (const f of [...files, 'SHA256SUMS.txt']) {
  console.log(`  ${f}  ${mb(path.join(OUT, f))}`);
}
console.log('\n下一步（需要你的账号）：把这个目录里的文件上传到 GitHub Release 或你的站点。');
