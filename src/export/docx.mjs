/**
 * 把手册骨架导出成 .docx（零依赖，自己拼 OOXML + 自己写 ZIP）。
 *
 * 为什么不用 `docx` 这个 npm 包：本项目铁律是零第三方依赖。
 * 而 .docx 的本质就是「ZIP 里放几个 XML」，用 Node 自带 zlib 完全够——
 * 读 ZIP 的代码 `src/dig/extract.mjs` 已经有了，这里补写盘那一半。
 *
 * 为什么要有这个文件：`cxa digest` 的输出是给人看的学习材料，
 * 一坨 markdown 发给同学，对方不会打开终端。**要交给学生，就得是 Word/PDF。**
 *
 * 验证方式（见 test/docx.test.mjs 与交付时的实测）：
 *   写完用 python-docx 读回来，数段落/表格——用一个独立实现读自己写的文件，
 *   比"Word 没有报错"可信得多。
 */
import zlib from 'node:zlib';

// ---------------------------------------------------------------- CRC32

const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();

export function crc32(buf) {
  let c = 0 ^ -1;
  for (let i = 0; i < buf.length; i++) c = (c >>> 8) ^ CRC_TABLE[(c ^ buf[i]) & 0xff];
  return (c ^ -1) >>> 0;
}

// ---------------------------------------------------------------- ZIP 写

function dosTime(d) {
  const time = ((d.getHours() & 0x1f) << 11) | ((d.getMinutes() & 0x3f) << 5) | ((d.getSeconds() / 2) & 0x1f);
  const date = (((d.getFullYear() - 1980) & 0x7f) << 9) | (((d.getMonth() + 1) & 0x0f) << 5) | (d.getDate() & 0x1f);
  return { time, date };
}

/**
 * 把 [{name, data}] 打成 ZIP（deflate）。
 * 只写 store/deflate、不留注释、不支持 zip64 —— 几十 KB 的文档用不到。
 */
export function makeZip(entries, now = new Date()) {
  const { time, date } = dosTime(now);
  const locals = [];
  const centrals = [];
  let offset = 0;

  for (const e of entries) {
    const nameBuf = Buffer.from(e.name, 'utf8');
    const raw = Buffer.isBuffer(e.data) ? e.data : Buffer.from(String(e.data), 'utf8');
    const comp = zlib.deflateRawSync(raw);
    const crc = crc32(raw);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0, 6); // flags
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(comp.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28); // extra
    locals.push(local, nameBuf, comp);

    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(20, 4); // version made by
    cen.writeUInt16LE(20, 6); // version needed
    cen.writeUInt16LE(0, 8);
    cen.writeUInt16LE(8, 10);
    cen.writeUInt16LE(time, 12);
    cen.writeUInt16LE(date, 14);
    cen.writeUInt32LE(crc, 16);
    cen.writeUInt32LE(comp.length, 20);
    cen.writeUInt32LE(raw.length, 24);
    cen.writeUInt16LE(nameBuf.length, 28);
    cen.writeUInt16LE(0, 30); // extra
    cen.writeUInt16LE(0, 32); // comment
    cen.writeUInt16LE(0, 34); // disk
    cen.writeUInt16LE(0, 36); // internal attrs
    cen.writeUInt32LE(0, 38); // external attrs
    cen.writeUInt32LE(offset, 42);
    centrals.push(cen, nameBuf);

    offset += local.length + nameBuf.length + comp.length;
  }

  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...locals, cd, eocd]);
}

// ---------------------------------------------------------------- OOXML 片段

const esc = (s) =>
  String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** 一个 run（文字片段）。sz 单位是半磅：24 = 12pt */
function run(text, { b = false, sz = 21, color = null, font = '微软雅黑' } = {}) {
  const props = [
    font ? `<w:rFonts w:ascii="${font}" w:eastAsia="${font}" w:hAnsi="${font}"/>` : '',
    b ? '<w:b/>' : '',
    color ? `<w:color w:val="${color}"/>` : '',
    `<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/>`,
  ].join('');
  return `<w:r><w:rPr>${props}</w:rPr><w:t xml:space="preserve">${esc(text)}</w:t></w:r>`;
}

