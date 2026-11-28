/**
 * `cxa library` 的判据 —— 两层：CLC 解析、where 落区。
 *
 * 这些测试用的是**示例高校真实的馆藏分布表**（2026-11-28 从
 * https://lib.example.edu.cn/info/1094/1823.htm 抽的），所以不是「编一个理想输入」。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { resolveClc, clcTopLetters, CLC_ALL } from '../src/library/clc.mjs';
import { whereByClc, validateZones, listZones } from '../src/library/where.mjs';

/* ---------------- CLC 解析 ---------------- */

test('CLC：一级 22 类都在表里', () => {
  for (const c of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')) {
    if (['L', 'M', 'W', 'Y'].includes(c)) continue; // 中图法本身不给这 4 个字母
    assert.ok(CLC_ALL[c], `一级类 ${c} 缺失`);
  }
});

test('CLC：TP242 解析到「自动化技术及设备」（A 档只到二级）', () => {
  const r = resolveClc('TP242');
  assert.ok(r);
  const names = r.chain.map((x) => x.name);
  assert.ok(names.includes('工业技术'), '应有 T=工业技术');
  assert.ok(names.some((n) => n.includes('自动化')), '应落到自动化');
  // A 档不该解析出 TP242 的具体条目（表里没有）
  assert.ok(!r.chain.some((x) => x.code === 'TP242'), 'A 档不应有 TP242 细目');
});

test('CLC：TP391.4（带点）能解析', () => {
  const r = resolveClc('TP391.4');
  assert.ok(r);
  assert.ok(r.chain.some((x) => x.code === 'TP391.4'));
});

test('CLC：I512.44 解析到俄罗斯小说', () => {
  const r = resolveClc('I512.44');
  assert.ok(r);
  assert.ok(r.chain.some((x) => x.name.includes('俄罗斯')));
});

test('CLC：非法输入返回 null，不猜', () => {
  assert.equal(resolveClc('机器人'), null);
  assert.equal(resolveClc('123'), null);
  assert.equal(resolveClc(''), null);
  assert.equal(resolveClc(null), null);
});

test('CLC：字母对但无细目 → 落到一级，不编造细目', () => {
  // ZZZZZ9999 以 Z 开头 → 合法落在「综合性图书」，但**不能**给出任何具体条目
  const r = resolveClc('ZZZZZ9999');
  assert.ok(r, '以 Z 开头应能落到一级类 Z');
  assert.equal(r.chain.length, 1);
  assert.equal(r.chain[0].code, 'Z');
  assert.equal(r.chain[0].name, '综合性图书');
});

test('CLC：clcTopLetters 取一级字母', () => {
  assert.equal(clcTopLetters('TP242'), 'T');
  assert.equal(clcTopLetters('  i512.44 '), 'I');
  assert.equal(clcTopLetters('123'), null);
});

/* ---------------- where 落区 ---------------- */

/** 示例高校真实馆藏分布（2026-11-28 抽） */
const USTL = {
  school: '示例大学',
  libUrl: 'https://lib.example.edu.cn',
  opac: 'http://opac.example.edu.cn:8080/opac/search.php',
  layoutSource: 'https://lib.example.edu.cn/info/1094/1823.htm',
  zones: [
    { floor: 2, side: '东', name: '自然科学借阅Ⅱ区', ranges: ['U', 'V', 'X', 'Z'] },
    { floor: 2, side: '西', name: '自然科学借阅Ⅰ区', ranges: ['N', 'O', 'P', 'Q', 'R', 'S'] },
    { floor: 3, side: '东', name: '工业技术借阅Ⅱ区', ranges: ['TP', 'TQ', 'TS', 'TT', 'TU', 'TV'] },
    {
      floor: 3,
      side: '西',
      name: '工业技术借阅Ⅰ区',
      ranges: ['T', 'TB', 'TD', 'TE', 'TF', 'TG', 'TH', 'TJ', 'TK', 'TL', 'TM', 'TN'],
      exclude: ['TP', 'TQ', 'TS', 'TT', 'TU', 'TV'],
    },
    { floor: 4, side: '东', name: '社会科学借阅Ⅱ区', ranges: ['H', 'I', 'J'] },
    { floor: 4, side: '西', name: '社会科学借阅Ⅰ区', ranges: ['A', 'B', 'D', 'E', 'F', 'G'] },
    { floor: 5, side: '东', name: '社科C类IV区', ranges: ['C'] },
    { floor: 5, side: '西', name: '社科K类III区', ranges: ['K'] },
  ],
};

