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

## 第二次尝试（2026-11-30 15:2x）：在 `playKnowledge` 的 goto 之后立刻 prime —— 仍然失败

做法：新建 `primeVideoFrame(session, jobid)`，在 `playKnowledge` 里 `session.goto(cards)` 之后、`inspectKnowledge` 之前调用它，
先点亮目标 iframe，再让 `startPlayback` 按「正常视频」处理（避免 kick 后重复 play）。

实测（`3.1.5`，jobid 指向第二/第三个视频）：

```
t=0/?
⚠ 中断：进度长时间不动（已播 0s）→ 回到断点续播   ×4
✖ 视频 failed：重入 3 次仍未播完（最近一次：stalled）
```

结论：**prime 的作用被后续流程抵消了**。现在只剩两条可疑链路，按优先级：

1. `startPlayback` 内部再怎么选，最后 `v.play()` 拿到的仍是**第一个** iframe 的 `<video>`
   （`window.__cxaVideoJob` 是页面级变量，但 player 的选择逻辑与采样器可能不在同一个文档上下文里）；
2. 「抗踢自愈」的重入会重新 `goto` 卡片页，**prime 的结果被整页重载冲掉**。

要定位到底是哪条：在 prime 成功后立刻读一次 `duration` 并把 jobid 一起打出来，
再在 `startPlayback` 里读一次同样的三元组（jobid / duration / readyState）——
两次数值不一致，就是第 1 条；一致但播放时又变 0，就是第 2 条。

**这块功能当前没有接入代码**（那个 `primeVideoFrame` 模块已删掉），只保留本文件记录的配方与排除项。

## 第三次尝试（2026-11-30 15:3x）：隔离探针**成功**，同一逻辑进 CLI 仍失败 —— 两条假设都被排除

### 隔离探针（成功，这是关键对照）

脚本流程：`goto` 卡片页 → 对 DOM 里第 2 个视频 iframe 执行上面的配方 → 读三元组 → 直接调 `startPlayback(session, {rate:2, jobid: 该 iframe 的 jobid})` → 再读三元组。

```
BEFORE -> [i0 …479 dur=null rs=0 ct=0, i1 …240 dur=null rs=0 ct=0, i2 …616 dur=null rs=0 ct=359]
prime  -> ok dur=550
AFTER  -> [i0 null, i1 dur=550 rs=4, i2 null]
startPlayback -> ok      (window.__cxaVideoJob = …240)
PLAYING -> [i0 null, i1 dur=550 rs=4 ct=8, i2 null]
```

**即：选中的就是第 2 个 iframe，它真的在播（currentTime 8）。** 所以
「`startPlayback` 选错 video」这条**不成立**，「prime 没用」这条也**不成立**。

### 把同一段 prime 放进 `startPlayback` 的注入脚本里（按 jobid 先点亮再选）→ CLI 仍失败

```
t=0/?
⚠ 中断：进度长时间不动（已播 0s）→ 回到断点续播   ×4
✖ 视频 failed：重入 3 次仍未播完
```

### 顺带排除「jobid 对不上」

`cxa jobs --json` 对 3.1.5 只返回 **2** 个待办 jobid（`…242`、`…616`），
而 DOM 里有 **3** 个视频 iframe（`…479`、`…242`、`…616`）—— 第一个是已完成的，不在待办里。
CLI 的第一个待办 `…242` **正是**隔离探针里成功的那个。**所以不是 jobid 映射错。**

## 已解决（2026-11-30 15:5x，提交 `5c8c818`）：真因是**采样器看错了 iframe**

临时打点（`CXA_DEBUG_PRIME=1`，已移除）在 CLI 自己的流程里跑出来：

```
[prime-debug] after-prime want=…240 -> [i0 dur=null, i1 dur=550 rs=4 ct=479, i2 dur=null]
  t=0/?
  ⚠ 中断：进度长时间不动（已播 0s）
```

