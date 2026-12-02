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
  if (channel === 'ntfy') {
    // 话题名会进 URL：只允许 ntfy 认的字符，防止把空格/中文塞进去变成坏请求
    if (!/^[A-Za-z0-9_-]{4,64}$/.test(t)) {
      return {
        ok: false,
        reason: `ntfy 的话题名只能是 4~64 位字母/数字/下划线/短横线，你这串是「${t.slice(0, 20)}…」（${t.length} 位）`,
      };
    }
    return { ok: true };
  }
  if (channel === 'ggsuper') {
    if (!/^[0-9a-fA-F]{32}$/.test(t)) {
      return { ok: false, reason: 'ggsuper 的 token 是 32 位十六进制，检查是不是复制成了别的字段' };
    }
    return { ok: true };
  }
  if (channel === 'bark') {
    // 允许两种：只给 device_key，或给整条 https://api.day.app/<key>/
    const m = t.match(/https?:\/\/api\.day\.app\/([A-Za-z0-9_-]+)/);
    const k = m ? m[1] : t;
    if (!/^[A-Za-z0-9_-]{8,}$/.test(k)) {
      return { ok: false, reason: 'Bark 的 device_key 是 8 位以上的字母数字（也可以直接粘整条 https://api.day.app/xxxxx/）' };
    }
    return { ok: true };
  }
  if (channel === 'url') {
    if (!/^https?:\/\//i.test(t)) {
      return { ok: false, reason: '通用地址要给完整 URL（https://… 开头），不是 key 或 token' };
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
  cxa remind --tick --window 70        # 手动跑一次确认内容对不对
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
第 5 步 · cxa remind --tick --window 70  确认内容 → 按 --schedule 装计划任务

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

const GUIDE_NTFY = `ntfy 接入（**零注册、零费用、开源**，最省的一条）

第 1 步 · 手机上装 App
  Android：应用商店搜「ntfy」（开源，F-Droid / Play 都有）
  iPhone：App Store 搜「ntfy」

第 2 步 · 自己编一个话题名（**它既是地址也是密码**）
  例如  cxa-a1b2c3study
  知道话题名的人就能收到你的提醒——所以别用 123、test 这种。
  默认走公共实例 ntfy.sh；想私密就自建服务端，然后把完整 URL 当 key。

第 3 步 · App 里点「+ / Subscribe to topic」，填刚才那个话题名

第 4 步 · 电脑上一条命令接上并当场验证
  cxa notify setup --channel ntfy --key <你的话题名>

  成功时它打印服务端回执 id（ntfy 响应里的 id 就是"真收下了"的凭据）。

第 5 步 · 接到到点提醒
  cxa remind --tick --window 1440     # 先手动跑，看内容对不对
  cxa remind --schedule windows       # 装计划任务（需你单独同意）

说明
  · 免费：ntfy.sh 公共实例对个人日常提醒够用（有速率限制，正常用碰不到）。
  · 隐私：公共实例上消息内容服务端可读。敏感内容别走；要私密就自建。
  · 可达性：本机实测 https://ntfy.sh 返回 200，可用。
  · 收不到：App 里确认话题名一字不差（大小写也算）、通知权限给足、
    先用 App 自带的"测试消息"试一下。`;

const GUIDE_URL = `通用地址接入（任何一个「给你条 URL 就能收推送」的 App 都能用）

什么时候用这条
  你装了个推送 App（国产的「全能推送 / Bark 兼容」之类），它给了你一条推送地址，
  但不是 ntfy / Pushplus / 企业微信中的任何一种——用这条接。

第 1 步 · 在 App 里找到你的推送地址
  通常是  https://某个域名/xxxxx  这种整条 URL（不是 4 位 key，也不是 token）

第 2 步 · 一条命令接上并当场验证
  cxa notify setup --channel url --key "<把整条地址粘这里>"

  我会先 POST（正文放在 body 里），如果对方不认 POST（400/404/405），
  自动退回 GET（title/content 放 query 里）——国产客户端大多吃这两种之一。

第 3 步 · 看到「✓ 服务端已受理」后，**去手机上确认真的收到了**
  这条通道**没有统一业务码可验**，2xx 只代表对方收下了请求。
  所以它的判据比 ntfy/PushPlus 弱：必须你亲眼确认一次。

注意
  · 地址里通常带一个随机 ID，等于密码，别公开。
  · 第三方推送 App 的通病：耗电、被系统清理后台后收不到、隐私不明。
    能用官方 App（ntfy / Bark）就别用第三方聚合的。
  · 收不到时先确认 App 有「通知权限」和「后台运行/自启动」白名单。`;

const GUIDE_BARK = `Bark（iOS 官方 App，免费）接入 —— api.day.app

第 1 步 · App 里复制 device_key
  Bark App 首页 → 复制那条 key（形如 https://api.day.app/xxxxx/ 里的 xxxxx）
  **整条地址直接粘也行**，本项目两种都认。

第 2 步 · 一条命令接上并当场验证
  cxa notify setup --channel bark --key <device_key>
  成功时 api.day.app 返回 {"code":200,"message":"success"}。

第 3 步 · 手机上确认真的收到（必须亲眼看一次）
  code 200 只说明服务端收下了；手机没收到先看下面的「最后一公里」。
`;

const GUIDE_GGSUPER = `全能消息推送（www.ggsuper.com.cn）接入 —— 国产 App，走它自己的服务器

⚠️ 先看这条限制：**普通用户 1 小时最多收 3 条**（官方文档写明）。
   所以它只适合"一天几条"的提醒；**不要**拿它做高频推送，1 小时内第 4 条会返回 code 300。
   本项目的 remind 会把同一次的多条提醒合并成一条发，正常不会撞。

第 1 步 · App 里复制 token
  「全能消息推送 Bark」App → 我的 / 设置 → 复制那串 **32 位 token**

第 2 步 · 一条命令接上并当场验证
  cxa notify setup --channel ggsuper --key <32位token>

  成功时服务端返回 {"code":"80000000","msg":"Success"}。
  **这个码是字符串，不是数字 200**——本项目按字符串比，别被 200 误导。

第 3 步 · 手机上确认真的收到（必须亲眼看一次）
  2xx + 80000000 只说明服务端收下了；手机没收到时按第九节排错。

错误码对照（官方文档）
  0     网络原因或无效数据
  200   token 错误或已失效
  300   请求过于频繁（1 小时最多 3 次）
  400   接收方当天次数已用完
  500   已被对方拉黑
  1000  风控判定异常，已封号`;

/** 按通道返回分步指南；不传或未知通道时给总览。 */
/**
 * 最后一公里：通道配好了、服务端也返回成功，手机却不一定弹——
 * 因为 App 的**通知权限**可能没开（尤其是 iOS 第一次装）。
 * 这条漏了会让用户以为「工具坏了」，所以每个通道的引导末尾都挂上。
 */
const LAST_MILE = [
  '★ 最后一公里（最容易漏的一步）：去手机设置里给这个 App 开通知权限',
  '  iOS：设置 → 通知 → <App 名> → 允许通知（横幅 / 锁屏 / 声音都打开）',
  '  Android：设置 → 应用 → <App 名> → 通知 → 允许',
  '',
  '  没开这一项的表现：服务端成功、App 里能看到消息，但手机不弹、不响。',
  '',
  '  开了之后回来再验一次：cxa notify test',
].join('\n');

export function pushGuide(channel) {
  const c = String(channel || '').toLowerCase();
  let g = null;
  if (c === 'pushplus') g = GUIDE_PUSHPLUS;
  else if (c === 'serverchan' || c === 'server') g = GUIDE_SERVERCHAN;
  else if (c === 'wecom') g = GUIDE_WECOM;
  else if (c === 'ntfy') g = GUIDE_NTFY;
  else if (c === 'ggsuper') g = GUIDE_GGSUPER;
  else if (c === 'bark') g = GUIDE_BARK;
  else if (c === 'url') g = GUIDE_URL;
  else if (c === 'file') g = GUIDE_FILE;
  if (g) return [g, '', LAST_MILE].join('\n');
  return [
    '想看哪条通道怎么接：cxa notify guide <通道>',
    '',
    '  免费零注册：',
    '    ntfy       开源，装 App 订个话题就能收（推荐先试这条）',
    '    url        任何「给你条 URL 就能收」的推送 App（国产聚合客户端多属这类）',
    '    file       写本地文件，不花钱也不会响',
    '  免费有额度：',
    '    ggsuper    国产 App，1 小时最多 3 条（够日常提醒，别做高频）',
    '    pushplus   推到微信，扫码即用（个人额度够用）',
    '    serverchan 推到微信（备选）',
    '  有组织才能用：',
    '    wecom      企业微信群机器人（要企业微信）',
    '',
    '拿到 key 后一条命令接上并当场验证：',
    '  cxa notify setup --channel ntfy --key <话题名>',
  ].join('\n');
}
