# 自动连播浏览器仿真（0.24.1）

这不是单测，是**真 Chromium + 真扩展 + 跨域 iframe** 的端到端负控：

- 顶层页 `mooc1.chaoxing.com/.../studentstudy?chapterId=111`，左边目录两项：当前 111、下一个 222；
- 视频在 `mooc2-ans.chaoxing.com/ananas/modules/video/index.html`，与顶层**跨域**，顶层读不到 `contentDocument`；
- 视频 1 秒、2x 播完；期望扩展通过子 frame `postMessage` 知道结束，并点 222 的标题；
- 页面在 slow.png 上故意拖 9 秒，让扩展有时间在 `--dump-dom` 前完成跳转。

跑法：

```bash
bash test/browser-mock/run.sh
```

2026-12-03 实测结果：`PASS`。修复前同一夹具表现为浮窗状态停在
`→ 下一节`（点到了自己的 `#cx-next`），页面 `data-clicked` 永远不出现。

注意：`--host-resolver-rules` 只影响这个临时 Chromium，不会改系统 hosts；端口默认 19090。
