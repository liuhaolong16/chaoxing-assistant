# 运行目录说明（`D:\DeepSeek\_cxstudy`）

> 这个目录是工具的**运行时数据**（不是源码、不是配置源），由 `homeDir()` 解析：
> `CXA_HOME` > `D:\DeepSeek\_cxstudy`（2026-11-29 实测）。
> **在 git 仓库之外**，所以里面的凭证不会被误提交。

## 文件清单（2026-11-29 实测，总计约 906 KB）

| 文件 / 目录 | 大小 | 用途 | 能不能删 |
|---|---|---|---|
| `cookies.json` | 2 KB | **登录凭证**（`cxa auth login` 写入） | **不能**（删了要重新登录） |
| `notify.json` | 72 B | **推送配置**（含通道 key） | **不能**（删了推送失效） |
| `usage.jsonl` | 74 KB | 命令使用记录（`cxa feedback` 写 feedback 字段） | 可删（只影响 Skill 健康统计） |
| `inbox.jsonl` / `outbox.jsonl` | 8.8 KB | 提醒台账（`remind --sync` 用） | 可删（下次会重建） |
| `library.json` | 2 KB | 资料区收藏（`library` 命令） | 可删（会丢收藏） |
| `played-*.json` | ~500 B × 4 | 播放进度记账（按课程 ID） | 可删（会重算进度） |
| `played-*.json.bak-knowledgeid` | 103 B | 旧格式备份 | 可删 |
| `remind.log` | 204 B | 计划任务的运行日志（`cxa-remind` 追加） | 可删 |
| `.cxstudy-scan/` | 63 KB | 章节扫描缓存（2 个 json，按课程） | 可删（会重扫，多花 8 秒） |
| `quiz-shots/` | **757 KB** | `quiz --dump` 的截图（**按作业 ID 分目录**） | **可删**（旧作业截图已过期） |

## 可以清的部分（唯一大头是 quiz-shots）

```powershell
# 看总共占多少
(Get-ChildItem D:\DeepSeek\_cxstudy -Recurse -File | Measure-Object Length -Sum).Sum / 1KB

# 清旧作业截图（2026-11-28 的两次 dump，共 757 KB）
Remove-Item D:\DeepSeek\_cxstudy\quiz-shots -Recurse -Force
```

**注意**：`cookies.json` 与 `notify.json` **不要删**——它们是凭证/推送配置；
两者都在 repo 外，**不会被 git 提交**（已用 `git check-ignore` 在 repo 内验证过：报 "outside repository"）。

## 为什么放这儿

- 零依赖、无数据库：所有状态都是**小 JSON/JSONL**，坏了删掉能重建；
- 凭证与数据分开放：凭证在 `_cxstudy`、提示词与配置在 repo 内 → 分享仓库不会带出登录态。
