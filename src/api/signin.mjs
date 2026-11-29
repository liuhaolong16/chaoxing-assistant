/**
 * 签到 / 课堂活动状态（只读）。
 *
 * 真实结构（2026-11-29 探针）：
 *   https://mobilelearn.chaoxing.com/widget/pcpick/stu/index?courseId=&jclassId=
 *   是「学生端-活动首页」：进行中(N) / 已结束(M)，两条列表 #startList / #endList。
 *   每条 div.Mct 带 onclick="activeDetail(<id>,<type>,null)"、dd=活动类型（签到等）、
 *   .Mct_center a=子类型（位置签到/普通签到/手势签到…）、.pzt span=结束时间、dt class=状态图标。
 *
 * 边界：**只读状态**。不代替用户签到（代签），不破解位置/二维码/手势校验。
 */
const ENDPOINT = 'https://mobilelearn.chaoxing.com/widget/pcpick/stu/index';

/** 取 #startList / #endList 段（HTML 子串）。 */
function section(html, id) {
  const re = new RegExp('id="' + id + '"[\\s\\S]*?(?=id="(?:startList|endList)"|$)', 'i');
  const m = String(html || '').match(re);
  return m ? m[0] : '';
}

/** 把一段 HTML 里的活动条目解析成数组。 */
function parseSection(seg) {
  return String(seg || '')
    .split('<div class="Mct"')
    .slice(1)
    .map((b) => {
      const id = (b.match(/activeDetail\((\d+),/) || [])[1] || '';
      const type = ((b.match(/<dd[^>]*>([^<]+)<\/dd>/) || [])[1] || '').trim();
      const sub = (
        (b.match(/<div class="Mct_center[^"]*">[\s\S]*?<a[^>]*>([^<]+)<\/a>/) || [])[1] || ''
      ).trim();
      const endAt = (b.match(/结束时间[：:]\s*([\d-]+\s+[\d:]+)/) || [])[1] || '';
      const icon = (b.match(/<dt class="([^"]+)"/) || [])[1] || '';
      return { id, type, sub, endAt, icon };
    });
}

/** 纯函数：活动页 HTML → { ongoing, finished }。 */
export function parseActivities(html) {
  const s = String(html || '');
  return {
    ongoing: parseSection(section(s, 'startList')),
    finished: parseSection(section(s, 'endList')),
  };
}

/**
 * 打开活动页并解析。
 * @returns {Promise<{ok:boolean, reason?:string, ongoing?:Array, finished?:Array, title?:string}>}
 */
export async function fetchSignin(session, { courseId, classId, waitMs = 9000 }) {
  const url = `${ENDPOINT}?courseId=${courseId}&jclassId=${classId}`;
  await session.goto(url, waitMs);

  const html = await session.evaluate(
    `(function () {
      var root = document.querySelector('.wid1100') || document.body;
      return root ? root.outerHTML : '';
    })()`,
  );
  if (typeof html !== 'string' || !html) {
    return { ok: false, reason: '活动页没有读到 DOM（可能被登录墙拦截）' };
  }

  const { ongoing, finished } = parseActivities(html);
  if (!ongoing.length && !finished.length && !/进行中|已结束/.test(html)) {
    return { ok: false, reason: '页面里没有「进行中/已结束」列表——结构可能变了' };
  }
  return { ok: true, ongoing, finished };
}
