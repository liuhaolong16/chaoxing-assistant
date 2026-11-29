/**
 * 通知通道：把一段文本推到手机上。
 *
 * ## 为什么是这五个
 *
 * 全都不用装依赖、不用申请开放平台应用、拿到一个 URL 或 token 就能发：
 *
 * | 通道 | 到手方式 | 手机端体验 |
 * |---|---|---|
 * | `wecom`      企业微信群机器人 | 群设置 → 添加机器人 → 复制 Webhook | 企业微信弹消息 |
 * | `feishu`     飞书自定义机器人 | 群设置 → 添加机器人 → 复制 Webhook | 飞书弹消息 |
 * | `dingtalk`   钉钉群机器人     | 群设置 → 智能群助手 → 自定义 → 复制 Webhook | 钉钉弹消息 |
 * | `serverchan` Server酱         | sct.ftqq.com 登录 → 绑定微信 → 拿 SendKey | **微信服务号**消息 |
 * | `pushplus`   PushPlus        | pushplus.plus 登录 → 拿 token | **微信服务号**消息 |
 * | `file`       本地 outbox     | 什么都不用要 | 写 `~/.cxstudy-toolkit/outbox.jsonl`，**任何 AI 客户端都能读** |
 *
 * 后两个对"不想装企业微信/飞书"的人最省事：绑一次微信就能收。
 *
 * ## 设计约束
 *
 * - **零依赖**：只用 Node 22 自带的 fetch
 * - **失败要显形**：每个通道都验 HTTP 状态 + 业务码（这些 API 常返回 200 但 body
 *   里 `errcode != 0`，只看状态码会得出"推送成功"的假结论）
 */

import fs from 'node:fs';
import path from 'node:path';
import { homePath } from '../paths.mjs';

