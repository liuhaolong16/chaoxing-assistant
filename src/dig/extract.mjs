/**
 * 课件正文提取（零依赖）
 *
 * 为什么需要这一层：`cxa materials` 只能把文件搬下来，`.docx` 里写了什么它不知道。
 * 而「出速记手册 / 押考点」的前提是**读得到正文**——只有文件名和章号是不够的。
 *
 * 做的事：把教师课件（docx / pptx / xlsx / txt）里的文字抽出来。
 * 零第三方依赖，只用 Node 自带 `zlib`——因为 docx/pptx/xlsx 本质是 ZIP + XML。
 *
 * 明确不做的（要如实报，不能假装提取成功）：
 * - `.doc` / `.ppt`（97-2003 二进制 OLE 格式）：不解析，报 unsupported
 * - `.pdf`：本机有 `pdftotext` 才调，没有就报 unsupported 并给安装提示
 * - 图片 / 压缩包：不是「正文」，报 unsupported（压缩包里的文件按原样列出，不递归解）
 *
 * 一个刻意的取舍：**只抽文字，不抽版式**。表格按「单元格用 Tab、行用换行」拍平——
 * 速记手册需要的是内容，不是还原 PowerPoint 的长相。
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';

// ---------------------------------------------------------------- ZIP

const SIG_EOCD = 0x06054b50;
const SIG_CEN = 0x02014b50;
const SIG_LOC = 0x04034b50;

/**
 * 读 ZIP 中央目录，返回 {name -> Buffer}。
 * 只支持 store(0) 与 deflate(8)；ZIP64 直接报错而不是猜（猜出来的是错文件）。
 */
export function readZip(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) return { ok: false, reason: 'too-short' };

  // EOCD 在文件尾部，最多带 65535 字节注释 → 从后往前找签名
  let eocd = -1;
  const stop = Math.max(0, buf.length - 22 - 65535);
  for (let i = buf.length - 22; i >= stop; i--) {
    if (buf.readUInt32LE(i) === SIG_EOCD) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return { ok: false, reason: 'no-eocd' };

  const total = buf.readUInt16LE(eocd + 10);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (cdOffset === 0xffffffff) return { ok: false, reason: 'zip64-unsupported' };

  const files = new Map();
  let p = cdOffset;
  for (let n = 0; n < total; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== SIG_CEN) break;
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const locOffset = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    p += 46 + nameLen + extraLen + commentLen;

    if (!name || name.endsWith('/')) continue;
    if (locOffset + 30 > buf.length || buf.readUInt32LE(locOffset) !== SIG_LOC) continue;
    // 本地头的 name/extra 长度可能与中央目录不同，必须用本地头自己的
    const lNameLen = buf.readUInt16LE(locOffset + 26);
    const lExtraLen = buf.readUInt16LE(locOffset + 28);
    const dataStart = locOffset + 30 + lNameLen + lExtraLen;
    const raw = buf.subarray(dataStart, dataStart + compSize);

    try {
      if (method === 0) files.set(name, Buffer.from(raw));
      else if (method === 8) files.set(name, zlib.inflateRawSync(raw));
      // 其他压缩法（bzip2/lzma）在 Office 文件里基本不会出现，静默跳过
    } catch {
      // 单个条目坏了不能让整份课件读不出来
    }
  }
  return files.size ? { ok: true, files } : { ok: false, reason: 'empty-zip' };
}

// ---------------------------------------------------------------- XML → 文本

const ENTITY = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&apos;': "'",
  '&nbsp;': ' ',
};

/** 解 XML 实体（含数字实体与 Word 的 _x000D_ 软回车） */
export function decodeXml(s) {
  return String(s)
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&[a-z]+;/g, (m) => ENTITY[m] ?? m)
    .replace(/_x000D_/g, '\n');
}

/** 取某个标签内的全部文本（标签名可带属性） */
function collectTag(xml, tag) {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'g');
  const out = [];
  let m;
  while ((m = re.exec(xml))) out.push(decodeXml(m[1]));
  return out;
}

/** docx：按段落切，表格单元格用 Tab、段落用换行 */
export function extractDocx(fileMap) {
  const xml = fileMap.get('word/document.xml');
  if (!xml) return { ok: false, reason: 'no-word/document.xml' };
  const src = xml.toString('utf8');
  const paras = src.split(/<\/w:p>/).map((chunk) => {
    const cells = chunk.split(/<\/w:tc>/).map((cell) => collectTag(cell, 'w:t').join(''));
    const text = cells.join('\t').replace(/\t+$/, '');
    // 段内的 <w:br/> 是换行，<w:tab/> 是制表
    return text.replace(/<w:tab\s*\/>/g, '\t').trimEnd();
  });
  const text = paras.filter((t) => t.length).join('\n');
  return { ok: true, kind: 'docx', text, meta: { paragraphs: paras.filter(Boolean).length, chars: text.length } };
}

