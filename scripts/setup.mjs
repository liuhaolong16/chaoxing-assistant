#!/usr/bin/env node
/**
 * 开箱向导的脚本入口（实现全在 src/setup/run.mjs，这里只做转发）。
 *
 * 用哪条命令都行：
 *   node scripts/setup.mjs              交互式走完
 *   cxa setup                           同上（CLI 入口）
 *   node scripts/setup.mjs --dry-run    只打印计划
 *   node scripts/setup.mjs --json       机器可读（给 AI 驱动）
 */
import { runSetupWizard } from '../src/setup/run.mjs';

process.exit(await runSetupWizard(process.argv.slice(2)));