function para(runs, { before = 0, after = 60, line = 300, ind = 0, align = null } = {}) {
  const pPr = [
    `<w:spacing w:before="${before}" w:after="${after}" w:line="${line}" w:lineRule="auto"/>`,
    ind ? `<w:ind w:firstLine="${ind}"/>` : '',
    align ? `<w:jc w:val="${align}"/>` : '',
  ].join('');
  return `<w:p><w:pPr>${pPr}</w:pPr>${Array.isArray(runs) ? runs.join('') : runs}</w:p>`;
}

const BORDER = 'w:val="single" w:sz="6" w:space="0" w:color="BFBFBF"';

/** 表格：rows 是二维字符串数组，第一行当表头加粗 */
function table(rows, widths) {
  const grid = widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('');
  const body = rows
    .map((cells, ri) => {
      const tcs = cells
        .map(
          (c, ci) =>
            `<w:tc><w:tcPr><w:tcW w:w="${widths[ci]}" w:type="dxa"/>` +
            `<w:vAlign w:val="center"/>${ri === 0 ? '<w:shd w:val="clear" w:fill="F2F2F2"/>' : ''}</w:tcPr>` +
            `<w:p><w:pPr><w:spacing w:before="40" w:after="40"/></w:pPr>${run(c, { b: ri === 0, sz: 20 })}</w:p></w:tc>`,
        )
        .join('');
      return `<w:tr>${tcs}</w:tr>`;
    })
    .join('');
  return (
    '<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/>' +
    `<w:tblBorders><w:top ${BORDER}/><w:left ${BORDER}/><w:bottom ${BORDER}/><w:right ${BORDER}/>` +
    `<w:insideH ${BORDER}/><w:insideV ${BORDER}/></w:tblBorders>` +
    '<w:tblCellMar><w:left w:w="108" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar>' +
    `</w:tblPr><w:tblGrid>${grid}</w:tblGrid>${body}</w:tbl>` +
    para('', { after: 80 })
  );
}

const TYPE_LABEL = { choice: '选择题', tf: '判断题', calc: '计算题', qa: '问答题' };
const TYPE_ORDER = ['choice', 'tf', 'calc', 'qa'];

/**
 * 手册骨架 → docx 里的一段段内容（学生能直接读的那种排版）。
 * @param {object} d buildDigest() 的返回
 * @returns {Buffer} .docx 字节
 */
