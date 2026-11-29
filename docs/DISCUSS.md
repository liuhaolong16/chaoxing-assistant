# 课程讨论区（`cxa discuss`）

> **只读**。只回答「有没有讨论、条目区长什么样」，**不解析作者/时间/回复数**。
> 原因见最后一节——手头没有一条真实讨论条目样本。

## 用法

```bash
cxa discuss --cid <id> --clz <id>          # 人读
cxa discuss --cid <id> --clz <id> --json   # 机器读（给 AI）
```

`cid/clz` 从 `cxa courses` 拿；`--cpi` 一般能从课程列表自动取到。

## 返回的三种结果

| 结果 | 含义 | 字段 |
|---|---|---|
| **空讨论** | 讨论页**加载正常**，只是没有帖子 | `ok:true, empty:true, items:[], note:"这门课还没有讨论…"` |
| **有条目区内容** | 页面有内容，但条目结构还没样本 | `ok:true, empty:false, items:[], unparsed:"原文…"` |
| **没进去** | 找不到入口 / 页面结构变了 / 被登录墙拦 | `ok:false, reason:"…", sample:"页面开头…"` |

**关键**：`empty:true` 与 `ok:false` 是**两件不同的事**——前者是「真的没有」，后者是「我没看懂」。
把后者说成前者就是假绿，所以两者在 JSON 里是不同字段，不是同一个空数组。

## 2026-11-30 实测（把旧判断推翻了）

| 探的东西 | 结果 |
|---|---|
| `/mooc-ans/bbscircle/*`、`grouptopic/list` | **404** |
| `/mooc-ans/visit/interaction` | 200，但**只有 11131 B，是 JS 壳**（无条目） |
| 页面里的 `.listText` | **不是列表**，是一个 `<textarea name="content">` 发帖框（67 B 空） |
| 讨论内容位置 | **同源 iframe 里**（`iframe.contentDocument` 可直接读，项目里 `quiz-flow.mjs` 同法） |

**所以**：「讨论列表服务端渲染进 `.listText`」这个旧结论是**错的**——那是把发帖框当成了列表容器。

### 讨论页的真实 URL（`cxa discuss` 跑出来的）

```
https://mooc1.chaoxing.com/mooc-ans/bbscircle/grouptopic
  ?courseId=<id>&clazzid=<id>&showChooseClazzId=<id>&ut=s
  &enc=<签名>&cpi=<id>&openc=<签名>
```

**注意两件事**：

1. 路径是 `/bbscircle/grouptopic`，**不是** `/bbscircle/grouptopic/index` —— 后者 404。
2. **必须带 `enc` 与 `openc` 两个签名参数**（还有一个 `showChooseClazzId`）。
   这也是**不能自己拼 URL 的原因**：签名由页面现算，猜不出来。

所以实现是：**从课程首页 DOM 找入口链接**（链接里天然带着签名），而不是拼 URL。

## 本机实测样本：**54 门课全是「真·空讨论」**

`node scripts/find-discuss.mjs --limit=54` 把 54 门课**全部扫了一遍**：

| 指标 | 数量 |
|---|---|
| 扫到的课 | **54 / 54** |
| 找到讨论入口 | **54**（一个都没漏） |
| `.listText` 存在 | **54**（都是那个空 textarea） |
| **条目非零** | **0** |

每门课的讨论页都**正常打开**（工具栏 `回复我的 / 我的话题 / 全部话题 / 添加图片` 齐全），
但**条目区是空的** —— 学生端没人发帖。**这不是解析失败，是这台账号的课真的没有帖子。**

**所以「等一门有帖子的课」这个前提，在本机不成立**——不是没去找，是找完了 54 门都没有。
要补条目解析，需要换一个**真的有人发过帖**的账号/学校，或老师主动开了讨论。

## 发帖（`--post`）—— 默认只预演

```bash
# 预演：只组装并打印将要提交的字段（签名打码），一条都不发
cxa discuss --cid <id> --clz <id> --post "标题" --content "正文"

# 真发：会立刻出现在课程讨论区，**不可撤回**
cxa discuss --cid <id> --clz <id> --post "标题" --content "正文" --yes
```

**为什么默认不发**：发帖是不可逆的对外动作（同学/老师都会看到），
所以默认走预演，必须显式 `--yes`。

### 真实表单字段（2026-11-30 从 DOM 读出来的）

```
POST /mooc-ans/bbscircle/grouptopic/publish
  title（可见输入）    content（textarea.listText）
  clazzid  courseId  ut  cpi  openc  chooseClazzId  folderId  folderName
  attachmentFile  file  **bbsEnc**
```

**`bbsEnc` 是发帖专用签名**，和入口 URL 的 `enc`/`openc` 同族、同样是**页面现算**的。
所以发帖也必须走浏览器：**签名从表单 DOM 读，不拼、不猜**。

这也是为什么 `buildPostPayload` 里有一条硬拒：**表单里没有 `bbsEnc` 就拒绝发**——
没有签名硬发，不是 400 就是发出去一条空帖。

## 为什么现在不解析条目字段

写 `author` / `time` / `replyCount` 的正则**必须有真实条目可对照**。否则就是
「照着我编的结构匹配」——`AGENTS.md` 明确禁止（夹具必须来自真实响应裁剪）。

在拿到真实条目之前，宁可只返回**条目区原文**（`unparsed`），也不猜字段。
有样本之后，补字段是局部改动：只动 `parseDiscussText` 的最后一个分支 + 加一个 fixture 单测。

## 不做的事

- **不发帖、不回复、不点赞**（`/bbscircle/grouptopic/publish`、`/bbscircle/addreply` 等写接口）
  这些是不可逆的对外动作，且不属于「验证解析」的目标。要做得单独裁决，并按 `kind: write` + dry-run 的规矩。
- **不加 MCP 工具**：先 CLI（`--json` 已能被 AI 调用）。

## 想补条目解析时怎么做

1. 找一门**真的有帖子**的课（`node scripts/find-discuss.mjs --limit=20` 自动扫）
2. 把渲染后的条目区 HTML 裁剪成 `test/fixtures/discuss/list.html`
3. 补 `parseDiscussText` 的「有条目」分支 + 用该 fixture 写单测
4. 跑 `node --test` 与 `cxa audit`
