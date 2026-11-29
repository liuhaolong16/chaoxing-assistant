import test from 'node:test';
import assert from 'node:assert/strict';

import { parseActivities } from '../src/api/signin.mjs';

/** 夹具取自 2026-11-29 真实活动页 HTML 片段（裁剪）。 */
const HTML = `
<div class="wid1100">
  <div class="sudentTit"><i class="greenBg"></i><a id="1">进行中(0)</a></div>
  <div class="Maincon2"><div id="startList"></div></div>
  <div class="sudentTit i_gray"><i></i><a id="2">已结束(5)</a></div>
  <div class="Maincon2"><div id="endList">
    <div>
      <div class="Mct" onclick="activeDetail(1000180129865,2,null)">
        <dl class="dl_icon wid85 fl"><a href="javascript:;"><dt class="qd_over"></dt><dd class="hovergray">签到</dd></a></dl>
        <div class="Mct_center wid660 fl"><a href="javascript:;">位置签到</a></div>
        <p class="fr pzt"><span class="Color_gray">结束时间：11-18 14:35</span></p>
      </div>
    </div>
    <div>
      <div class="Mct" onclick="activeDetail(1000178908577,2,null)">
        <dl class="dl_icon wid85 fl"><a href="javascript:;"><dt class="qd_over"></dt><dd class="hovergray">签到</dd></a></dl>
        <div class="Mct_center wid660 fl"><a href="javascript:;">普通签到</a></div>
        <p class="fr pzt"><span class="Color_gray">结束时间：11-11 15:37</span></p>
      </div>
    </div>
  </div></div>
</div>`;

test('parseActivities 解析真实结构的已结束签到', () => {
  const r = parseActivities(HTML);
  assert.equal(r.ongoing.length, 0);
  assert.equal(r.finished.length, 2);
  assert.equal(r.finished[0].id, '1000180129865');
  assert.equal(r.finished[0].type, '签到');
  assert.equal(r.finished[0].sub, '位置签到');
  assert.equal(r.finished[0].endAt, '11-18 14:35');
  assert.equal(r.finished[0].icon, 'qd_over');
  assert.equal(r.finished[1].sub, '普通签到');
});

test('parseActivities 空/null 输入不抛，返回空列表', () => {
  assert.deepEqual(parseActivities(''), { ongoing: [], finished: [] });
  assert.deepEqual(parseActivities(null), { ongoing: [], finished: [] });
});

test('parseActivities 进行中与已结束分段不串', () => {
  const html =
    '<div id="startList"><div class="Mct" onclick="activeDetail(111,2,null)">' +
    '<dd>签到</dd><div class="Mct_center"><a>扫码签到</a></div>' +
    '<p class="fr pzt"><span>结束时间：12-01 10:00</span></p></div></div>' +
    '<div id="endList"><div class="Mct" onclick="activeDetail(222,2,null)">' +
    '<dd>签到</dd><div class="Mct_center"><a>普通签到</a></div>' +
    '<p class="fr pzt"><span>结束时间：11-01 10:00</span></p></div></div>';
  const r = parseActivities(html);
  assert.equal(r.ongoing.length, 1);
  assert.equal(r.ongoing[0].id, '111');
  assert.equal(r.ongoing[0].sub, '扫码签到');
  assert.equal(r.finished.length, 1);
  assert.equal(r.finished[0].id, '222');
});
