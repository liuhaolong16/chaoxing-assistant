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

4. **判断题（对/错）没有字母。**
   实测 6 题里 2 题是判断题，`letters: []`、`answerable:false`。当前提交协议只支持字母，判断题**还不能自动提交**——这是已知缺口，不是解析失败。

## 四、当前能力边界（诚实版）

| 环节 | 状态 | 证据 |
|---|---|---|
| 列出 workid 任务点 | ✅ | `cxa jobs --cid 267033648 --clz 154532263` → `workid 9` |
| 解出签名入口 | ✅ | `--resolve` 打印 `/api/work?...&ktoken=...` |
| 打开作业页并取题 | ✅ | `--url <resolved> --dump` → 6 张 PNG 落 `D:\DeepSeek\_cxstudy\quiz-shots\55675485\` |
| 单选题字母 | ✅ | letters=[A,B,C,D]，answerable=true |
| 判断题提交 | ❌ 未做 | 需要按 `answertype` 走「对/错」分支，不能套字母协议 |
| `--kid` 一键全流程 | ⚠️ 半自动 | 失败会解出入口并打印，需再跑一条 `--url` |

## 五、下一步（按收益排序）

1. **判断题分支**：读 `input[name^="answertype"]` 或题面「对/错」选项，提交时写 `true/false`。
2. **`--kid` 内联打通**：解出入口后直接复用 `--url` 的取题/提交代码，省掉中间一步人工粘 URL。
3. **批量**：`cxa jobs --kind workid` 拿到全部 workId 后逐个走 1–2，形成「章节测验一次过完」。
