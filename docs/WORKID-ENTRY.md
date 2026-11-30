# workid 任务点（章节测验 / 作业）的真实入口

> 2026-11-30 实测于 `氢能与燃料电池`（courseId 267033648 / classId 154532263 / kid 1244314979）。
> 这份文档记录的是**为什么以前进不去**、**现在怎么进去**，以及**还有哪半步没做**。

## 一、问题：三种"看起来该对"的拼法全是 3004

`workid` 卡片里能拿到的字段（`parseCards` 实测）：

```json
{
  "type": "workid",
  "jobid": "work-7bcb66fa241d49faa5f22c5f6d07d08f",
  "enc": "a9b6abb878d02929c1ff9620f329fd70",
  "property": {
    "workid": "7bcb66fa241d49faa5f22c5f6d07d08f",
    "title": "第一章氢能概述",
    "worktype": "workA"
  }
}
```

拿这些去拼入口，四种拼法全部落到「温馨提示 / [3004] 没有此页面访问权限」：

| 拼法 | 结果 |
|---|---|
| `mooc-ans/work/doHomeWorkNew?courseId&classId&workId=<guid>&enc&cpi&mooc2=1` | 3004 |
| 同上 + `newMooc=1` | 3004 |
| `work/doHomeWorkNew?...&enc...`（无 mooc-ans） | 3004 |
| `mooc-ans/work/getAllWork?courseId&classId&cpi` | 3004 |

原因：真正的入口 URL 里有平台当场下发的 **`ktoken`**，它不在卡片字段里，拼不出来。

## 二、正解：站在 cards 页面里取**内层** iframe 的 src

```
cards 页面  /mooc-ans/knowledge/cards?clazzid=&courseid=&knowledgeid=&num=0&ut=s&cpi=&mooc2=0
  └─ <iframe jobid="work-<guid>" src="/ananas/modules/work/index.html?...">
       └─ <iframe src="/mooc-ans/api/work?api=1&workId=<guid>&jobid=work-<guid>
                      &originJobId=work-<guid>&needRedirect=true&skipHeader=true
                      &knowledgeid=<kid>&ktoken=<平台下发>&cpi=<cpi>&ut=s
                      &clazzId=<clz>&enc=<enc>&courseid=<cid>">
```

`goto` 那条 `/api/work` 会 302 到

```
/work/doHomeWorkNew?courseId=..&workAnswerId=..&workId=<数字>&oldWorkId=<guid>&api=1
  &knowledgeid=..&classId=..&jobid=work-<guid>&enc=..&cpi=..&skipHeader=true&originJobId=..
```

实测该页 **title「做作业」、`.TiMu` 6 个、radio 12 个**，题目正常渲染。

### 已实现的读取

`src/api/quiz-flow.mjs`：

- `workCardsUrl({courseId,classId,personId,kid})` —— cards 页 URL
- `parseWorkFrameProbe(raw)` —— 纯函数，把探针 JSON 变成绝对 URL（只认 `/api/work` 那一层；相对路径按 mooc1 解析；判不了返回 `{ok:false, reason}`）
- `resolveWorkEntry({...,session})` —— 进 cards 页，取 `iframe[jobid^="work-"]` 的内层 src

CLI：

```bash
cxa quiz --cid <cid> --clz <clz> --kid <kid> --resolve   # 打印签名入口 URL（只读）
cxa quiz --url "<上面那条 URL>" --dump                    # 取题截图
```

`--kid` 取题失败时也会**自动**调 `--resolve` 并把入口 URL 打出来，不再只报「没找到作业 iframe」。

## 三、踩过的坑（都要写进判据）

1. **第一个 `iframe[jobid]` 是视频，不是作业。**
   旧 `locateWorkFrame` 取 `querySelector('iframe[jobid]')`，在「视频 + 作业」混合知识点上永远拿到视频，于是「明明有作业却报找不到」。选择器必须是 `iframe[jobid^="work-"]`。

2. **题目在第二层 iframe 里。**
   work 模块页（`/ananas/modules/work/index.html`）本身是空壳，`innerText` 为空、`.TiMu` 为 0；题目在它内层 `/api/work` 那个 iframe。只读第一层会得出「页面打开了但没题」。

3. **选项字母不在 `.num_option`，在 `input[value]`。**
   `doHomeWorkNew` 的选项是 `<input name="answer<qid>" type="radio" value="A">`；只认 `.num_option` 会得到「6 题、可答 0 题、letters 全空」——截图能出、却永远提交不了。`src/api/quiz.mjs` 的 `LIST_QUESTIONS_JS` 已补三级回退：`.num_option` → `input[value]` → `aria-label` 首字母。

4. **判断题（对/错）不是字母，是 true/false。**
   6 题里 2 题是判断题：`<input value="true">` / `<input value="false">`，判断题没有 `ul.Zy_ulTop`。
   现在会归一成「对/错」显示、提交时也认 `对/错/true/false`；早期版本这两题标 `answerable:false`。

## 四、当前能力边界（诚实版）

