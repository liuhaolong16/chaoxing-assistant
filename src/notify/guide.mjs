/**
 * 推送接入指南（`cxa notify guide`）与 key 形状校验。
 *
 * 为什么把「指南」写进代码而不是只写在 docs 里：
 * 用户/别的 AI 在终端里跑到一半时，最需要的是**下一步该点哪里**，
 * 而不是去翻一个 200 行的 markdown。docs 那份是给人通读的，这份是给"当场照着做"的。
 *
 * 这里只做两件可判定的事：
 *   1. 打印分步指南（含失败的常见原因，按真实错误码归类）；
 *   2. 校验 key 的形状（长度/字符集）——**不校验它是否有效**，有效性只有真发一条才知道。
 */

/**
 * 校验 key 的「形状」。只挡明显粘错的（空格、换行、太短、混了中文）。
 * 不判断是否真实有效——那必须真发一条，形状对不代表 token 对。
 */
export function checkKeyShape(channel, key) {
  const k = String(key == null ? '' : key);
  // 从网页复制时带首尾空格/换行是常态——**自动剪掉**，不因此报错（报错只会让人反复重试）
  const t = k.trim();
  if (!t) return { ok: false, reason: 'key 是空的' };
  // 但**中间**有空白一定是复制错了（粘了两段，或换了行）
  if (/\s/.test(t)) return { ok: false, reason: 'key 中间含空格或换行——常见于复制时带上了换行' };

  if (channel === 'pushplus') {
    if (!/^[A-Za-z0-9]{16,64}$/.test(t)) {
      return { ok: false, reason: `PushPlus 的 token 应该是 16~64 位字母数字，你这串是 ${t.length} 位（含其它字符）` };
    }
    return { ok: true };
  }
  if (channel === 'serverchan') {
    if (!/^SCT[A-Za-z0-9]{8,}$/.test(t)) {
      return { ok: false, reason: 'Server酱 的 SendKey 以 SCT 开头，检查是不是复制成了别的字段' };
    }
    return { ok: true };
  }
  if (channel === 'wecom' || channel === 'feishu' || channel === 'dingtalk') {
    if (!/^https:\/\//.test(t)) {
      return { ok: false, reason: `${channel} 要的是完整 Webhook 网址（https://…），不是 key` };
    }
    return { ok: true };
  }
  return { ok: true };
}

const GUIDE_PUSHPLUS = `PushPlus 接入（推到微信，约 2 分钟，免费额度够个人用）

第 1 步 · 扫码登录
  浏览器打开  https://www.pushplus.plus/
  点右上角「登录」→ 用微信扫码（不需要注册账号）

第 2 步 · 关注公众号（**最容易漏，漏了就收不到**）
  扫码登录后页面会提示关注公众号「pushplus 推送加」。
  没关注的话，接口会返回成功但微信里什么都没有。

第 3 步 · 复制 token
  登录后进「一对一推送」页面，页面上有一串「token」，
  形如 32 位左右的字母数字（没有空格、没有换行）。

第 4 步 · 一条命令接上并当场验证
  cxa notify setup --channel pushplus --key <把token粘这里>

  它会：保存配置 → 立刻真发一条 → 报告服务端回执。
  **以你微信真的收到为准**，命令返回 ✓ 只说明服务端受理了。

第 5 步 · 让"到点"自动用它
  cxa remind --tick --window 30        # 手动跑一次确认内容对不对
  然后按 cxa remind --schedule windows 打印的命令装计划任务

常见失败（照这个顺序查）
  ┌ 你看到的                      ┌ 真正的原因
  │ code-999 / 无 code            │ token 复制错或已重置
  │ 服务端 ✓ 但微信没收到          │ 没关注公众号「pushplus 推送加」
  │ code 提示额度                 │ 免费额度用完（换 Server酱 或第二天）
  │ http- 超时                    │ 网络到 pushplus.plus 不稳，重试
  └───────────────────────────────┴──────────────────────────────

安全提醒
  token 等同于"能给你发微信"的钥匙，别贴进公开仓库/群里。
  它只存在本机 ~/.cxstudy-toolkit/notify.json（已在 .gitignore 里）。`;

const GUIDE_SERVERCHAN = `Server酱 接入（推到微信，和 PushPlus 二选一）

第 1 步 · 打开  https://sct.ftqq.com/  用微信扫码登录
第 2 步 · 关注公众号「Server酱」
第 3 步 · 在「SendKey」页面复制以 SCT 开头的那串
第 4 步 · cxa notify setup --channel serverchan --key SCTxxxxx
第 5 步 · cxa remind --tick --window 30  确认内容 → 按 --schedule 装计划任务

常见失败：SendKey 复制成别的字段（必须以 SCT 开头）、没关注公众号、
免费条数用完（Server酱免费档每天有限）。`;

const GUIDE_WECOM = `企业微信群机器人 接入（推到企业微信群，适合已经有企业微信的人）

第 1 步 · 在企业微信里建一个只有自己的群（或任意群）
第 2 步 · 群右上角 → 群机器人 → 添加 → 新建
第 3 步 · 复制形如 https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=xxx 的地址
第 4 步 · cxa notify setup --channel wecom --key "<整个网址>"
第 5 步 · 同上：先 --tick 手动跑，再装计划任务

注意：没有企业微信租户就用不了这条——那是组织能力，不是个人能自建的。`;

const GUIDE_FILE = `本地 outbox（零凭据，任何 AI 客户端都能读）

  cxa notify set --channel file
  cxa notify test
  # 结果写进 ~/.cxstudy-toolkit/outbox.jsonl（一行一条 JSON）

豆包 / 千问 / WorkBuddy / DSH 都只要读这个文件就能拿到提醒内容。
缺点：它不会响——要"手机弹一下"必须用 PushPlus / Server酱 / 群机器人。`;

/** 按通道返回分步指南；不传或未知通道时给总览。 */
export function pushGuide(channel) {
  const c = String(channel || '').toLowerCase();
  if (c === 'pushplus') return GUIDE_PUSHPLUS;
  if (c === 'serverchan' || c === 'server') return GUIDE_SERVERCHAN;
  if (c === 'wecom') return GUIDE_WECOM;
  if (c === 'file') return GUIDE_FILE;
  return [
    '想看哪条通道怎么接：cxa notify guide <通道>',
    '',
    '  pushplus   推到微信（推荐：扫码即用，2 分钟）',
    '  serverchan 推到微信（备选）',
    '  wecom      推到企业微信群（需要企业微信）',
    '  file       写到本地文件（零凭据，但不会响）',
    '',
    '拿到 key 后一条命令接上并当场验证：',
    '  cxa notify setup --channel pushplus --key <token>',
  ].join('\n');
}
