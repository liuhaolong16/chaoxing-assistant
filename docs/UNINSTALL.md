# 卸载

> 一次性命令，可回滚（要重新用就重新装）。**脚本不会删你的代码目录**。

## 为什么需要专门一篇

`install.ps1` 装的时候做了三件**持久**的事，很多人不知道：

1. **注册全局命令** `cxa` / `cxstudy`（`npm link`）
2. **生成 `bin/cxa.cmd`**（`npm link` 失败时的兜底 shim）
3. **可选装计划任务** `cxa-remind`（工作日 07:00–19:30 每 30 分钟检查课表并提醒）

只删代码目录，这三样会留着——命令还在、计划任务还会每天跑。

## 先看会删什么（安全）

```bash
node scripts/uninstall.mjs
```

输出像这样：

```
1.   [将删] 全局命令
       C:\...\cxa; C:\...\cxstudy
2.   [将删] 计划任务
       cxa-remind（每工作日 07:00–19:30 每 30 分钟检查课表并提醒）
3.   [将删] 配置目录
       ~/.cxstudy-toolkit（14 项）
4.   [保留] 代码目录
       D:\...\cxstudy-toolkit（不自动删，请你自己确认后删）
```

**预演阶段一个都不删。**

## 真删

```bash
node scripts/uninstall.mjs --yes
```

想**保留登录态与推送配置**（下次装了不用重新登录）：

```bash
node scripts/uninstall.mjs --yes --keep-creds
```

`--keep-creds` 只保留 `cookies.json` 与 `notify.json`，其余（截图、台账、缓存）照删。

## 都不用手动，但要知道

| 删了什么 | 后果 |
|---|---|
| 全局命令 | `cxa` 不能用了；代码目录还在的话可以 `node src/cli.mjs` 直接跑 |
| 计划任务 `cxa-remind` | 不再自动提醒；本机日历里已导入的事件**还在**（那在日历应用里） |
| 配置目录 | **登录态没了**，下次要 `cxa auth login` 重新扫码 |
| 代码目录 | 要你自己删——`uninstall.mjs` 只打印路径 |

## 手动兜底（脚本失败时）

```powershell
# 全局命令
npm unlink -g cxstudy-toolkit

# 计划任务
schtasks /Delete /TN cxa-remind /F

# shim
Remove-Item .\bin -Recurse -Force

# 配置目录（先确认路径）
if ($env:CXA_HOME) { $env:CXA_HOME } else { Join-Path $HOME '.cxstudy-toolkit' }
Remove-Item <上面打印的路径> -Recurse -Force
```

## 卸载之后

- **登录态、推送配置、历史台账都没了**——这些在配置目录里。
- **导出的日历事件不会消失**（它们在日历应用里，不在本项目）。
- 想重装：回到仓库根 `.\install.cmd`（Windows）或 `./install.ps1`。