export const CHANNELS = {
  file: {
    label: '本地 outbox 文件（**任何 AI 客户端都能读**）',
    how:
      '不需要任何 key。写到 ~/.cxstudy-toolkit/outbox.jsonl（一行一条 JSON）。' +
      '豆包 / 千问 / WorkBuddy / DSH 都直接读这个文件——不用谁去连谁，也就没有"某个客户端连不上"的问题。' +
      '想换位置就 --key <路径>。',
    // 这条通道不需要凭据：key 是可选的写入路径
    needsKey: false,
    async send({ text, key, title }) {
      const target = key && String(key).trim() ? String(key).trim() : homePath('outbox.jsonl');
      fs.mkdirSync(path.dirname(target), { recursive: true });
      const line = `${JSON.stringify({ ts: new Date().toISOString(), title: title || '课程提醒', text })}\n`;
      fs.appendFileSync(target, line, 'utf8');
      // 写回读：append 不报错不等于写进去了（磁盘满、权限、路径是目录都可能静默度过）
      const back = fs.readFileSync(target, 'utf8');
      if (!back.includes(line.trim())) return { ok: false, reason: 'write-not-verified（写后读回没找到这条）' };
      return { ok: true, path: target, bytes: Buffer.byteLength(line, 'utf8') };
    },
  },

  wecom: {
    label: '企业微信群机器人',
    how: '企业微信群 → 右上角设置 → 群机器人 → 添加 → 复制 Webhook 地址（形如 https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=xxx）',
    async send({ text, key, webhook }) {
      const url = webhook || `https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=${encodeURIComponent(key)}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ msgtype: 'markdown', markdown: { content: text } }),
      });
      const body = await res.json().catch(() => ({}));
      // 企业微信：成功 errcode=0；失败也常是 HTTP 200
      if (!res.ok) return { ok: false, reason: `http-${res.status}` };
      if (body.errcode !== 0) return { ok: false, reason: `errcode-${body.errcode}: ${body.errmsg || ''}` };
      return { ok: true };
    },
  },

  feishu: {
    label: '飞书自定义机器人',
    how: '飞书群 → 设置 → 群机器人 → 添加自定义机器人 → 复制 Webhook（形如 https://open.feishu.cn/open-apis/bot/v2/hook/xxx）',
    async send({ text, key, webhook }) {
      const url = webhook || `https://open.feishu.cn/open-apis/bot/v2/hook/${key}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ msg_type: 'text', content: { text } }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) return { ok: false, reason: `http-${res.status}` };
      // 飞书：成功 code=0；旧版用 StatusCode=0
      const code = body.code ?? body.StatusCode;
      if (code !== 0) return { ok: false, reason: `code-${code}: ${body.msg || ''}` };
      return { ok: true };
    },
  },

  dingtalk: {
    label: '钉钉群机器人',
    how: '钉钉群 → 群设置 → 智能群助手 → 添加机器人 → 自定义 → 复制 Webhook（形如 https://oapi.dingtalk.com/robot/send?access_token=xxx）',
    async send({ text, key, webhook }) {
      const url = webhook || `https://oapi.dingtalk.com/robot/send?access_token=${encodeURIComponent(key)}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ msgtype: 'markdown', markdown: { title: '课程提醒', text } }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) return { ok: false, reason: `http-${res.status}` };
      if (body.errcode !== 0) return { ok: false, reason: `errcode-${body.errcode}: ${body.errmsg || ''}` };
      return { ok: true };
    },
  },

  serverchan: {
    label: 'Server酱（推到微信）',
    how: 'sct.ftqq.com → 微信扫码登录 → 绑定 → 复制 SendKey（形如 SCTxxxxx）',
    async send({ text, key, title }) {
      const res = await fetch(`https://sctapi.ftqq.com/${encodeURIComponent(key)}.send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ title: title || '课程提醒', desp: text }).toString(),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) return { ok: false, reason: `http-${res.status}` };
      if (body.code !== 0) return { ok: false, reason: `code-${body.code}: ${body.message || ''}` };
      return { ok: true };
    },
  },

  pushplus: {
    label: 'PushPlus（推到微信）',
    how: 'pushplus.plus → 微信扫码登录 → 复制 token',
    async send({ text, key, title }) {
      const res = await fetch('https://www.pushplus.plus/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: key, title: title || '课程提醒', content: text, template: 'markdown' }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) return { ok: false, reason: `http-${res.status}` };
      return judgePushplus(body);
    },
  },

  // 零注册、零费用：**话题名就是地址，也是凭据**。手机装 ntfy App 订阅同名话题即可。
  ntfy: {
    label: 'ntfy（开源 · 免费 · 不用注册）',
    how: '手机装 ntfy App → 订阅一个自定话题（如 cxa-a1b2c3）→ 把这个话题名当 key',
    needsKey: true,
    async send({ text, key, title }) {
      const topic = String(key || '').trim();
      const url = /^https?:\/\//.test(topic) ? topic : `https://ntfy.sh/${encodeURIComponent(topic)}`;
      const res = await fetch(url, {
        method: 'POST',
        // 标题头只放 ASCII：ntfy 的 header 不接受中文；中文正文放在 body 里
        headers: { Title: toAsciiHeader(title || 'cxstudy'), Priority: 'default', Tags: 'books' },
        body: String(text || ''),
      });
      const body = await res.json().catch(() => ({}));
      return judgeNtfy(res.status, body);
    },
  },

  /**
   * Bark（iOS，**官方 App**，免费）—— https://api.day.app
   * 两种给 key 的方式都认：只给 device_key，或给整条 https://api.day.app/<key>/
   * 用 POST /push 而不是 URL 路径：能带 group 与 level，中文不用自己编码。
   * 注意：`ggsuper` 是国产「全能消息推送」（Bark 兼容），不是这个。
   */
  bark: {
    label: 'Bark（iOS 官方 App，免费）',
    how: 'Bark App 首页复制 device_key（或整条 https://api.day.app/xxxxx/）→ cxa notify setup --channel bark --key <key>',
    async send({ text, key, title }) {
      const raw = String(key || '').trim();
      const m = raw.match(/https?:\/\/api\.day\.app\/([A-Za-z0-9_-]+)/);
      const k = m ? m[1] : raw;
      if (!/^[A-Za-z0-9_-]{8,}$/.test(k)) {
        return { ok: false, reason: 'key 不像 Bark 的 device_key（应为 8 位以上的字母数字）' };
      }
      const res = await fetch('https://api.day.app/push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          device_key: k,
          title: title || 'cxstudy 提醒',
          body: String(text || ''),
          group: 'cxstudy',
          level: 'active',
        }),
      }).catch((e) => ({ status: 0, err: e }));
      if (res.err) return { ok: false, reason: `network: ${res.err.name || 'error'}` };
      const body = await res.json().catch(() => ({}));
      if (res.status === 200 && (body.code === 200 || body.code === '200')) return { ok: true };
      return { ok: false, reason: `bark 返回 ${res.status}：${JSON.stringify(body).slice(0, 120)}` };
    },
  },

  /**
   * 通用出口：任何「给你一条 URL 就能收推送」的 App/服务都能用。
   * 先 POST（把正文当 text/plain，中文标题进 body），POST 不通再退回 GET（带 query）。
   * 国内那些「全能推送 / Bark 兼容」客户端大多吃这两种之一。
   */
  url: {
    label: '通用地址（任意能收 HTTP 的推送服务 / App）',
    how: '把服务给你的那条推送地址整条当 key（http/https 开头）；先 POST，不通再 GET',
    async send({ text, key, title }) {
      const u = String(key || '').trim();
      if (!/^https?:\/\//i.test(u)) return { ok: false, reason: 'not-a-url（要给完整地址，含 http:// 或 https://）' };
      const body = `${title ? `${title}\n\n` : ''}${text || ''}`;
      let res = await fetch(u, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        body,
      }).catch((e) => ({ status: 0, err: e }));
      if (res.status === 404 || res.status === 405 || res.status === 400 || res.status === 0) {
        // 退回 GET：很多国产推送客户端只认 query
        const sep = u.includes('?') ? '&' : '?';
        const g = `${u}${sep}title=${encodeURIComponent(title || 'cxstudy')}&content=${encodeURIComponent(body)}`;
        res = await fetch(g, { method: 'GET' }).catch((e) => ({ status: 0, err: e }));
      }
      return judgeUrl(res.status, res.err);
    },
  },

  /**
   * 全能消息推送 Bark（www.ggsuper.com.cn）——官方 OpenAPI。
   * 参数：title / msg / token / issecure=0 / msgType=1
   * 成功码是字符串 "80000000"（不是数字 200），必须按字符串比。
   */
  ggsuper: {
    label: '全能消息推送（国产 App，走它自己的服务器）',
    how: 'App 里复制 32 位 token → cxa notify setup --channel ggsuper --key <token>',
    async send({ text, key, title }) {
      const res = await fetch('https://www.ggsuper.com.cn/push/api/v1/sendMsg3_New.php', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title || 'cxstudy 提醒',
          msg: String(text || ''),
          token: String(key || '').trim(),
          issecure: 0,
          msgType: 1,
          sender: 'cxstudy',
        }),
      });
      const body = await res.json().catch(() => ({}));
      return judgeGgsuper(res.status, body);
    },
  },
};