**prime 成功、目标视频也确实在播（rs=4、ct=479）**，可 CLI 紧接着打印 `t=0/?` 并判 stalled。
原因：`startPlayback` 已经按 jobid 选对了 iframe（上一轮改的），
但 **`samplePlayback`（进度采样）仍然取第一个视频 iframe** —— 也就是未点亮的 `i0`（`dur=null`），
所以采样永远读到 0 → 判 stalled → 抗踢自愈反复重入。

**修法**：`samplePlayback` 先按 `window.__cxaVideoJob` 挑 iframe，取不到才回退第一个。

**跨边界验证**：
- 3.1.5 修后跑完，平台侧该知识点待办行数 **3 → 0**（两个视频都完成）。
- 批量 `--limit 4`：计数 **29/117 → 32/117（+3）**，`chapters` 独立复核 32/117。

> 教训：`startPlayback` 的「播」和 `samplePlayback` 的「看」是两个独立取元素的地方，
> 只修一边，症状完全一样（播着却显示 t=0）。凡是按 jobid 定位的地方必须一次全改，
> 否则会得到「播放器没问题、采样器有问题」这种看着矛盾的现场。

## 原始记录（假设排除过程）

### 结论：差异不在「选哪个 video」，而在 CLI 侧的执行环境

剩下最可能的差异，按可疑度排序：

1. **抗踢自愈的重入**：第一次判定 stalled 后重新 `goto`，页面重载 → prime 白做；然后每次重入都重复同一失败，
   最终 `failed`。隔离探针**没有套这一层**，所以一次就成功。
2. CLI 里 `playKnowledge` → `inspectKnowledge` → `startPlayback` 之间有额外耗时/交互，页面状态与探针不同。

**下一步（可执行）**：用 `--max-reentry 0` 跑一次 3.1.5。若一次就播起来 → 确认是第 1 条（重入把页面重载掉），
修法是在重入时**先 prime 再播**，而不是只重放 play。

### 实测结果：`--max-reentry 0` 也失败 —— 第 1 条同样排除

```
[1/1] 3.1.5
  t=0/?
  · ⚠ 中断：进度长时间不动（已播 0s）→ 回到断点续播
  · 中途被打断 1 次（stalled），已尝试 1 次
  ✖ 视频 failed：重入 0 次仍未播完
```

**第一次尝试就 stall，根本没有重入。** 于是「重入冲掉 prime」也不成立。

排除到现在，三条假设全部被证据否掉：

| 假设 | 判据 | 结论 |
|---|---|---|
| 选错 video | 隔离探针里 `PLAYING` 显示目标 iframe `ct=8` | 排除 |
| jobid 映射错 | CLI 首个待办 `…242` 正是探针成功的那个 | 排除 |
| 重入冲掉 prime | `--max-reentry 0` 首次尝试就 stall | 排除 |

**剩下的唯一差异**：探针是「goto → **单独一次 evaluate** 做 prime（最长等 10s）→ 再单独调 `startPlayback`」；
CLI 是「prime 与选择/起播写在**同一个 evaluate** 里」。最可能是 `startPlayback` 选完之后那几步
（`currentTime` 归零 / 重设 `playbackRate` / `load()`）把刚点亮的模块**又重置了**。

**下一步该测的就一件事**：在同一个 CLI 流程里，prime 之后**只读**一次 `duration/readyState` 并打印，
再做 startPlayback 的选择——就能看出是「prime 没生效」还是「生效后被后面的设置重置」。

## 影响面

这不是边角情况：剩余视频里相当一部分是「一个知识点两个视频」。
所以「批量过任务点」的上限目前卡在这里——**不是播放器不会播，是第二段没被初始化**。

## 判据（照这个验，不要凭感觉）

- 初始化成功的标志是 `duration` 变为有限正数 + `readyState >= 2`，**不是** `play()` 没抛错。
- 播完的标志仍是 `currentTime` 到 `duration` 且平台计数 +1；只看播完日志不算（曾误报）。
