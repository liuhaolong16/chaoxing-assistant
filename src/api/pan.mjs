/**
 * 云盘（pan-yz.chaoxing.com）。
 *
 * ## 为什么这个模块必须用浏览器
 *
 * 云盘的文件列表是 **JS 异步加载**的，静态 HTML 只有空壳。它的列表接口是：
 *
 *   GET /opt/listres?puid=&shareid=&parentId=&page=&size=**enc**=&orderField=&orderType=
 *
 * `enc` 是**服务端下发的签名**，而且：
 *   - 实测**严格校验**：去掉 enc 或换成错的 → `{"success":false,"data":""}`
 *   - 实测**绑定参数**：用同一个 enc 换 parentId → 拿不到数据
 *   - 实测**反推不出**：试了 43 种「md5(字段拼接)」组合（含超星系列常用 secret）
 *     全未命中，说明还掺了时间戳/随机数/服务端密钥
 *
 * 所以：**开一次 headless Chrome，让页面自己去请求，抓下那条真实 URL，再复用**。
 * 代价约 5-8 秒，但稳。
 *
 * 这是本项目第三处「必须靠浏览器才能拿到的数据」（另两处：任务点记账、章节测验）。
 */

/** 云盘列表接口的路径前缀 */
export const PAN_LIST_PATH = '/opt/listres';

/**
 * 纯函数：解析云盘列表响应。
 *
 * 真实响应形如：
 *   { list: [{name, isfile, filesize, id, encryptedId, uploadDate, modifyDate, suffix, ...}], totalCount }
 *
 * @param {object} json
 * @returns {{ok:boolean, items:Array, total:number, reason?:string}}
 */
export function parsePanList(json) {
  if (!json || typeof json !== 'object') {
    return { ok: false, items: [], total: 0, reason: 'not-object' };
  }
  // 失败响应是 {success:false, data:''}
  if (json.success === false) {
    return { ok: false, items: [], total: 0, reason: 'api-refused' };
  }
  if (!Array.isArray(json.list)) {
    return { ok: false, items: [], total: 0, reason: 'no-list-field' };
  }

  const items = json.list.map((f) => ({
    name: f.name || '(无名字)',
    isFolder: f.isfile === false || f.type === 2,
    size: Number(f.filesize) || 0,
    id: f.id != null ? String(f.id) : null,
    // 下载/进入子目录要用这个，不是 id
    encryptedId: f.encryptedId || null,
    suffix: f.suffix || '',
    uploadDate: f.uploadDate ? new Date(Number(f.uploadDate)) : null,
    modifyDate: f.modifyDate ? new Date(Number(f.modifyDate)) : null,
    filepath: f.filepath || '',
  }));

  return { ok: true, items, total: Number(json.totalCount) || items.length };
}

/**
 * 从一堆 CDP 抓到的请求里，挑出云盘列表那条。
 *
 * `last:true` 用来「进目录」：进目录会在根请求之后**再发一次** listres，
 * 那时该取**最后一个**——取第一个拿到的还是根目录（这是最容易写错的地方，
 * 而且错了不报错，只是安静地又列一次根）。
 */
export function pickPanListUrl(requests, { last = false } = {}) {
  const hit = [];
  for (const r of requests) {
    const u = typeof r === 'string' ? r : r.url;
    if (u && u.includes(PAN_LIST_PATH) && u.includes('enc=')) hit.push(u);
  }
  if (!hit.length) return null;
  return last ? hit[hit.length - 1] : hit[0];
}

/**
 * 列云盘根目录。**需要浏览器**。
 *
 * @param {object} deps {ChromeSession, loadCookies, request}
 * @param {{waitMs?:number, parentId?:string}} [opts]
 */
/**
 * 读云盘目录。`path` 为空 = 根目录；给了 = 先进这个子目录再读。
 *
 * 进目录为什么必须靠「双击页面上的目录项」而不是自己拼 URL：
 * `enc` 是服务端签名且**绑定参数**（同一个 enc 换 parentId → 拿不到数据，
 * 见本文件顶部实测记录）。所以只能让页面自己发请求，我们再抓那条 URL。
 * 代价：仍是约 8 秒，且**多一次点击**。
 */
export async function listPanRoot(deps, opts = {}) {
  const { ChromeSession, loadCookies, request } = deps;
  const waitMs = opts.waitMs ?? 8000;
  const wantPath = (opts.path || '').trim();

  const cookies = await loadCookies();
  if (!cookies || !Object.keys(cookies).length) {
    return { ok: false, items: [], total: 0, reason: 'no-cookie' };
  }

  const session = await ChromeSession.launch({ headless: true });
  const seen = [];
  let enterNote = null; // 进目录成功后记住进去的是哪个，供返回值回显
  try {
    await session.setCookies(cookies);
    session.on('Network.requestWillBeSent', (p) => {
      const r = p.params || p;
      if (r && r.request && r.request.url) seen.push(r.request.url);
    });
    await session.goto(opts.url || 'https://pan-yz.chaoxing.com/', waitMs);

    if (wantPath) {
      // 实测（2026-12-02）：
      //   ul.dataBody_td 上 dispatch 双击 → **不触发**任何目录请求（而且不报错，静悄悄的）
      //   span.name-hover 上 .click()      → ✅ 触发，parentId 从根的 1051… 变成子目录的 1059…
      // 所以点最小的那个 span，别点整行。这是「点了没反应也不报错」那类坑，只能靠实测发现。
      const clicked = await session.evaluateJson(`JSON.stringify((() => {
        const target = ${JSON.stringify(wantPath)};
        const spans = document.querySelectorAll('span.name-hover');
        for (const s of spans) {
          if ((s.innerText || '').trim() === target) { s.click(); return { ok: true, text: target, via: 'span' }; }
        }
        // 退一步：文字容器本身（有些条目没有 name-hover）
        for (const d of document.querySelectorAll('div.dataBody_text')) {
          if ((d.innerText || '').trim() === target) { d.click(); return { ok: true, text: target, via: 'div' }; }
        }
        const names = [];
        for (const s of spans) {
          const t = (s.innerText || '').trim();
          if (t) names.push(t);
        }
        return { ok: false, names: names.slice(0, 20) };
      })())`);

      if (!clicked || !clicked.ok) {
        // 找不到就如实报（并把根目录里有哪些名字带回去，省得用户要再跑一次根目录）
        return {
          ok: false,
          items: [],
          total: 0,
          reason: 'no-such-folder',
          wantPath,
          candidates: (clicked && clicked.names) || [],
        };
      }
      enterNote = clicked.text;
      // 等目录请求发出（页面是异步渲染的，抢早了抓到的是根目录）
      await new Promise((r) => setTimeout(r, 2500));
    }
  } finally {
    await session.close().catch(() => {});
  }

  // 进目录时必须取**最后**一条 listres：第一个永远是根目录的
  const listUrl = pickPanListUrl(seen, { last: Boolean(wantPath) });
  if (!listUrl) {
    return { ok: false, items: [], total: 0, reason: 'no-listreq', captured: seen.length };
  }

  const r = await request(listUrl);
  if (!r.json) return { ok: false, items: [], total: 0, reason: 'not-json' };

  const parsed = parsePanList(r.json);
  return { ...parsed, listUrl, path: enterNote || undefined };
}
