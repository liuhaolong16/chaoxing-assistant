/**
 * **npm 发布面**的文档白名单（单一真源）。
 *
 * 背景：`package.json` 的 `files` 曾写 `"docs"`，等于把仓库里 56 份文档全塞进 npm 包
 * （321KB），既撑大了包，也让「包内只有几份必读文档」这句描述一直是假的。
 *
 * 现在 npm 包只带「装 / 用 / 修 / 给 AI」四类必读（份数见 `SHIP_DOCS.length`，不在这里写死）。
 * `scripts/pack-check.mjs` 断言 `package.json.files` 里 docs 项与本清单**双向一致**。
 *
 * 注意：**离线 zip 不受这份清单约束**，它仍是 docs 全量 —— 因为离线包里要能跑
 * `node scripts/selftest.mjs`，而自检会读 `docs/STATUS-SNAPSHOT.md` 等文件。
 * 「npm 精简、离线包完整」这个差异是故意的，两边承诺不同。
 */
export const SHIP_DOCS = [
  // 给 AI 的装载顺序（llms.txt 第一条就指向它）
  'docs/AI-安装引导.md',
  // 给**不想碰命令行的人**的三步：双击装 → 窗口里点登录 → 装一次扩展。
  // 加它是因为「包里有 QUICKSTART，但 QUICKSTART 要求你会 git clone + 敲 node」——
  // 对电脑小白等于没有入口。
  'docs/新手三步.md',
  // 人读的功能清单
  'docs/FEATURE-MATRIX.md',
  // 架构与分层
  'docs/ARCHITECTURE.md',
  // 排障：现象 → 原因 → 处置
  'docs/TROUBLESHOOTING.md',
  // 接 AI 客户端（豆包/千问/WorkBuddy/Claude/Cursor/DSH）
  'docs/AI-CLIENT-INTEGRATION.md',
  // 拉不下 GitHub 时的三条路
  'docs/INSTALL-WITHOUT-GH.md',
  // 接口层（AI 直连 HTTP 时要用）
  'docs/API.md',
  // **目录**：8 份逐客户端的接入卡片（由 scripts/gen-client-docs.mjs 生成）。
  // 为什么整目录进包：npm 用户拿到的就是「装完能直接照着贴配置」的东西，
  // 只把人指向 GitHub 等于在最关键的接入口上要求联网。
  // 目录条目靠 pack-check 的「包里有 docs/AI-CLIENTS/README.md」兜住 ——
  // 只写目录名而目录是空的时候，npm 会一声不响地什么都不带。
  'docs/AI-CLIENTS',

  // ↓ 下面这些是 README / QUICKSTART **直接链到**的文档（2026-12-02 第五位评审 P2：
  //   链到的没随包 = npm 装法下全是死链）。按「用 / 修 / 扩展」分组，不追求多，只补被引用到的。
  'docs/UNINSTALL.md',
  'docs/EXTENSION.md',
  'docs/TROUBLESHOOTING.md',
  'docs/ERROR-SOLUTIONS.md',
  'docs/PUSH-GUIDE.md',
  'docs/REMIND-DELIVERY.md',
  'docs/AUTO-INSTALL.md',
  'docs/INSTALL-WITHOUT-GH.md',
  'docs/LOCAL-BROWSER-POLICY.md',
  'docs/PROGRESS-FINDINGS.md',
  'docs/PEER-INSIGHTS.md',
  'docs/QUIZ-AI-HELP.md',
  'docs/CAPTCHA-AI-HELP.md',
  'docs/EXTERNAL-SOURCES.md',
  'docs/RECON.md',
  'docs/TOOLCHAIN.md',
];

/** 给人和脚本看的一句话摘要，避免各处手写「5 份 / 6 份」。 */
export const SHIP_DOCS_HINT = `npm 包内 docs 仅 ${SHIP_DOCS.length} 份`;
