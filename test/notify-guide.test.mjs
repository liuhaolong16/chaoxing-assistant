/**
 * 推送接入路径（guide / setup / 业务码）的单测。
 *
 * 这里最要紧的一条：**PushPlus 的成功码是 200，不是 0**。
 * 企微是 errcode=0、Server酱是 code=0、PushPlus 是 code=200——
 * 抄错一个数字，"发失败"就会显示成 ✓，而且看起来一切正常。
 * 所以必须有一条负控：code:0 必须判失败。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { checkKeyShape, pushGuide } from '../src/notify/guide.mjs';
import { judgePushplus, judgeServerchan, judgeNtfy, judgeUrl, judgeGgsuper } from '../src/notify/channels.mjs';

test('judgeGgsuper：成功码是字符串 "80000000"，不是数字 200', () => {
  const ok = judgeGgsuper(200, { code: '80000000', msg: 'Success' });
  assert.equal(ok.ok, true);
  assert.match(judgeGgsuper(200, { code: 200 }).reason, /token 错误/);
  assert.match(judgeGgsuper(200, { code: '300' }).reason, /1 小时最多 3 次/);
  assert.match(judgeGgsuper(200, {}).reason, /没有 code/);
  // 负控：把成功码当作数字 80000000 也必须认（服务端可能回数字型）
  assert.equal(judgeGgsuper(200, { code: 80000000 }).ok, true);
});

test('checkKeyShape：ggsuper token 必须是 32 位十六进制', () => {
  assert.equal(checkKeyShape('ggsuper', '6ce44d3c45684a889eaec9693ca4ac23').ok, true);
  assert.match(checkKeyShape('ggsuper', 'abc123').reason, /32 位十六进制/);
});

test('guide：ggsuper 指南必须写明「1 小时最多 3 条」这个硬限制', () => {
  const g = pushGuide('ggsuper');
  assert.match(g, /1 小时/);
  assert.match(g, /最多 3 条|最多收 3 条/);
  assert.match(g, /80000000/);
});

test('judgeUrl：只认 2xx，且必须显式说明「2xx 也只代表收下请求」', () => {
  const ok = judgeUrl(200);
  assert.equal(ok.ok, true);
  assert.ok(ok.weak && /2xx/.test(ok.weak), '要说清这条通道判据弱，别让人以为发了就一定到');
  assert.match(judgeUrl(500).reason, /http-500/);
  assert.match(judgeUrl(0, { name: 'TypeError' }).reason, /network/);
});

test('checkKeyShape：通用 url 通道必须给完整 http(s) 地址', () => {
  assert.equal(checkKeyShape('url', 'https://api.day.app/abcd1234').ok, true);
  assert.match(checkKeyShape('url', 'abcd1234').reason, /完整 URL/);
});

test('guide：url 通道要说清「先 POST 不通再 GET」和判据弱', () => {
  const g = pushGuide('url');
  assert.match(g, /POST/);
  assert.match(g, /GET/);
  assert.match(g, /没有统一业务码/);
});

test('checkKeyShape：ntfy 话题名只能是字母数字下划线短横线，且 ≥4 位', () => {
  assert.equal(checkKeyShape('ntfy', 'cxa-a1b2c3study').ok, true);
  assert.equal(checkKeyShape('ntfy', 'abc').ok, false, '3 位太短');
  assert.match(checkKeyShape('ntfy', '我的话题').reason, /只能是/);
});

test('judgeNtfy：成功要拿到服务端签发的 id，不是看 200 就算', () => {
  const ok = judgeNtfy(200, { id: 'abc123', topic: 't' });
  assert.equal(ok.ok, true);
  assert.equal(ok.receipt, 'abc123');
  assert.match(judgeNtfy(200, {}).reason, /no-id/);
  assert.match(judgeNtfy(404, { error: 'not found' }).reason, /http-404/);
});

test('guide：ntfy 指南要点名 App、话题名是密码、以及一条命令验证', () => {
  const g = pushGuide('ntfy');
  assert.match(g, /ntfy/);
  assert.match(g, /话题名/);
  assert.match(g, /cxa notify setup --channel ntfy --key/);
  assert.match(g, /零注册|免费/);
});

test('checkKeyShape：PushPlus 32 位十六进制通过', () => {
  assert.equal(checkKeyShape('pushplus', '0123456789abcdef0123456789abcdef').ok, true);
});

test('checkKeyShape：首尾空白自动剪掉（复制粘贴的常态），中间空白才挡', () => {
  // 标准：能自动修的就修（首尾空格/换行），修不了的才报错（中间夹了空白）
  assert.equal(checkKeyShape('pushplus', ' 0123456789abcdef0123456789abcdef\n').ok, true);
  assert.match(checkKeyShape('pushplus', 'abc def').reason, /中间含空格或换行/);
});

test('checkKeyShape：Server酱 必须以 SCT 开头', () => {
  assert.equal(checkKeyShape('serverchan', 'SCT123456abc').ok, true);
  assert.equal(checkKeyShape('serverchan', '123456abc').ok, false);
});

test('checkKeyShape：群机器人要的是完整 https 网址', () => {
  assert.equal(checkKeyShape('wecom', 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=x').ok, true);
  assert.match(checkKeyShape('wecom', 'abc123').reason, /Webhook 网址/);
});

test('judgePushplus：200 才算成功（这是它的规矩，不是 0）', () => {
  assert.equal(judgePushplus({ code: 200, msg: '请求成功' }).ok, true);
});

test('judgePushplus 负控：code=0 必须判失败——抄企微/Server酱的 0 就会假绿', () => {
  const r = judgePushplus({ code: 0 });
  assert.equal(r.ok, false);
  assert.match(r.reason, /code-0/);
});

test('judgePushplus：真是实测到的失败码会如实带出来（903 Invalid user token）', () => {
  const r = judgePushplus({ code: 903, msg: 'Invalid user token' });
  assert.equal(r.ok, false);
  assert.match(r.reason, /903/);
  assert.match(r.reason, /Invalid user token/);
});

test('judgePushplus：响应里没 code 时要明说，不能当成成功', () => {
  assert.match(judgePushplus({}).reason, /no-code/);
});

test('judgeServerchan：0 才是成功，与 PushPlus 相反', () => {
  assert.equal(judgeServerchan({ code: 0 }).ok, true);
  assert.equal(judgeServerchan({ code: 200 }).ok, false);
});

test('guide：PushPlus 指南要含扫码地址、关注公众号、一条命令验证、排错表', () => {
  const g = pushGuide('pushplus');
  assert.match(g, /https:\/\/www\.pushplus\.plus/);
  assert.match(g, /pushplus 推送加/, '没关注公众号收不到，这条必须写');
  assert.match(g, /cxa notify setup --channel pushplus --key/);
  assert.match(g, /以你微信真的收到为准/);
  assert.match(g, /常见失败/);
});

test('guide：不传通道时给总览，不是默认某一条', () => {
  const g = pushGuide('');
  assert.match(g, /cxa notify guide <通道>/);
  assert.match(g, /pushplus/);
  assert.match(g, /file/);
});
