/**
 * 启动器（桌面客户端）数据目录的**唯一真源**。
 *
 * 为什么单独成模块：这个路径原来在三个地方各写一遍
 * （`launcher/Launcher.cs`、`launcher/Installer.cs`、`src/api/launcher-push.mjs`），
 * 而且都是 `%LOCALAPPDATA%\cxstudy` ——
 * 那正好是**官方「学习通」桌面客户端**的目录（实测该目录里躺着 学习通 1.4.5 的
 * `cxstudy.exe`、`latest/`、`latest_old/`、`RKCloudSDK`，共 853MB）。
 * 后果有两条：
 *   1. 用户在「学习通」里卸载/更新时，清理整个 cxstudy 目录会把我们的
 *      launcher.json（推送地址）与事件日志一起删掉；
 *   2. 我们的字节落在 C 盘，而项目约定是只落 D/E。
 *
 * 现在改成 `cxstudy-assistant`，并提供两级逃生口：
 *   - `CXA_LAUNCHER_HOME` 环境变量优先（本机指到 D 盘用）
 *   - 旧目录只读兼容 + 一次性迁移（见 launcher-migrate.mjs）
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** 新的数据目录名（与官方客户端的 `cxstudy` 区分开）。 */
export const LAUNCHER_DIR_NAME = 'cxstudy-assistant';

/** 旧目录名。只用于「找到旧数据并迁移」，不再往里写。 */
export const LEGACY_DIR_NAME = 'cxstudy';

/** 启动器会写进数据目录的东西（迁移与清理都按这份清单走）。 */
export const LAUNCHER_DATA_FILES = ['launcher.json', 'launcher-events.jsonl', 'launcher-report.json', 'launcher-status.json'];
export const LAUNCHER_DATA_DIRS = ['watch'];

/** 新数据目录（绝对路径）。每次调用重新计算，改了环境变量立即生效。 */
export function launcherDataDir() {
  const custom = process.env.CXA_LAUNCHER_HOME;
  if (custom && custom.trim()) return path.resolve(custom.trim());
  const base = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  return path.join(base, LAUNCHER_DIR_NAME);
}

/** 旧数据目录（只在迁移时读）。 */
export function legacyLauncherDataDir() {
  const base = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  return path.join(base, LEGACY_DIR_NAME);
}

/** 数据目录是否落在系统盘（Windows 的 C:）。只用于提示，不阻断。 */
export function launcherOnSystemDrive() {
  if (process.platform !== 'win32') return false;
  const m = launcherDataDir().match(/^([A-Za-z]):/);
  if (!m) return false;
  return m[1].toUpperCase() === (process.env.SystemDrive || 'C:').replace(':', '').toUpperCase();
}

/** 一句提示（仅在没设 CXA_LAUNCHER_HOME 且落在系统盘时用）。 */
export function launcherDirHint() {
  if (!launcherOnSystemDrive() || process.env.CXA_LAUNCHER_HOME) return null;
  return (
    `启动器数据目录在系统盘：${launcherDataDir()}\n` +
    `  想换到别的盘：setx CXA_LAUNCHER_HOME "D:\\你的目录\\cxstudy-launcher" 然后重开客户端`
  );
}

export function launcherDataExists(dir = launcherDataDir()) {
  return fs.existsSync(dir);
}
