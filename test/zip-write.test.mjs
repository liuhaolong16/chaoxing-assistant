/**
 * zip-write 的判据。
 *
 * 关键不是「文件生成了」，而是：
 *   1. 条目分隔符是 `/`（不是 `\`）—— 这是 Compress-Archive 踩过的坑，Linux/macOS 直接解不开；
 *   2. 解压出来的字节与写进去的逐字节一致（含 UTF-8 中文名与二进制内容）；
 *   3. 非法输入会**报错**，不静默修正（反斜杠 / `..` / 重名）。
 *
 * 校验器是**独立实现**（本文件里自己走一遍本地文件头），不复用 zip-write 的 readZipEntries，
 * 否则就是「用同一份逻辑验证自己」。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

import { writeZip, readZipEntries, crc32, extractZip } from '../scripts/lib/zip-write.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP = process.env.CXA_TEST_TMP || path.join(ROOT, '.cxstudy-tmp', 'zip-test');

function tmpFile(name) {
  fs.mkdirSync(TMP, { recursive: true });
  return path.join(TMP, name);
}

/** 独立的最小 zip 读取器：只走本地文件头，够用来对账。 */
function parseLocalHeaders(zipPath) {
  const buf = fs.readFileSync(zipPath);
  const out = [];
  let p = 0;
  while (p + 4 <= buf.length && buf.readUInt32LE(p) === 0x04034b50) {
    const method = buf.readUInt16LE(p + 8);
    const csize = buf.readUInt32LE(p + 18);
    const nameLen = buf.readUInt16LE(p + 26);
    const extraLen = buf.readUInt16LE(p + 28);
    const name = buf.subarray(p + 30, p + 30 + nameLen).toString('utf8');
    const dataStart = p + 30 + nameLen + extraLen;
    const body = buf.subarray(dataStart, dataStart + csize);
    const data = method === 8 ? zlib.inflateRawSync(body) : Buffer.from(body);
    out.push({ name, method, data });
    p = dataStart + csize;
  }
  return out;
}

test('CRC32 与已知值对齐', () => {
  assert.equal(crc32(Buffer.from('123456789')), 0xcbf43926);
  assert.equal(crc32(Buffer.alloc(0)), 0);
});

test('写出 → 独立解析：名字、分隔符、内容都对得上', () => {
  const out = tmpFile('roundtrip.zip');
  const text = Buffer.from('# 标题\n中文内容\n', 'utf8');
  const bin = Buffer.from([0, 1, 2, 250, 251, 255]);
  writeZip(out, [
    { name: 'cxstudy-assistant/README.md', data: text },
    { name: 'cxstudy-assistant/src/binary.bin', data: bin },
    { name: 'cxstudy-assistant/空目录/', data: '' },
  ]);

  const parsed = parseLocalHeaders(out);
  assert.equal(parsed.length, 3);

  // 这是本次修的核心：不允许出现反斜杠
  for (const e of parsed) {
    assert.equal(e.name.includes('\\'), false, `条目名含反斜杠：${e.name}`);
  }
  assert.deepEqual(parsed.map((e) => e.name), [
    'cxstudy-assistant/README.md',
    'cxstudy-assistant/src/binary.bin',
    'cxstudy-assistant/空目录/',
  ]);
  assert.equal(parsed[0].data.toString('utf8'), text.toString('utf8'));
  assert.deepEqual([...parsed[1].data], [...bin], '二进制内容必须逐字节一致');
  assert.equal(parsed[2].data.length, 0);
});

test('中央目录与本地头一致（EOCD 条目数、名字集合）', () => {
  const out = tmpFile('central.zip');
  writeZip(out, [
    { name: 'a/1.txt', data: 'one' },
    { name: 'a/b/2.txt', data: 'two' },
  ]);
  const central = readZipEntries(out);
  const local = parseLocalHeaders(out);
  assert.equal(central.length, local.length);
  assert.deepEqual(central.map((e) => e.name), local.map((e) => e.name));
  for (const c of central) {
    assert.equal(c.name.includes('\\'), false);
  }
});

test('同样内容 → 同样字节（时间戳固定，可复现）', () => {
  const a = tmpFile('det-a.zip');
  const b = tmpFile('det-b.zip');
  const entries = [
    { name: 'x/y.txt', data: 'same' },
    { name: 'x/z.txt', data: 'bytes' },
  ];
  writeZip(a, entries);
  writeZip(b, entries);
  assert.equal(fs.readFileSync(a).equals(fs.readFileSync(b)), true, '两次打包字节应完全一致');
});

test('负控：反斜杠条目名直接报错（不静默改成 /）', () => {
  assert.throws(
    () => writeZip(tmpFile('bad1.zip'), [{ name: 'cxstudy-assistant\\docs\\API.md', data: '' }]),
    /反斜杠/,
  );
});

test('负控：跳出根目录 / 绝对路径 / 重名都报错', () => {
  assert.throws(() => writeZip(tmpFile('bad2.zip'), [{ name: 'a/../../etc/passwd', data: '' }]), /跳出根目录/);
  assert.throws(() => writeZip(tmpFile('bad3.zip'), [{ name: '/abs/path.txt', data: '' }]), /相对路径/);
  assert.throws(
    () => writeZip(tmpFile('bad4.zip'), [
      { name: 'same.txt', data: 'a' },
      { name: 'same.txt', data: 'b' },
    ]),
    /重复/,
  );
});

test('extractZip：写进去的能原样解出来（含中文路径与二进制）', () => {
  const out = tmpFile('extract-me.zip');
  const dest = tmpFile('extract-dest');
  fs.rmSync(dest, { recursive: true, force: true });
  const text = Buffer.from('# 中文标题\n正文\n', 'utf8');
  const bin = Buffer.from([7, 0, 255, 128]);
  writeZip(out, [
    { name: 'pkg/README.md', data: text },
    { name: 'pkg/docs/说明.md', data: text },
    { name: 'pkg/bin/x.bin', data: bin },
  ]);

  const r = extractZip(out, dest);
  assert.equal(r.files, 3);
  assert.equal(fs.readFileSync(path.join(dest, 'pkg/README.md'), 'utf8'), text.toString('utf8'));
  assert.equal(fs.readFileSync(path.join(dest, 'pkg/docs/说明.md'), 'utf8'), text.toString('utf8'));
  assert.deepEqual([...fs.readFileSync(path.join(dest, 'pkg/bin/x.bin'))], [...bin]);
});