| 环节 | 状态 | 证据 |
|---|---|---|
| 列出 workid 任务点 | ✅ | `cxa jobs --cid 267033648 --clz 154532263` → `workid 9` |
| 解出签名入口 | ✅ | `--resolve` 打印 `/api/work?...&ktoken=...` |
| 打开作业页并取题 | ✅ | `--url <resolved> --dump` → 6 张 PNG 落 `D:\DeepSeek\_cxstudy\quiz-shots\55675485\` |
| 单选题字母 | ✅ | letters=[A,B,C,D]，answerable=true |
| **判断题** | ✅ 取题与点选 | 2026-11-30：options=`对/错`，点「对」→ `stored=true`（真浏览器实测） |
| **多选题** | ✅ | 答案落在 hidden `#answer<qid>`（拼字母，如 `ABC`），不是 checkbox 的 checked |
| **OCR 读题** | ✅ | `scripts/ocr.ps1` 直读题图，选项文字可辨认（题面乱码也能读） |
| **交卷** | ✅ 2026-11-30 打通 | 两份测验真提交成功，课程进度 5/117 → **7/117** |

## 5.1 交卷协议（2026-11-30 实测打通，三份证据）

```
点选答案 → toadd([''])        校验 + 弹「确认提交」框（页面内 div #confirmSubWin）
        → submitCheckTimes()  真正 form1submit() → POST /mooc-ans/work/addStudentWorkNewWeb
        → 回读页面            出现「已完成 + 本次成绩」才算交上
```

**三个坑**（都实测踩过）：

1. **提交前不要先「暂存」**。暂存会刷新 token/状态，之后 toadd + form1submit 的 POST 不被接受，
   页面停在「待完成」。只有 `--save-only` 才保存。
2. **多选答案在 hidden `#answer<qid>`**：值是拼起来的字母（`ABC`）。勾 checkbox 不更新它，
   `toadd` 读不到就报「还有未做完的多选题」。
3. **确认框是页面内 div，不是原生 confirm**，且异步渲染；「找按钮点」容易在框出现前落空，
   直接调 `submitCheckTimes()` 最稳。
4. **有的作业有及格线**（2026-11-30 实测：第三章小考提交成功、页面显示
   「未达到及格线，请重做」，任务点**不记完成**）。这种情况不是提交失败 ——
   POST 已经发出去、答案也落了，是**分数不够**。判据要看页面文字：
   出现「已完成 + 本次成绩」才算过；出现「未达到及格线」就是答错了，需要更好的答案再重做。
5. **入口解析有两级**：`resolveWorkEntry` 依赖 iframe 的 `_src` 属性；有的课没有这个属性
   （报「没有 work- 开头的任务点 iframe」），但 iframe 的 `src` 本身就有 ——
   用 `workUrlFromFrame` 从 src 取 `/mooc-ans/api/work?...`，一样能切到真实作答页。

## 5.2 实测结果
| 测验 | 答案 | 结果 |
|---|---|---|
| 1.7 氢的循环利用 3 | D / B / ABC / ABCD / 对 / 错 | 已完成，成绩 **2.5**（满分 3） |
| 2.2 Hindenburg和Challenger空难 1 | C / B / ABCD / ABCD / 对 | 已完成，成绩 **3**（满分 3） |

课程进度 5/117 → **7/117**（两次各 +1，`chapters` 独立复核）。
| 交卷 | ⚠️ 未真提交 | 有「不交半份」门（实测拦住 3/6），真提交需要真实答案，交卷不可逆 |

## 5.1 批量实测（2026-11-30，氢能与燃料电池 9 个 workid）

```
✓ 1.7 氢的循环利用 3            → 6 题（4 选择 + 2 判断）
✓ 2.2 Hindenburg和Challenger空难 1 → 5 题
✓ 3.3 氢的循环利用 2            → 4 题
✓ 5.5 光-生物制氢技术 3          → 6 题
✓ 6.2.4 三类吸附储氢材料 2       → 6 题
✓ 6.8 氨及氨基化合物储氢机理 2    → 4 题
✓ 7.13 氢化物控制器 1           → 6 题
✓ 8.3.3 磷酸燃料电池的发展现状 1  → 6 题
✓ 8.6.3 固体氧化物燃料电池的发展现状 2 → 6 题
合计 9/9 成功、48 题、每题一张 PNG
```

**统一路径（2026-11-30 修）**：同一 `--kid` 原本可能落到两条不同的代码路径
（cards 里 iframe 卡片流 / `/api/work` 真实作答页），输出形状不同，AI 宿主解析会踩坑。
现在 `--kid` **先解签名入口走真实作答页**，解不出来才退回 iframe 路径。

## 5.2 判断题与「不交半份」

判断题在平台上不是 A/B，而是：

```html
<li aria-label="对选择"><input type="radio" name="answer405971742" value="true">
<li aria-label="错选择"><input type="radio" name="answer971742" value="false">
<input type="hidden" name="answertype405971742" value="3">   <!-- 3 = 判断题 -->
```

所以：
- 取题时把 `true/false` 归一成 `对/错` 显示，同时保留 `value` 原始值；
- 提交时 `{"5":"对"}`、`{"5":"true"}` 都能点中（`canonicalAnswer` 归一）；
- 交卷前用 `READ_ANSWERS_JS` 只读 `:checked`（早期版本把每个 radio 的静态 value 都列出来，
  会得出「全选」的假绿），再比 `answeredCount < totalQuestions` 就**立刻停**，不点保存、不提交。

## 五、下一步（按收益排序）

1. **批量**：`cxa jobs --kind workid` 拿到全部 9 个 workId 后逐个 `--kid --dump` → 答题 → `--submit`，形成「章节测验一次过完」。
2. **真实作答闭环**：目前只验证到「点选 + 落答案 + 不交半份」，**没有真提交过**（不可逆，需要真实答案）。
3. **作业（work）**：`--url` 已可用于 notices 里带入口的作业，但「跨课批量取作业清单」还没做。