/**
 * 全能消息推送的判定（纯函数）。错误码来自官方文档：
 * 0 网络/无效数据 · 200 token 错 · 300 频繁（1 小时最多 3 次）· 400 当天次数用完 · 500 被拉黑 · 1000 风控封号
 */
export function judgeGgsuper(status, body) {
  const code = body && body.code != null ? String(body.code) : '';
  if (status === 200 && code === '80000000') return { ok: true, receipt: '80000000' };
  const why = {
    '0': '网络原因或无效数据',
    '200': 'token 错误或已失效',
    '300': '请求过于频繁——普通用户 1 小时最多 3 次',
    '400': '接收方当天次数已用完',
    '500': '已被对方拉黑',
    '1000': '风控判定异常行为，已封号',
  };
  if (!code) return { ok: false, reason: `http-${status}（响应里没有 code）` };
  return { ok: false, reason: `code-${code}${why[code] ? `：${why[code]}` : ''}` };
}

/**
 * 通用出口的判定：只认 2xx。
 * 这条通道**没有业务码可验**（每家不一样），所以如实说明它的判据比别家弱：
 * 2xx 只代表对方收下了请求，不代表你的手机响了。
 */
export function judgeUrl(status, err) {
  if (err) return { ok: false, reason: `network: ${err.name || 'error'}` };
  if (status >= 200 && status < 300) return { ok: true, weak: '2xx 只代表对方收下请求，手机是否响要你自己确认' };
  return { ok: false, reason: `http-${status}` };
}

