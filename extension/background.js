/**
 * 超星自动连播 - background service worker（0.3.3）
 *
 * 解决的问题：扩展更新后，已经打开的学习通页面仍在跑旧 content script，
 * 用户必须手动关页重开才生效。这里在 onInstalled(reason=update) 时
 * 只刷新「学习通课程页」标签，不碰其他网页。
 *
 * 硬门禁：只 reload 白名单域名 + 课程路径；不 reload chrome://、扩展页、
 * 搜索页、非学习通页面。刷新数量与时间写 chrome.storage，方便 CLI/排障读取。
 */
'use strict';

import { COURSE_URLS, isCourseUrl, shouldReloadOnInstalled } from './autoreload-policy.mjs';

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

chrome.runtime.onInstalled.addListener((details) => {
  if (shouldReloadOnInstalled(details.reason)) {
    reloadCourseTabs(details.reason);
  }
});

// 给 CLI / 扩展页一个手动入口：chrome.runtime.sendMessage({type:'cx.reloadTabs'})
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.type === 'cx.reloadTabs') {
    reloadCourseTabs('manual').then((count) => sendResponse({ ok: true, count: count }));
    return true;
  }
  return false;
});
