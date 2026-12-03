/**
 * 超星自动连播 - background service worker（0.3.7）
 *
 * 两件事：
 * 1. onInstalled(update) 时刷新已打开的学习通课程页；
 * 2. 从 0.3.7 起，定时读磁盘上的扩展版本：如果安装包已被覆盖成更新版本，
 *    且当前没有正在看/暂停中的课程视频，就 chrome.runtime.reload() 自我替换。
 *
 * 为什么不在有视频时直接 reload：Chrome reload 扩展会打断旧 content script，
 * 正在看的视频可能直接停住。这里只把“更新”推迟到无视频页面/视频播完时。
 */
'use strict';

import { COURSE_URLS, isCourseUrl, shouldReloadOnInstalled } from './autoreload-policy.mjs';
import { isNewerVersion, shouldSelfReload } from './selfupdate-policy.mjs';

const SELF_CHECK_ALARM = 'cx-self-check';
const SELF_CHECK_MINUTES = 1;

let selfCheckBusy = false;

async function reloadCourseTabs(reason) {
  let tabs = [];
  try {
    tabs = await chrome.tabs.query({ url: COURSE_URLS });
  } catch (e) {
    await chrome.storage.local.set({
      cxAutoReload: {
        at: new Date().toISOString(),
        reason: reason,
        count: 0,
        error: String(e && e.message ? e.message : e),
      },
    });
    return 0;
  }

  const targets = tabs.filter((t) => t && typeof t.id === 'number' && isCourseUrl(t.url || ''));
  let done = 0;
  for (const t of targets) {
    try {
      await chrome.tabs.reload(t.id, { bypassCache: true });
      done += 1;
    } catch (e) {
      // 单个标签刷新失败不影响其他标签；失败原因写进汇总
    }
  }

  await chrome.storage.local.set({
    cxAutoReload: {
      at: new Date().toISOString(),
      reason: reason,
      version: chrome.runtime.getManifest().version,
      matched: targets.length,
      count: done,
    },
  });
  return done;
}

function parseManifestVersion(text) {
  try {
    const v = JSON.parse(text);
    return v && typeof v.version === 'string' ? v.version : '';
  } catch (e) {
    return '';
  }
}

/** 通过 Package DirectoryEntry 读磁盘 manifest（不依赖扩展资源缓存）。 */
function readViaPackageDir() {
  return new Promise((resolve) => {
    try {
      if (!chrome.runtime.getPackageDirectoryEntry) return resolve('');
      chrome.runtime.getPackageDirectoryEntry((root) => {
        if (!root) return resolve('');
        root.getFile(
          'manifest.json',
          {},
          (entry) => {
            if (!entry) return resolve('');
            entry.file(
              (file) => {
                try {
                  if (file && typeof file.text === 'function') {
                    file.text().then((t) => resolve(parseManifestVersion(t)), () => resolve(''));
                    return;
                  }
                  if (typeof FileReader === 'function') {
                    const fr = new FileReader();
                    fr.onload = () => resolve(parseManifestVersion(String(fr.result || '')));
                    fr.onerror = () => resolve('');
                    fr.readAsText(file);
                    return;
                  }
                } catch (e) { }
                resolve('');
              },
              () => resolve('')
            );
          },
          () => resolve('')
        );
      });
    } catch (e) {
      resolve('');
    }
  });
}

/** 兜底：直接 GET 扩展自己的 manifest.json，强制 no-store。 */
async function readViaFetch() {
  try {
    const url = chrome.runtime.getURL('manifest.json') + '?cx=' + Date.now();
    const r = await fetch(url, { cache: 'no-store' });
    if (!r || !r.ok) return '';
    return parseManifestVersion(await r.text());
  } catch (e) {
    return '';
  }
}

/** 两条路径都试，取更新的那个；都读不到返回空串。 */
async function readDiskVersion() {
  const a = await readViaPackageDir();
  const b = await readViaFetch();
  if (!a) return b;
  if (!b) return a;
  return isNewerVersion(a, b) ? a : b;
}

/** 问一个课程标签是否还在看/暂停着视频；旧 content script 不回复按 false。 */
function askTabBusy(tabId) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => {
      if (done) return;
      done = true;
      resolve(!!v);
    };
    const timer = setTimeout(() => finish(false), 1200);
    try {
      chrome.tabs.sendMessage(tabId, { type: 'cx.isBusy' }, (r) => {
        clearTimeout(timer);
        if (chrome.runtime.lastError) return finish(false);
        finish(!!(r && r.busy));
      });
    } catch (e) {
      clearTimeout(timer);
      finish(false);
    }
  });
}

async function anyBusyCourseTab() {
  let tabs = [];
  try {
    tabs = await chrome.tabs.query({ url: COURSE_URLS });
  } catch (e) {
    return false;
  }
  for (const t of tabs) {
    if (!t || typeof t.id !== 'number') continue;
    if (await askTabBusy(t.id)) return true;
  }
  return false;
}

/**
 * 自我更新检查：
 * - 磁盘版本必须比当前运行版本新；
 * - 有课程页正在看/暂停视频就先挂起，等下一分钟再看；
 * - 无视频时才 chrome.runtime.reload()。
 */
async function checkSelfUpdate() {
  if (selfCheckBusy) return;
  selfCheckBusy = true;
  try {
    const current = chrome.runtime.getManifest().version;
    const disk = await readDiskVersion();
    if (!shouldSelfReload(current, disk)) {
      selfCheckBusy = false;
      return;
    }

    const stamp = new Date().toISOString();
    try {
      await chrome.storage.local.set({
        cxSelfUpdate: { at: stamp, current: current, disk: disk, status: 'checking' },
      });
    } catch (e) { }

    if (await anyBusyCourseTab()) {
      try {
        await chrome.storage.local.set({
          cxSelfUpdate: { at: stamp, current: current, disk: disk, status: 'deferred-busy' },
        });
      } catch (e) { }
      selfCheckBusy = false;
      return;
    }

    try {
      await chrome.storage.local.set({
        cxSelfUpdate: { at: stamp, current: current, disk: disk, status: 'reloading' },
      });
    } catch (e) { }
    chrome.runtime.reload();
    selfCheckBusy = false;
  } catch (e) {
    selfCheckBusy = false;
  }
}
function ensureSelfCheckAlarm() {
  try {
    chrome.alarms.create(SELF_CHECK_ALARM, { periodInMinutes: SELF_CHECK_MINUTES });
  } catch (e) { }
}

chrome.runtime.onInstalled.addListener((details) => {
  ensureSelfCheckAlarm();
  if (shouldReloadOnInstalled(details.reason)) {
    reloadCourseTabs(details.reason);
  }
});

chrome.runtime.onStartup.addListener(() => {
  ensureSelfCheckAlarm();
  checkSelfUpdate();
});

try {
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm && alarm.name === SELF_CHECK_ALARM) checkSelfUpdate();
  });
} catch (e) { }

ensureSelfCheckAlarm();
checkSelfUpdate();

// 给 CLI / 扩展页一个手动入口：chrome.runtime.sendMessage({type:'cx.reloadTabs'})
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.type === 'cx.reloadTabs') {
    reloadCourseTabs('manual').then((count) => sendResponse({ ok: true, count: count }));
    return true;
  }
  return false;
});