export function renderDigestDocx(d, { author = '学习通小助手' } = {}) {
  const body = [];
  const date = new Date().toLocaleDateString('zh-CN');

  // 封面/标题
  body.push(para(run(d.course || '课程', { b: true, sz: 44 }), { after: 60, align: 'center' }));
  body.push(
    para(run('期末复习手册 · 课件原题汇编', { sz: 26, color: '595959' }), { after: 40, align: 'center' }),
  );
  body.push(
    para(
      run(`共 ${d.totalPages} 页课件 / ${d.stats.questions} 道题　·　生成于 ${date}`, { sz: 18, color: '808080' }),
      { after: 200, align: 'center' },
    ),
  );

  // 使用说明
  body.push(para(run('怎么用这份材料', { b: true, sz: 28 }), { before: 120, after: 60 }));
  body.push(
    para(
      run(
        '这份材料只做一件事：把老师课件里出现过的题，一题不漏地摆出来，并附上课件给的答案。',
      ),
      { ind: 420 },
    ),
  );
  body.push(para(run('① 先把下面的原题全部做一遍，不看答案；② 错题回到课件对应页看讲解；③ 计算题要手算，别只看。'), { ind: 420 }));
  body.push(
    para(run('要注意：它是「骨架」，不是「手册」——讲原理、串知识、押题，需要你自己或你的 AI 助手来做。', { color: 'C00000' }), { ind: 420 }),
  );

  // 信源优先级（用户 2026-11-29 定的主线：老师资料为主，网上为辅）
  body.push(para(run('信源优先级（为什么先做这一份）', { b: true, sz: 28 }), { before: 160, after: 60 }));
  body.push(
    table(
      [
        ['优先级', '来源', '为什么'],
        ['① 最高', '老师课件 / 复习课', '考什么由老师决定；课件里出现过的题，就是他自己练过的'],
        ['② 高', '老师布置的作业、课堂练习', '同上，且批改过，标准答案更可信'],
        ['③ 中', '本校往年卷（能拿到的话）', '同一出题人，风格与范围最接近'],
        ['④ 低', '外校 / 网上题库', '别校别年，只能补漏；常有错题、旧版本、答案错位'],
      ],
      [1200, 3200, 4600],
    ),
  );
  body.push(
    para(
      run('所以：先保证①一题不漏，再用④补漏。网上能找到的题再多，也不能反过来说明老师考什么。'),
      { ind: 420 },
    ),
  );

  // 一、概况
  body.push(para(run('一、总体概况', { b: true, sz: 28 }), { before: 200, after: 80 }));
  body.push(
    table(
      [
        ['项目', '数量'],
        ['课件份数', String(d.stats.files)],
        ['总页数', String(d.totalPages)],
        ['选择题', String(d.stats.choice)],
        ['判断题', String(d.stats.tf)],
        ['计算题', String(d.stats.calc)],
        ['问答 / 开放题', String(d.stats.qa)],
        ['有题无答案', `${d.stats.unanswered}（课件本身没给，不是抽取丢失）`],
      ],
      [3200, 5800],
    ),
  );

  // 二、复习顺序
  body.push(para(run('二、按题目密度排的复习顺序', { b: true, sz: 28 }), { before: 200, after: 60 }));
  body.push(
    para(run('依据是「这一章在课件里出现过多少题」，不是主观判断。题多的章，老师练得也多。'), { ind: 420 }),
  );
  const dens = d.density.filter((x) => x.questions > 0).slice(0, 8);
  if (dens.length) {
    body.push(
      table(
        [
          ['顺序', '章节', '题数', '页数'],
          ...dens.map((x, i) => [String(i + 1), x.chapter, String(x.questions), String(x.pages)]),
        ],
        [1000, 5200, 1200, 1200],
      ),
    );
  } else {
    body.push(para(run('（课件里没有可归章的题目）'), {}));
  }

  // 三、原题
  body.push(para(run('三、老师课件原题（主线）', { b: true, sz: 28 }), { before: 200, after: 60 }));
  let sectionNo = 1;
  for (const type of TYPE_ORDER) {
    const qs = d.questions.filter((q) => q.type === type);
    if (!qs.length) continue;
    body.push(
      para(
        run(`${sectionNo}）${TYPE_LABEL[type]}　${qs.length} 题`, { b: true, sz: 26, color: '1F4E79' }),
        { before: 160, after: 60 },
      ),
    );
    qs.forEach((q, i) => {
      const stem = q.stem.replace(/^[\s\d.、．]+/, '');
      body.push(para([run(`${i + 1}. `, { b: true }), run(stem)], { before: 60, after: 20 }));
      if (q.options.length) {
        body.push(para(run(q.options.map((o) => `${o.k}）${o.t}`).join('　　'), { sz: 20, color: '404040' }), { ind: 420, after: 20 }));
      }
      body.push(
        para(
          q.answer
            ? [run('答案：', { color: '00703C' }), run(q.answer, { b: true, color: '00703C' }), run(`　（课件第 ${q.page} 页）`, { sz: 18, color: '808080' })]
            : [run('答案：课件未给', { color: 'C00000' })],
          { ind: 420, after: 80 },
        ),
      );
    });
    sectionNo++;
  }

  // 四、缺口
  body.push(para(run('四、这份材料的缺口（不假装覆盖）', { b: true, sz: 28 }), { before: 240, after: 60 }));
  if (d.gaps.length) {
    for (const g of d.gaps) body.push(para(run(`· ${g.file}：${g.why}`), { ind: 420 }));
  } else {
    body.push(para(run('· 本次没有发现解析缺口。'), { ind: 420 }));
  }
  body.push(para(run('· 只读课件正文：不含网上的历年真题，也没对图片做文字识别。'), { ind: 420 }));
  body.push(para(run('· 课件里的图片、压缩包素材没有并入（它们多是操作题素材，不是理论题）。'), { ind: 420 }));

  body.push(
    para(run(`— 由 ${author} 生成，请对照课件核实后再用于复习 —`, { sz: 17, color: 'A0A0A0' }), {
      before: 260,
      align: 'center',
    }),
  );

  const document =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    `<w:body>${body.join('')}` +
    '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/>' +
    '<w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="851" w:footer="992" w:gutter="0"/>' +
    '</w:sectPr>' +
    '</w:body></w:document>';

  const contentTypes =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
    '</Types>';

  const rels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
    '</Relationships>';

  return makeZip([
    { name: '[Content_Types].xml', data: contentTypes },
    { name: '_rels/.rels', data: rels },
    { name: 'word/document.xml', data: document },
  ]);
}