/** ntfy 的 Title 头必须是 ASCII：中文直接给一个固定英文标题，正文里再写中文 */
function toAsciiHeader(s) {
  const t = String(s || '').trim();
  return /^[\x20-\x7e]+$/.test(t) ? t : 'cxstudy';
}

/**
 * ntfy 的判定（纯函数）。
 * 成功时响应 JSON 里有 `id`——那是服务端签发的回执，比只看 200 可靠。
 */
export function judgeNtfy(status, body) {
  const parsed = body && typeof body === 'object' ? body : null;
  if (status === 200 && parsed && parsed.id) return { ok: true, receipt: parsed.id };
  if (status === 200) return { ok: false, reason: 'no-id（200 但响应里没有 id，可能不是 ntfy 的响应）' };
  return { ok: false, reason: `http-${status}${parsed && parsed.error ? `: ${parsed.error}` : ''}` };
}

/**
 * PushPlus 的业务码判定（纯函数，方便单测与排错）。
 *
 * **这个 API 的成功码是 200，不是 0**——它和企微的 errcode=0、Server酱的 code=0
 * 都不一样。写错判定会让"发失败"显示成 ✓。
 */
export function judgePushplus(body) {
  const code = body && body.code;
  if (code === 200) return { ok: true };
  if (code == null) return { ok: false, reason: 'no-code（响应里没有 code 字段，可能不是 PushPlus 的响应）' };
  return { ok: false, reason: `code-${code}: ${(body && (body.msg || body.message)) || ''}` };
}

/**
 * Server酱的业务码判定（成功 code === 0）。
 * 与 PushPlus 的成功码不同，别混用。
 */
export function judgeServerchan(body) {
  const code = body && body.code;
  if (code === 0) return { ok: true };
  if (code == null) return { ok: false, reason: 'no-code（响应里没有 code 字段）' };
  return { ok: false, reason: `code-${code}: ${(body && (body.message || body.msg)) || ''}` };
}

/**
 * 按配置发一条通知。
 *
 * @param {{channel:string, key?:string, webhook?:string, title?:string}} cfg
 * @param {string} text
 * @returns {Promise<{ok:boolean, channel:string, reason?:string}>}
 */
export async function notify(cfg, text) {
  const ch = CHANNELS[cfg.channel];
  if (!ch) {
    return { ok: false, channel: cfg.channel, reason: `unknown-channel（可用：${Object.keys(CHANNELS).join(' / ')}）` };
  }
  if (ch.needsKey !== false && !cfg.key && !cfg.webhook) {
    return { ok: false, channel: cfg.channel, reason: 'no-key（缺少 key 或 webhook）' };
  }
  try {
    const r = await ch.send({ text, key: cfg.key, webhook: cfg.webhook, title: cfg.title });
    return { ...r, channel: cfg.channel };
  } catch (e) {
    // 网络错误要显形，不能当成"发过了"
    return { ok: false, channel: cfg.channel, reason: `network: ${e.message}` };
  }
}
