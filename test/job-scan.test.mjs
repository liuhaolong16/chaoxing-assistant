import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import {
  SCAN_TTL_MS,
  isFresh,
  readScanCache,
  scanCacheFile,
  scanTargets,
  writeScanCache,
} from '../src/api/job-scan.mjs';

const targets = (n) => Array.from({ length: n }, (_, i) => ({ knowledgeId: 1000 + i, title: `k${i}` }));

test('isFresh：TTL 内算新、过期算旧、坏数据算旧（不能因为字段缺失就当缓存可用）', () => {
  const now = 1_000_000_000_000;
  assert.equal(isFresh({ at: now - 1000 }, now, 5000), true);
  assert.equal(isFresh({ at: now - 6000 }, now, 5000), false);
  assert.equal(isFresh({}, now, 5000), false);
  assert.equal(isFresh(null, now, 5000), false);
  assert.equal(isFresh({ at: now + 60_000 }, now, 5000), false, '未来时间戳不可信，当过期');
});

test('scanCacheFile：按 courseId-classId 分文件（不同课不能互相污染）', () => {
  const a = scanCacheFile('D:/h', 1, 2);
  const b = scanCacheFile('D:/h', 1, 3);
  assert.notEqual(a, b);
  assert.match(a.replace(/\\/g, '/'), /\.cxstudy-scan\/1-2\.json$/);
});

test('scanTargets：首次全扫、二次全命中缓存（不再发请求）', async () => {
  let calls = 0;
  const fetchJobs = async ({ knowledgeId }) => {
    calls += 1;
    return { jobs: [{ jobid: `j${knowledgeId}`, type: 'video' }], notOpen: false };
  };

  const first = await scanTargets({ targets: targets(10), fetchJobs, concurrency: 4 });
  assert.equal(first.stats.fetched, 10);
  assert.equal(first.stats.hit, 0);
  assert.equal(calls, 10);

  const second = await scanTargets({
    targets: targets(10),
    fetchJobs: async () => {
      calls += 1;
      return { jobs: [] };
    },
    cache: first.cache,
    concurrency: 4,
  });
  assert.equal(second.stats.hit, 10);
  assert.equal(second.stats.fetched, 0);
  assert.equal(calls, 10, '命中缓存时一次都不该再请求');
});

test('scanTargets：结果与输入同序同长（并发不能打乱对应关系）', async () => {
  const fetchJobs = async ({ knowledgeId }) => {
    // 故意让后面的更快返回，验证顺序不受完成顺序影响
    await new Promise((r) => setTimeout(r, (1100 - knowledgeId) % 7));
    return { jobs: [{ jobid: `j${knowledgeId}` }], notOpen: false };
  };
  const { results } = await scanTargets({ targets: targets(12), fetchJobs, concurrency: 6 });
  assert.equal(results.length, 12);
  results.forEach((r, i) => {
    assert.equal(r.target.knowledgeId, 1000 + i, `第 ${i} 项对错了知识点`);
    assert.equal(r.jobs[0].jobid, `j${1000 + i}`);
    assert.equal(r.fromCache, false);
  });
});

test('scanTargets：单个失败不拖垮整批（该项 error 显形，其它照常）', async () => {
  const fetchJobs = async ({ knowledgeId }) => {
    if (knowledgeId === 1003) throw new Error('boom');
    return { jobs: [{ jobid: `j${knowledgeId}` }] };
  };
  const { results, stats } = await scanTargets({ targets: targets(6), fetchJobs, concurrency: 3 });
  assert.equal(stats.failed, 1);
  assert.match(results[3].error, /boom/);
  assert.equal(results[0].jobs.length, 1);
  assert.equal(results[5].jobs.length, 1);
});

test('scanTargets：节流/限流上限生效（并发不超过设定值）', async () => {
  let inflight = 0;
  let peak = 0;
  const fetchJobs = async () => {
    inflight += 1;
    peak = Math.max(peak, inflight);
    await new Promise((r) => setTimeout(r, 5));
    inflight -= 1;
    return { jobs: [] };
  };
  await scanTargets({ targets: targets(30), fetchJobs, concurrency: 3 });
  assert.ok(peak <= 3, `并发峰值 ${peak} 超过上限 3`);
});

test('缓存落盘后可读回（写坏也不抛，退回空缓存）', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cxscan-'));
  const file = path.join(dir, 'sub', 'x.json');
  assert.equal(writeScanCache(file, { entries: { a: { at: 1, jobs: [] } } }), true);
  assert.deepEqual(readScanCache(file).entries.a.jobs, []);
  fs.writeFileSync(file, '{oops', 'utf8');
  assert.deepEqual(readScanCache(file), { entries: {} });
  fs.rmSync(dir, { recursive: true, force: true });
});

test('SCAN_TTL_MS 是有限正数（别写成 Infinity 图省事）', () => {
  assert.ok(Number.isFinite(SCAN_TTL_MS) && SCAN_TTL_MS > 0 && SCAN_TTL_MS <= 24 * 3600 * 1000);
});
