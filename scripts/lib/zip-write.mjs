/**
 * 零依赖 ZIP 写入器（只用 node:zlib）。
 *
 * 为什么自己写：Windows PowerShell 5.1 的 `Compress-Archive` 会把条目分隔符写成**反斜杠**
 * （`chaoxing-assistant-0.16.1\docs\API.md`），而 ZIP 规范（APPNOTE 4.4.17.1）要求正斜杠。
 * 结果是在 Linux/macOS 上 `unzip` 解出一堆名字里带 `\` 的平铺文件，离线包直接不可用。
 * 本机实测：0.16.1 的 268 个条目 **268 个**都是反斜杠。
 *
 * 所以这里不用任何平台的压缩工具，产出与操作系统无关：
 *   - 分隔符固定 `/`，通用标志位 bit 11（UTF-8）常开；
 *   - 时间戳固定（2020-01-01 00:00），同样内容两次打包字节一致；
 *   - deflate（method 8）+ 自算 CRC32。
 *
 * 只支持 store/deflate 与单盘、无加密、无 zip64（本项目产物远小于 4GB）。
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

/* ---------------------------------------------------------------- CRC32 */

const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c;
  }
  return t;
})();

/** 标准 CRC-32（IEEE 802.3），与 ZIP 用的那个一致。 */
export function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = (c >>> 8) ^ CRC_TABLE[(c ^ buf[i]) & 0xff];
  return (c ^ -1) >>> 0;
}

/* ---------------------------------------------------------------- 常量 */

// 固定时间戳：2020-01-01 00:00:00，保证「同样内容 → 同样字节」
const DOS_TIME = 0;
const DOS_DATE = ((2020 - 1980) << 9) | (1 << 5) | 1;
const FLAG_UTF8 = 0x0800;

/** 把条目名规范化成 ZIP 要的形式，并在出现反斜杠/绝对路径时直接报错（不静默修正）。 */
export function normalizeEntryName(name) {
  const n = String(name);
  if (n.includes('\\')) {
    throw new Error(`条目名含反斜杠（ZIP 规范要求 /）：${n}`);
  }
  if (n.startsWith('/') || /^[A-Za-z]:/.test(n)) {
    throw new Error(`条目名必须是相对路径：${n}`);
  }
  if (n.split('/').some((seg) => seg === '..')) {
    throw new Error(`条目名不能跳出根目录：${n}`);
  }
  return n;
}

/* ---------------------------------------------------------------- 写 */

/**
 * 写一个 zip。
 * @param {string} outPath 输出路径
 * @param {Array<{name: string, data: Buffer|string}>} entries 条目（目录请以 / 结尾传空 data）
 */
export function writeZip(outPath, entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;

  const seen = new Set();
  for (const e of entries) {
    const name = normalizeEntryName(e.name);
    if (seen.has(name)) throw new Error(`条目名重复：${name}`);
    seen.add(name);

    const isDir = name.endsWith('/');
    const raw = isDir ? Buffer.alloc(0) : Buffer.isBuffer(e.data) ? e.data : Buffer.from(String(e.data ?? ''), 'utf8');
    const crc = crc32(raw);
    const deflated = raw.length ? zlib.deflateRawSync(raw, { level: 9 }) : Buffer.alloc(0);
    // 压不动就别压（小文件常见）。按压缩后大小决定，不用猜。
    const useDeflate = deflated.length > 0 && deflated.length < raw.length;
    const body = useDeflate ? deflated : raw;
    const method = useDeflate ? 8 : 0;
    const nameBuf = Buffer.from(name, 'utf8');

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(FLAG_UTF8, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28); // extra len
    locals.push(local, nameBuf, body);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(0x031e, 4); // made by: unix, 3.0
    central.writeUInt16LE(20, 6); // version needed
    central.writeUInt16LE(FLAG_UTF8, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(DOS_TIME, 12);
    central.writeUInt16LE(DOS_DATE, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30); // extra
    central.writeUInt16LE(0, 32); // comment
    central.writeUInt16LE(0, 34); // disk
    central.writeUInt16LE(0, 36); // internal attrs
    const mode = isDir ? 0o40755 : 0o100644;
    central.writeUInt32LE(((mode << 16) >>> 0), 38);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuf);

    offset += local.length + nameBuf.length + body.length;
  }

  const centralBuf = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  fs.writeFileSync(outPath, Buffer.concat([...locals, centralBuf, eocd]));
  return { count: entries.length, bytes: fs.statSync(outPath).size };
}

/* ---------------------------------------------------------------- 读（只用于自检） */

/**
 * 读中央目录，返回条目名与解压后大小。用于打包后立刻自检，不依赖平台的 unzip。
 * @returns {Array<{name: string, size: number, method: number}>}
 */
export function readZipEntries(zipPath) {
  const buf = fs.readFileSync(zipPath);
  // EOCD 在末尾，注释最长 65535
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('不是合法 zip：找不到 EOCD');

  const count = buf.readUInt16LE(eocd + 10);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  const out = [];
  let p = cdOffset;
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error(`中央目录第 ${i} 项签名不对`);
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOffset = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString('utf8');
    out.push({ name, size, method, localOffset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

/**
 * 解压到目录（只用 node:zlib）。
 *
 * 为什么需要：`cx_install` 得能解自己的包；而「用系统的 unzip」正是之前让离线包坏掉
 * 却没被发现的原因（Windows 上 Compress-Archive 写反斜杠，本地解压照样"成功"）。
 *
 * 安全：条目名必须是相对路径且不含 `..`，解开后也不允许落到 destDir 之外。
 * @returns {{files: number, bytes: number}}
 */
export function extractZip(zipPath, destDir) {
  const buf = fs.readFileSync(zipPath);
  const root = path.resolve(destDir);
  fs.mkdirSync(root, { recursive: true });

  let files = 0;
  let bytes = 0;
  for (const e of readZipEntries(zipPath)) {
    const name = normalizeEntryName(e.name);
    const target = path.resolve(root, name);
    if (target !== root && !target.startsWith(root + path.sep)) {
      throw new Error(`条目试图写到目标目录之外：${name}`);
    }
    if (name.endsWith('/')) {
      fs.mkdirSync(target, { recursive: true });
      continue;
    }
    const p = e.localOffset;
    if (buf.readUInt32LE(p) !== 0x04034b50) throw new Error(`本地头签名不对：${name}`);
    const nameLen = buf.readUInt16LE(p + 26);
    const extraLen = buf.readUInt16LE(p + 28);
    const start = p + 30 + nameLen + extraLen;
    const raw = buf.subarray(start, start + (e.size === 0 ? 0 : buf.readUInt32LE(p + 18)));
    const data = e.method === 8 ? zlib.inflateRawSync(raw) : Buffer.from(raw);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, data);
    files++;
    bytes += data.length;
  }
  return { files, bytes };
}