test('where：TP242 → 3楼东 工业技术借阅Ⅱ区（q2 的答案）', () => {
  const r = whereByClc('TP242', USTL);
  assert.equal(r.matched, true);
  assert.equal(r.zone.floor, 3);
  assert.equal(r.zone.side, '东');
  assert.equal(r.zone.name, '工业技术借阅Ⅱ区');
  assert.equal(r.by, 'TP');
});

test('where：exclude 生效 —— T 区不吞 TP', () => {
  // TP 段应在东侧，不能被西侧的「T」吃掉
  const tp = whereByClc('TP', USTL);
  assert.equal(tp.zone.floor, 3);
  assert.equal(tp.zone.side, '东', 'TP 必须落在东侧，exclude 没生效会误判成西侧');

  // 而 TB/TN 这类确实在东侧没有细分区间，应落西侧
  const tb = whereByClc('TB', USTL);
  assert.equal(tb.zone.side, '西');
  const tn = whereByClc('TN91', USTL);
  assert.equal(tn.zone.side, '西');
});

test('where：I512.44 → 4楼东 社科Ⅱ区', () => {
  const r = whereByClc('I512.44', USTL);
  assert.equal(r.matched, true);
  assert.equal(r.zone.floor, 4);
  assert.equal(r.zone.name, '社会科学借阅Ⅱ区');
});

test('where：X703 → 2楼东 自然科学Ⅱ区（环境科学类在 X 段）', () => {
  const r = whereByClc('X703', USTL);
  assert.equal(r.matched, true);
  assert.equal(r.zone.floor, 2);
  assert.equal(r.by, 'X');
});

test('where：C 与 K 各自独立（不落入社科的 A/B/D 区）', () => {
  assert.equal(whereByClc('C91', USTL).zone.floor, 5);
  assert.equal(whereByClc('C91', USTL).zone.side, '东');
  assert.equal(whereByClc('K2', USTL).zone.side, '西');
});

test('where：没覆盖的分类号如实报未命中，不猜', () => {
  const r = whereByClc('L99', USTL); // L 类没分区
  assert.equal(r.matched, false);
  assert.match(r.reason, /没有任何区覆盖/);
  assert.equal(r.zone, null);
});

test('where：空配置给可操作的提示', () => {
  const r = whereByClc('TP242', { zones: [] });
  assert.equal(r.matched, false);
  assert.match(r.reason, /library guide/);
});

test('where：真重叠（两个区同一区间）→ 报歧义，不静默取第一个', () => {
  const bad = {
    zones: [
      { floor: 3, name: 'A区', ranges: ['TP'] },
      { floor: 4, name: 'B区', ranges: ['TP'] },
    ],
  };
  const r = whereByClc('TP242', bad);
  assert.equal(r.matched, false, '重叠时必须判未命中');
  assert.match(r.reason, /同时命中 2 个区/);
});

/* ---------------- 区间校验 ---------------- */

test('校验：真实数据 ok（前缀结构不算错）', () => {
  const v = validateZones(USTL);
  assert.equal(v.ok, true, 'T 与 TP 是合法的大区间+细分结构');
  assert.ok(v.nested.length > 0, '应识别出前缀结构');
  assert.ok(v.notes.some((n) => n.includes('大区间')));
});

test('校验：完全相同区间 → 报错', () => {
  const v = validateZones({
    zones: [
      { floor: 3, ranges: ['TP'] },
      { floor: 4, ranges: ['TP'] },
    ],
  });
  assert.equal(v.ok, false);
  assert.equal(v.overlaps.length, 1);
  assert.match(v.overlaps[0].why, /完全相同/);
});

test('校验：空洞要列出来（真实数据缺 L M W Y）', () => {
  const v = validateZones(USTL);
  assert.deepEqual(v.gaps.sort(), ['L', 'M', 'W', 'Y']);
});

/* ---------------- listZones ---------------- */

test('zones：列出全部区并规范化 ranges', () => {
  const zs = listZones(USTL);
  assert.equal(zs.length, 8);
  assert.ok(zs[2].ranges.includes('TP'));
  assert.ok(zs[3].exclude.includes('TP'));
});
