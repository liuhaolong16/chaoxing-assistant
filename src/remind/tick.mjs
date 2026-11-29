/**
 * 提醒的「到点」部分：一次性 tick + 各平台调度器的安装说明。
 *
 * 设计上的取舍（不是偷懒）：
 *   - **不自己建计划任务**。建了就是持久副作用：卸载不干净会天天后台跑、
 *     报错在用户看不见的地方。所以 `cxa remind --tick` 只做一次、幂等、可随时删。
 *   - **`--schedule <平台>` 只打印命令，不执行**。用户复制粘贴，就知道自己装了什么。
 *   - **状态落本地文件**（remind-state.json），不占任何服务端。删文件 = 全部重新提醒。
 *   - 这样才可分发：别人 `npm i -g` 之后，三行命令就能接上 cron / launchd / 计划任务，
 *     豆包这类只能读文件或调命令的客户端同样能用（读 outbox 或自己调 tick）。
 */
import fs from 'node:fs';
import path from 'node:path';

const GRACE_MS = 5 * 60 * 1000; // 迟到 5 分钟内还算「到点」，避免 tick 抖动漏掉
const KEEP_MS = 7 * 86400000; // 状态里只留 7 天前的记录，防止无限增长

/**
 * 从事件表里挑出「该推了但还没推过」的。
 * 纯函数：now / pushed 都注入，方便单测。
 *
 * @param {Array<{id:string,start:number}>} events
 * @param {{now:number, windowMin:number, pushed?:Record<string,string>}} opt
 * @returns {{due:Array, skipped:number}}
 */
export function pickDue(events, { now, windowMin = 30, pushed = {} } = {}) {
  const until = now + windowMin * 60000;
  const due = [];
  let skipped = 0;
  for (const e of events || []) {
    if (!Number.isFinite(e.start)) continue;
    if (e.start < now - GRACE_MS || e.start > until) continue;
    if (pushed[e.id]) {
      skipped++;
      continue;
    }
    due.push(e);
  }
  due.sort((a, b) => a.start - b.start);
  return { due, skipped };
}

/** 读状态；文件坏了当作空（坏状态不该让整条提醒链停摆） */
export function loadState(file) {
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    return { pushed: raw && typeof raw.pushed === 'object' && raw.pushed ? raw.pushed : {} };
  } catch {
    return { pushed: {} };
  }
}

/** 写状态：先剪掉 7 天前的记录，再原子写（tmp + rename，避免半截文件） */
export function saveState(file, state, now = Date.now()) {
  const pushed = {};
  for (const [id, at] of Object.entries(state.pushed || {})) {
    const t = Date.parse(at);
    if (Number.isFinite(t) && now - t < KEEP_MS) pushed[id] = at;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify({ pushed, updatedAt: new Date(now).toISOString() }, null, 2)}\n`, 'utf8');
  fs.renameSync(tmp, file);
  return { pushed };
}

/**
 * 各平台怎么装。**只返回文字，不执行任何命令。**
 * 用 `cxa` 而不是绝对路径——这样别人装完（npm i -g）直接能用，不依赖我的目录结构。
 */
export function schedulerRecipes({ kind, nodePath, cliPath, batPath } = {}) {
  const k = String(kind || '').toLowerCase();
  const cmd = 'cxa remind --tick --window 30';
  const head =
    '下面这些命令我都没有执行，你自己复制粘贴。装完记得先用 `cxa remind --tick` 手动跑一次，确认它能通。';

  const body = (which) => {
    if (which === 'windows') {
      // 两条都给：PATH 版最干净；没装 PATH 的走 .bat（**不要**在 /TR 里塞嵌套双引号，
      // cmd 会把 ""E:\a b\node.exe"" 解析坏，实测过）
      const abs =
        nodePath && cliPath
          ? `"${nodePath}" "${cliPath}" remind --tick --window 30`
          : 'node "<项目目录>\\src\\cli.mjs" remind --tick --window 30';
      const bat = batPath || '<项目目录>\\cxa-remind.bat';
      const lines = [
        '【Windows · 计划任务】每 15 分钟跑一次（当前用户，不需要管理员）',
        '',
        '① 如果 `cxa` 已经在 PATH 里（npm i -g 装的），一条就够：',
        `schtasks /Create /TN "cxa-remind" /SC MINUTE /MO 15 /TR "${cmd}" /F`,
        '',
        '② 如果是解压即用 / 没装到 PATH，走 .bat（**别把两条带引号的路径直接塞进 /TR**，',
        '   cmd 会把嵌套引号解析坏，最后报「参数错误」）。先建这个 .bat：',
        '',
        `   ${bat}`,
        '   内容两行：',
        '     @echo off',
        `     ${abs}`,
        '',
        '   然后指向它：',
        `   schtasks /Create /TN "cxa-remind" /SC MINUTE /MO 15 /TR "${bat}" /F`,
      ];
      lines.push(
        '',
        '查看： schtasks /Query /TN "cxa-remind" /V /FO LIST',
        '删除： schtasks /Delete /TN "cxa-remind" /F',
        '立刻验证一次： schtasks /Run /TN "cxa-remind"',
        '',
        '注意：',
        '- 计划任务的输出默认看不到，失败是**静默**的。想留证据就在命令末尾加重定向：',
        `  ... /TR "cmd /c ${abs} >> \\"%USERPROFILE%\\cxa-remind.log\\" 2>&1"`,
        '- 计划任务默认在用户未登录时不跑；锁屏一般仍在跑，**关机/睡眠不跑**。',
        '- 电脑睡眠时错过的提醒，唤醒后 tick 会在 5 分钟宽限内补推；超过就跳过（不会半夜补一堆）。',
      );
      return lines.join('\n');
    }
    if (which === 'macos') {
      return [
        '【macOS · launchd】每 15 分钟跑一次',
        '',
        '1) 写 ~/Library/LaunchAgents/com.cxa.remind.plist，其中 ProgramArguments 是',
        '   ["/usr/local/bin/cxa","remind","--tick","--window","30"]，StartInterval 填 900（秒）',
        '2) launchctl load ~/Library/LaunchAgents/com.cxa.remind.plist',
        '   卸载：launchctl unload ~/Library/LaunchAgents/com.cxa.remind.plist',
        '',
        '注意：launchd 里拿不到你终端里的 PATH，`cxa` 要写绝对路径。',
      ].join('\n');
    }
    return [
      '【Linux · cron】每 15 分钟跑一次',
      '',
      'crontab -e  然后加一行：',
      `*/15 * * * * ${cmd} >> ~/.cxstudy-toolkit/remind.log 2>&1`,
      '',
      '查看： crontab -l',
      '注意：cron 的环境变量很少，`cxa` 要用绝对路径（which cxa 查一下）。',
    ].join('\n');
  };

  if (k === 'windows' || k === 'macos' || k === 'linux') return [head, '', body(k)].join('\n');

  return [
    head,
    '',
    `推荐命令（一次、幂等、可随时删）：${cmd}`,
    '',
    body('windows'),
    '',
    body('macos'),
    '',
    body('linux'),
    '',
    '【不想装调度器也行】',
    '- 手机日历：`cxa remind --ics <目录>` 导 .ics，导入后手机自己提醒，零后台。',
    '- 让 AI 顺手看：`cxa remind` 每次查的时候顺便告诉你；`file` 通道会把到点消息写进 outbox。',
  ].join('\n');
}
