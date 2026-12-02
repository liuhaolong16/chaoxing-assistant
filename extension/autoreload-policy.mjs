/** 自动重载的纯判据：只认学习通课程页，别的页面一律不刷。 */

export const COURSE_URLS = [
  '*://mooc1.chaoxing.com/mycourse/studentstudy*',
  '*://mooc1.chaoxing.com/mooc-ans/knowledge/cards*',
  '*://mooc2-ans.chaoxing.com/mooc2-ans/mycourse/*',
];

export function isCourseUrl(raw) {
  let u;
  try { u = new URL(raw); } catch (e) { return false; }
  if (!/(^|\.)chaoxing\.com$/.test(u.hostname)) return false;
  return (
    u.pathname.includes('/mycourse/studentstudy') ||
    u.pathname.includes('/mooc-ans/knowledge/cards') ||
    u.pathname.includes('/mooc2-ans/mycourse/')
  );
}

export function shouldReloadOnInstalled(reason) {
  return reason === 'update' || reason === 'install';
}
