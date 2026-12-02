/**
 * 判据结论行（第十位评审 #17 的对策）。
 *
 * 问题：verify-all 只验「退出码 0 且输出非空」，所以「打印一行假绿、什么都不查」
 * 也能通过（实测 0.0s 绿）。它防住了**静默通过**，没防住**假声明**。
 *
 * 对策：内容类判据必须打印一行机器可读的结论 `GATE <name> PASS|FAIL`。
 * verify-all 对「必须给结论」的步骤（REQUIRED_VERDICT）要求看到该行，
 * 缺了就判红——「有输出」不再等于「有结论」。
 *
 * **走 stderr**：这些脚本的 stdout 可能在 `--json` 模式下是唯一合法 JSON，
 * 结论行混进去会把 JSON 解析打坏（layering 的三个测试就是这么炸的）。
 * verify-all 拼的是 `stdout + stderr`，所以写 stderr 一样能被看到。
 */
export function verdict(name, ok, detail = '') {
  const tail = detail ? ` ${detail}` : '';
  console.error(ok ? `GATE ${name} PASS${tail}` : `GATE ${name} FAIL${tail}`);
}

/** 一步到位：打结论行并退出。 */
export function finish(name, ok, detail = '') {
  verdict(name, ok, detail);
  process.exit(ok ? 0 : 1);
}