/** pptx：按 slide 编号排序，每页一段 */
export function extractPptx(fileMap) {
  const slides = [...fileMap.keys()]
    .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => Number(a.match(/(\d+)\.xml$/)[1]) - Number(b.match(/(\d+)\.xml$/)[1]));
  if (!slides.length) return { ok: false, reason: 'no-slides' };
  const parts = slides.map((name, i) => {
    const xml = fileMap.get(name).toString('utf8');
    const paras = xml.split(/<\/a:p>/).map((chunk) => collectTag(chunk, 'a:t').join(''));
    return `【第 ${i + 1} 页】\n${paras.filter((t) => t.trim()).join('\n')}`;
  });
  const text = parts.join('\n\n');
  return { ok: true, kind: 'pptx', text, meta: { slides: slides.length, chars: text.length } };
}

/** xlsx：共享字符串 + 每张表的单元格（t="s" 表示该值是共享字符串下标） */
export function extractXlsx(fileMap) {
  const shared = fileMap.has('xl/sharedStrings.xml')
    ? collectTag(fileMap.get('xl/sharedStrings.xml').toString('utf8'), 'si').map((s) =>
        s.replace(/<[^>]+>/g, ''),
      )
    : [];

  const sheets = [...fileMap.keys()]
    .filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n))
    .sort((a, b) => Number(a.match(/(\d+)\.xml$/)[1]) - Number(b.match(/(\d+)\.xml$/)[1]));

  const out = [];
  for (const name of sheets) {
    const xml = fileMap.get(name).toString('utf8');
    const rows = [];
    for (const rowChunk of xml.split(/<\/row>/)) {
      const cells = [];
      const cellRe = /<c([^>]*)>([\s\S]*?)<\/c>/g;
      let m;
      while ((m = cellRe.exec(rowChunk))) {
        const attrs = m[1];
        const body = m[2];
        const v = (body.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
        if (v == null) {
          const inline = (body.match(/<t[^>]*>([\s\S]*?)<\/t>/) || [])[1];
          cells.push(inline == null ? '' : decodeXml(inline));
        } else if (/\bt="s"/.test(attrs)) {
          cells.push(shared[Number(v)] ?? '');
        } else {
          cells.push(decodeXml(v));
        }
      }
      if (cells.some((c) => c !== '')) rows.push(cells.join('\t'));
    }
    if (rows.length) out.push(`【${name.split('/').pop()}】\n${rows.join('\n')}`);
  }
  const text = out.join('\n\n');
  if (!text) return { ok: false, reason: 'no-sheet-text' };
  return { ok: true, kind: 'xlsx', text, meta: { sheets: sheets.length, chars: text.length } };
}

/**
 * 按扩展名分发。`pdf` 走外部 pdftotext（本机有才用）。
 * @returns {{ok:true, kind:string, text:string, meta:object} | {ok:false, reason:string, hint?:string}}
 */
export function extractBuffer(buf, ext, filePath = '') {
  const e = String(ext || '').toLowerCase().replace(/^\./, '');
  if (e === 'txt' || e === 'md' || e === 'csv' || e === 'log') {
    const text = buf.toString('utf8');
    return { ok: true, kind: e, text, meta: { chars: text.length } };
  }
  if (e === 'doc' || e === 'ppt' || e === 'xls') {
    return {
      ok: false,
      reason: 'legacy-office-unsupported',
      hint: '97-2003 二进制格式（.doc/.ppt/.xls）不解析；请老师导出为 .docx/.pptx/.xlsx，或自己另存一份',
    };
  }
  if (e === 'pdf') {
    if (!filePath) return { ok: false, reason: 'pdf-needs-path' };
    const r = spawnSync('pdftotext', ['-layout', '-enc', 'UTF-8', filePath, '-'], {
      maxBuffer: 64 * 1024 * 1024,
    });
    if (r.error || r.status !== 0) {
      return {
        ok: false,
        reason: 'pdftotext-missing',
        hint: 'PDF 需要本机 pdftotext（poppler-utils）；没有就先用 Word/WPS 另存为 .docx',
      };
    }
    const text = String(r.stdout || '');
    return { ok: true, kind: 'pdf', text, meta: { chars: text.length } };
  }
  if (!['docx', 'pptx', 'xlsx'].includes(e)) {
    return { ok: false, reason: `unsupported-ext:${e || 'none'}`, hint: '只处理 docx / pptx / xlsx / pdf / txt' };
  }

  const z = readZip(buf);
  if (!z.ok) return { ok: false, reason: `bad-zip:${z.reason}` };
  if (e === 'docx') return extractDocx(z.files);
  if (e === 'pptx') return extractPptx(z.files);
  return extractXlsx(z.files);
}

/** 读一个本地文件并提取 */
export function extractFile(filePath) {
  const ext = path.extname(filePath);
  const buf = fs.readFileSync(filePath);
  return extractBuffer(buf, ext, filePath);
}
