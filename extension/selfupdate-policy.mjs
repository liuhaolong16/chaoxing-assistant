/** 扩展自更新判据：只认“磁盘版本比当前运行版本新”，不升降级、不空转。 */

export function versionParts(raw) {
  const s = String(raw || '').trim();
  if (!/^[0-9]+(\.[0-9]+)*$/.test(s)) return [];
  return s.split('.').map((n) => Number(n));
}

/** 逐段比较 a/b：a>b 返回 1，a<b 返回 -1，相等返回 0；非法版本按 0 处理。 */
export function compareVersions(a, b) {
  const pa = versionParts(a);
  const pb = versionParts(b);
  if (!pa.length || !pb.length) return 0;
  const n = Math.max(pa.length, pb.length);
  for (let i = 0; i < n; i++) {
    const x = pa[i] || 0;
    const y = pb[i] || 0;
    if (x > y) return 1;
    if (x < y) return -1;
  }
  return 0;
}

export function isNewerVersion(disk, current) {
  return compareVersions(disk, current) > 0;
}

/**
 * 是否应该自我重载。
 * - current 为空 = 运行版本读不到，不动作；
 * - disk 为空 = 读不到磁盘版本，不动作；
 * - disk 不比 current 新 = 不动作（避免旧包覆盖后反向降级）。
 */
export function shouldSelfReload(current, disk) {
  if (!versionParts(current).length || !versionParts(disk).length) return false;
  return isNewerVersion(disk, current);
}
