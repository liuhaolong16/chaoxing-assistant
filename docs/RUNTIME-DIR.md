# 运行目录说明

> 这个目录是工具的**运行时数据**（不是源码、不是配置源），由 `src/paths.mjs` 的 `homeDir()` 解析：
>
> 1. 环境变量 `CXA_HOME`（最高优先级）
> 2. 否则 `~/.cxstudy-toolkit`（一般就是 `%USERPROFILE%\.cxstudy-toolkit` 或 `$HOME/.cxstudy-toolkit`）
>
> **它在 git 仓库之外**，所以里面的凭证不会被误提交。
> 想放到别的盘就设 `CXA_HOME`（下面有示例）；本机就是这么做的。

## 先看你自己的路径

不同机器路径不同，**别照抄文档里的绝对路径**。查一下：

```powershell
# 有设就用设的，没设就是默认
if ($env:CXA_HOME) { $env:CXA_HOME } else { Join-Path $HOME '.cxstudy-toolkit' }
```

```bash
# macOS / Linux
echo "${CXA_HOME:-$HOME/.cxstudy-toolkit}"
```

想换到别的盘（Windows，永久生效，需重开终端）：

```powershell
setx CXA_HOME "D:\你的目录\_cxstudy"
```

## 文件清单

| 文件 / 目录 | 用途 | 能不能删 |
|---|---|---|
| `cookies.json` | **登录凭证**（`cxa auth login` 写入） | **不能**（删了要重新登录） |
| `notify.json` | **推送配置**（含通道 key） | **不能**（删了推送失效） |
| `usage.jsonl` | 命令使用记录（`cxa feedback` 写 feedback 字段） | 可删（只影响 Skill 健康统计） |
| `inbox.jsonl` / `outbox.jsonl` | 提醒台账（`remind --sync` 用） | 可删（下次会重建） |
| `library.json` | 资料区收藏（`library` 命令） | 可删（会丢收藏） |
| `played-*.json` | 播放进度记账（按课程 ID） | 可删（会重算进度） |
| `remind.log` | 计划任务的运行日志（`cxa-remind` 追加） | 可删 |
| `.cxstudy-scan/` | 章节扫描缓存（按课程） | 可删（会重扫，多花几秒） |
| `quiz-shots/` | `quiz --dump` 的截图（**按作业 ID 分目录**） | **可删**（旧作业截图已过期，通常是唯一大头） |

> 具体大小因用过多少命令而不同；`quiz-shots/` 是最容易长大的那个。

## 可以清的部分

```powershell
# 先看这个目录占多少
$dir = if ($env:CXA_HOME) { $env:CXA_HOME } else { Join-Path $HOME '.cxstudy-toolkit' }
(Get-ChildItem $dir -Recurse -File | Measure-Object Length -Sum).Sum / 1KB

# 清旧作业截图（最大的一块）
Remove-Item (Join-Path $dir 'quiz-shots') -Recurse -Force
```

**注意**：`cookies.json` 与 `notify.json` **不要删**——它们是凭证 / 推送配置。
两者都在 repo 外，**不会被 git 提交**。

## 卸载

**不要只删这个目录**——还要摘掉全局命令与计划任务。用：

```bash
node scripts/uninstall.mjs            # 默认只列出会删什么
node scripts/uninstall.mjs --yes      # 真删
node scripts/uninstall.mjs --yes --keep-creds   # 保留 cookies/notify
```

详见 [`UNINSTALL.md`](UNINSTALL.md)。

## 为什么放这儿

- 零依赖、无数据库：所有状态都是**小 JSON / JSONL**，坏了删掉能重建；
- 凭证与数据分开放：凭证在运行目录、提示词与配置在 repo 内 → 分享仓库不会带出登录态。