/**
 * 把「Markdown 讲义」渲染成真 .docx（Word/WPS 能直接打开）。
 *
 * 为什么必须有：`handout --out 讲义.docx` 原来是把 Markdown 文本直接写进 .docx 文件名，
 * 前两个字节是 "# "（23 20），Word 打开会报「文件已损坏」。扩展名说谎比没这个功能更糟。
 *
 * 只认讲义里实际会出现的四类：`# / ## / ###` 标题、`- ` 列表、`> ` 引用、其余段落。
 * 表格/图片不支持 —— 遇到就按普通段落输出，宁可朴素也不假装。
 */
export function renderMarkdownDocx(md, { title = '讲义', author = '学习通小助手' } = {}) {
  const lines = String(md || '').split(/\r?\n/);
  const body = [];
  let firstHeadingSeen = false;

  for (const raw of lines) {
    const line = raw.replace(/\s+$/, '');
    if (!line.trim()) continue;

    const h = line.match(/^(#{1,4})\s+(.*)$/);
    if (h) {
      const lvl = h[1].length;
      const sz = lvl === 1 ? 44 : lvl === 2 ? 32 : 26;
      // 第一个一级标题当封面：居中加大
      const isCover = lvl === 1 && !firstHeadingSeen;
      if (lvl === 1) firstHeadingSeen = true;
      body.push(
        para(run(h[2].trim(), { b: true, sz }), {
          before: isCover ? 0 : 200,
          after: isCover ? 120 : 80,
          align: isCover ? 'center' : null,
        }),
      );
      continue;
    }

    const li = line.match(/^\s*[-*+]\s+(.*)$/);
    if (li) {
      body.push(para(run('· ' + li[1].trim(), { sz: 21 }), { before: 0, after: 40, ind: 420 }));
      continue;
    }

    const quote = line.match(/^>\s?(.*)$/);
    if (quote) {
      body.push(para(run(quote[1].trim(), { sz: 19, color: '595959' }), { before: 40, after: 40, ind: 420 }));
      continue;
    }

    body.push(para(run(line.trim(), { sz: 21 }), { before: 0, after: 60, ind: 420 }));
  }

  if (!body.length) body.push(para(run('（空讲义）', { sz: 21, color: '808080' })));

  const document =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    `<w:body>${body.join('')}` +
    '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/>' +
    '<w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="851" w:footer="992" w:gutter="0"/>' +
    '</w:sectPr>' +
    '</w:body></w:document>';

  const contentTypes =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
    '</Types>';

  const rels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
    '</Relationships>';

  const core =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ' +
    'xmlns:dc="http://purl.org/dc/elements/1.1/">' +
    `<dc:title>${esc(title)}</dc:title><dc:creator>${esc(author)}</dc:creator>` +
    '</cp:coreProperties>';

  return makeZip([
    { name: '[Content_Types].xml', data: contentTypes },
    { name: '_rels/.rels', data: rels },
    { name: 'docProps/core.xml', data: core },
    { name: 'word/document.xml', data: document },
  ]);
}
