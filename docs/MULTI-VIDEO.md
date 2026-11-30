# 多视频知识点：第二、三个视频为什么播不动（2026-11-30 实测）

## 现象

一个知识点里可以有**多个视频**。以「3.1.5 化石燃料的储量及产量」为例，卡片页同时挂了三个：

```
jobid=1582355110950479  …3.1.5-4.mp4
jobid=1582354957475240  …3.1.5-2.mp4
jobid=158235507299616   …3.1.5-3.mp4
```

三个 `iframe` 都带 `/ananas/modules/video/index.html`，各自带自己的 `jobid`。

- **第一个** iframe 是活的：`duration` 正常，能播，播完 +1。
- **第二、三个** iframe 的 `<video>` 存在、`currentSrc` 也**已经指向不同的 CDN 视频**（508e3f1 / 8e0bd02 / ef98e99），
  但 `readyState=0`、`duration=NaN`、`preload=none`。直接 `play()` 的结果是 `t=0/?` 卡满 stallLimit（默认 60 秒）。

## 已排除的做法（都实测无效）

| 做法 | 结果 |
|---|---|
| `video.load()` | 无效，仍 `readyState=0` |
| 把 iframe 的 `_src` 写回 `src` | `_src` 属性**是空的**，无从下手 |
| `iframe.scrollIntoView()` + 点父级卡片 | 6 秒后仍 `duration=NaN` |

## 唯一验证有效的初始化配方

**在目标 iframe 内部**先点播放按钮/视频本身，再强制预载并起播：

```js
const d = iframe.contentDocument;
const v = d.querySelector('video');
d.querySelectorAll('.vjs-big-play-button, video, [class*="play-button"]')
  .forEach((el, i) => { if (i < 4) { try { el.click(); } catch (e) {} } });
v.preload = 'auto';
v.muted = true;
v.load();
await v.play().catch(() => {});
// 轮询等 duration 变有效
```

实测结果（`3.1.5` 第二个 iframe）：`duration` 从 `null` → **550**，`readyState` 从 `0` → **4**，`currentTime` 已经到 238。

## 但把它塞进 `startPlayback` 还不够

同一配方搬进 `players.mjs` 的 `startPlayback` 后，CLI 仍报 `t=0/?`，并被「抗踢自愈」判为 `stalled` 重入 4 次。推测原因（**尚未逐条证实**）：

1. 进度采样与倍速守护盯的 `<video>` 与初始化命中的不是同一个元素；
2. `startPlayback` 里 kick 完紧接着又 `play()` 一次，把模块自己的播放状态打断；
3. 抗踢自愈的重入路径会重新导航/重置模块，kick 的效果被清掉。

**下一步要证的**：kick 之后**不要**再调一次 `play()`，而是直接复用它已经起播的状态；并让采样器按 `window.__cxaVideoJob` 定位同一个 `<video>`。

## 影响面

这不是边角情况：剩余视频里相当一部分是「一个知识点两个视频」。
所以「批量过任务点」的上限目前卡在这里——**不是播放器不会播，是第二段没被初始化**。

## 判据（照这个验，不要凭感觉）

- 初始化成功的标志是 `duration` 变为有限正数 + `readyState >= 2`，**不是** `play()` 没抛错。
- 播完的标志仍是 `currentTime` 到 `duration` 且平台计数 +1；只看播完日志不算（曾误报）。
