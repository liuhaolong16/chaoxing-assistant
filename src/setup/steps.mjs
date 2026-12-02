/**
 * 开箱向导的步骤机（纯函数，零 I/O）。
 *
 * 为什么单独抽出来：向导要跑浏览器登录、要装计划任务，都是重副作用；
 * 一旦逻辑和副作用混在一起，就没法单测，也没法给 AI 一个稳定的 `--json` 契约。
 * 所以这里只做三件事：**定义步骤**、**算下一步**、**渲染给人/给机器看的话**。
 *
 * 两条本项目已定的纪律体现在这里：
 *   · 每一步都必须写清「你要做什么」「我在等什么」「失败怎么办」——缺一条就渲染不出来
 *   · 需要持久副作用的那一步（装计划任务）必须带 requiresConsent，默认不执行
 */

/** 七个步骤。id 稳定（JSON 契约的一部分），改的话要同步 docs 与测试 */
export const STEPS = [
  {
    id: 'env',
    title: '环境自检',
    youDo: '不用做，看结果就行。',
    iCheck: 'Node 版本 ≥22、能不能找到 Chrome、配置目录写不写得进去。',
    onFail: '缺 Chrome 就走「cookie 导入」那条路（第 1 步会给命令），不用非得装浏览器。',
  },
  {
    id: 'login',
    title: '登录学习通',
    youDo: '在弹出的浏览器窗口里扫码或输账号密码登录（我碰不到你的密码）。',
    iCheck: '轮询到 `_uid` 与 `uf` 两个 cookie 才算登录成功。',
    onFail: '超时就重跑一次；也可以自己从浏览器导出 cookie 文件，用 `cxstudy auth import <文件>` 直接导入。',
  },
  {
    id: 'verify',
    title: '验证会话',
    youDo: '不用做，我会自己调一次课程列表接口来验。',
    iCheck: '看是否 authenticated，并报**课程数**。',
    onFail: '课程数为 0 不一定是错（教师号/新号/还没选课），这时标「警告」继续走，不拦你。',
  },
  {
    id: 'delivery',
    title: '选提醒方式（可选）',
    youDo: '想要到点提醒就选一个；**不想要就直接跳过**——提醒只是附加功能。',
    iCheck: '只确认你的选择，不碰系统。',
    onFail: '不确定就选 B：手机日历离线也会响，不依赖电脑开机。',
  },
  {
    id: 'install',
    title: '装提醒（可选）',
    youDo: '选 A 就确认一次「要装计划任务」；选 B 只是导出文件；都不要就跳过。',
    iCheck: 'A：回读任务 XML + 真跑一次看日志增长；B：导出事件数 + 时区断言。',
    onFail: 'A 失败会**自动回滚**（删任务和 bat），把原因原样告诉你；B 失败就先用 `cxstudy schedule --week 1` 看看有没有课表。',
    requiresConsent: true,
  },
  {
    id: 'push',
    title: '配推送（可选）',
    youDo: '想把提醒推到手机就粘一条推送地址；不想就跳过。',
    iCheck: '真发一条，看服务端回执。',
    onFail: '失败会给出对应通道的排查要点；跳过完全不影响刷课、课表、备考这些功能。',
  },
  {
    id: 'summary',
    title: '收尾',
    youDo: '不用做，看「明天会发生什么」。',
    iCheck: '打印当前生效的通道、任务计划、以及三条最常用命令和卸载方法。',
    onFail: '这一步只是打印结果，本身不会失败；如果什么都没打印出来，就是中途崩了，重跑一次即可。',
  },
];

export const STEP_IDS = STEPS.map((s) => s.id);

/** 初始状态：全部 pending */
export function initialState() {
  return { steps: Object.fromEntries(STEP_IDS.map((id) => [id, { status: 'pending' }])) };
}

// skip 有两种，必须分开算（否则 `--step` 只跑一步也会显示 7/7）：
//   already-done / 其它原因  → 这一步确实有着落了，算已 settled
//   not-run-this-invocation  → 本次只跑了一步，别的**没跑**，不算 settled
const isSettled = (s) =>
  s && (s.status === 'ok' || (s.status === 'skip' && s.why !== 'not-run-this-invocation'));

/** 打标记（纯函数，返回新 state，不改入参） */
export function mark(state, id, status, detail = {}) {
  if (!STEP_IDS.includes(id)) throw new Error(`未知步骤: ${id}`);
  if (!['ok', 'skip', 'fail', 'blocked', 'pending'].includes(status)) {
    throw new Error(`未知状态: ${status}`);
  }
  return { ...state, steps: { ...state.steps, [id]: { status, ...detail } } };
}

/** 下一步该跑哪个；全跑完返回 null */
export function nextStepId(state) {
  for (const s of STEPS) {
    const cur = state.steps[s.id];
    if (cur && (cur.status === 'fail' || cur.status === 'blocked')) return s.id;
    if (!isSettled(cur)) return s.id;
  }
  return null;
}

export function stepById(id) {
  return STEPS.find((s) => s.id === id) || null;
}

/** 渲染成给人看的三行式（缺字段会渲染成占位符，方便测试发现漏写） */
export function renderStep(step) {
  if (!step) return '';
  return [
    `【${step.title}】`,
    `  你要做什么：${step.youDo || '（缺 youDo）'}`,
    `  我在等什么：${step.iCheck || '（缺 iCheck）'}`,
    `  失败怎么办：${step.onFail || '（缺 onFail）'}`,
  ].join('\n');
}

/** 给 AI 的机器可读回执：当前状态 + 下一步命令 */
export function toJson(state, { nextCommand = null } = {}) {
  const next = nextStepId(state);
  const counts = { ok: 0, skip: 0, fail: 0, blocked: 0, pending: 0 };
  for (const id of STEP_IDS) counts[state.steps[id].status] += 1;
  return {
    steps: STEP_IDS.map((id) => ({ id, title: stepById(id).title, ...state.steps[id] })),
    next,
    nextTitle: next ? stepById(next).title : null,
    nextCommand,
    counts,
    done: next === null,
    requiresConsent: next ? Boolean(stepById(next).requiresConsent) : false,
  };
}

/** 一行进度，例如 "3/7 步完成 · 当前：登录学习通" */
export function progressLine(state) {
  const settled = STEP_IDS.filter((id) => isSettled(state.steps[id])).length;
  const next = nextStepId(state);
  return `${settled}/${STEP_IDS.length} 步完成${next ? ` · 当前：${stepById(next).title}` : ' · 全部完成'}`;
}

/**
 * 每一步的「前置条件」是否满足（纯判断，不执行）。
 * 返回 null 表示可以跑；返回字符串表示为什么不能跑。
 */
export function precheck(state, id, facts = {}) {
  if (id === 'login' && facts.hasCookies) return 'already-logged-in';
  if (id === 'verify' && !facts.hasCookies && !facts.justLoggedIn) return '还没有登录态，先做第 1 步';
  if (id === 'install' && facts.deliveryChosen === 'B' && facts.icsOnly) return 'already-done';
  if (id === 'install' && state.steps.delivery.status !== 'ok') return '还没选提醒方式';
  return null;
}
