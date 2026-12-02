/**
 * 从源码里剥掉注释，**保留换行**（行号必须与原文对齐）。
 *
 * 为什么单独成模块：两处判据都要它 ——
 *   1. `scripts/layering-check.mjs`：JSDoc 里的 `import('../browser/cdp.mjs')` 不是依赖
 *   2. `scripts/scan-local-paths.mjs`：注释里写「本机路径带空格」是经验，不是绑死本地
 * 两边逻辑若各写一份，迟早会漂（一处改了另一处没改，判据就一半灵一半不灵）。
 */

/**
 * @param {string} src 源码
 * @returns {string} 同长度、同换行位置的文本，注释被替换成空格
 */
export function stripComments(src) {
  let out = '';
  let i = 0;
  let state = 'code'; // code | line | block | sq | dq | tpl
  while (i < src.length) {
    const c = src[i];
    const d = src[i + 1];
    if (state === 'code') {
      if (c === '/' && d === '/') {
        state = 'line';
        out += '  ';
        i += 2;
        continue;
      }
      if (c === '/' && d === '*') {
        state = 'block';
        out += '  ';
        i += 2;
        continue;
      }
      if (c === "'") state = 'sq';
      else if (c === '"') state = 'dq';
      else if (c === '`') state = 'tpl';
      out += c;
      i++;
      continue;
    }
    if (state === 'line') {
      out += c === '\n' ? '\n' : ' ';
      if (c === '\n') state = 'code';
      i++;
      continue;
    }
    if (state === 'block') {
      if (c === '*' && d === '/') {
        out += '  ';
        i += 2;
        state = 'code';
        continue;
      }
      out += c === '\n' ? '\n' : ' ';
      i++;
      continue;
    }
    // 字符串内部：原样保留，处理转义
    if (c === '\\') {
      out += c + (d ?? '');
      i += 2;
      continue;
    }
    if ((state === 'sq' && c === "'") || (state === 'dq' && c === '"') || (state === 'tpl' && c === '`')) {
      state = 'code';
    }
    out += c;
    i++;
  }
  return out;
}
