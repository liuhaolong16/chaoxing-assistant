// 「同一份话」的两个出口必须真的一样：`cxa ai-card` 与 `cxa mcp-config --client generic --json` 的 agentCard。
// 同时锁住：结构化客户端（claude-desktop）**不能**被塞进这个字段——那会让它的配置文件变脏。
import assert from 'node:assert/strict';
import test from 'node:test';
import { buildAiCard } from '../src/ai-card.mjs';
import { buildMcpConfig } from '../src/mcp-config.mjs';

const CARD = buildAiCard({ root: '/tmp/fake-install', version: '9.9.9' });

test('card 里必须带真实安装路径与版本（不写死文档）', () => {
  assert.match(CARD.text, /\/tmp\/fake-install/);
  assert.match(CARD.text, /9\.9\.9/);
});

test('card 必须写明「不代写作业 / 不在考试中答题」（边界要能被 AI 读到）', () => {
  assert.match(CARD.text, /不代写作业/);
  assert.match(CARD.text, /考试中答题/);
});

test('card 必须交代「连不上时会明说」（否则用户会把失败当成功）', () => {
  assert.match(CARD.text, /连不上时会明说|不会假装成功/);
});

test('generic 的描述符里带同一份话（用户要求的「输出同一份」）', () => {
  const r = buildMcpConfig('generic', { cardText: CARD.text });
  assert.equal(r.config.agentCard, CARD.text);
  assert.equal(r.cardText, CARD.text);
});

test('结构化客户端（claude-desktop）不带 agentCard —— 别把配置弄脏', () => {
  const r = buildMcpConfig('claude-desktop', { cardText: CARD.text });
  assert.equal('agentCard' in (r.config.mcpServers?.['cxstudy'] || {}), false);
  assert.equal(r.config.agentCard, undefined);
});

test('不传 cardText 时 generic 也不该凭空多一个字段（默认行为不变）', () => {
  const r = buildMcpConfig('generic', {});
  assert.equal(r.config.agentCard, undefined);
});
