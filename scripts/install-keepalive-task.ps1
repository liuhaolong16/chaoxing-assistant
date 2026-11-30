# 把 cookie 保活挂成 Windows 计划任务（用户级，不需要管理员）。
#
# 为什么需要：`cxa auth keepalive --once` 只是一次性检查，靠人记得跑等于没有。
# 挂成任务后每 N 分钟自检一次登录态，掉线就能提前发现，而不是等到开播时才发现。
#
# 用法（在仓库根目录）：
#   powershell -ExecutionPolicy Bypass -File scripts\install-keepalive-task.ps1
#   powershell -ExecutionPolicy Bypass -File scripts\install-keepalive-task.ps1 -IntervalMinutes 60
#   powershell -ExecutionPolicy Bypass -File scripts\install-keepalive-task.ps1 -Remove
#   powershell -ExecutionPolicy Bypass -File scripts\install-keepalive-task.ps1 -Check
#   powershell -ExecutionPolicy Bypass -File scripts\install-keepalive-task.ps1 -RunNow
#
# 输出用英文：避免 PowerShell 5.1 控制台把中文弄成乱码。
#
# 2026-11-30 两次踩坑记录：
#   1) 直接 `schtasks ... 2>&1` 在 $ErrorActionPreference='Stop' 下会把「找不到任务」当终止异常抛；
#   2) `schtasks /TR` 传带中文的路径会被控制台代码页转成乱码（实测 `D:\deep seek宸ヤ綔鍖?`）。
# 所以改用 Task Scheduler COM API（Schedule.Service）建任务：参数不经命令行、不受代码页影响。

param(
    [int]$IntervalMinutes = 30,
    [switch]$Remove,
    [switch]$Check,
    [switch]$RunNow
)

$ErrorActionPreference = 'Stop'
$taskName = 'cxstudy-keepalive'

function Say($m) { Write-Host $m }

function GetService() {
    $svc = New-Object -ComObject Schedule.Service
    $svc.Connect()
    return $svc
}

if ($Check) {
    $svc = (GetService)
    try {
        $task = $svc.GetFolder('\').GetTask($taskName)
    } catch {
        Say "[!] task not found: $taskName"; exit 1
    }
    $state = switch ($task.State) {
        0 { 'Unknown' } 1 { 'Disabled' } 2 { 'Queued' } 3 { 'Ready' } 4 { 'Running' }
        default { "State=$($task.State)" }
    }
    Say "[+] task exists: $taskName  state=$state"
    Say ("    next run : " + $task.NextRunTime)
    Say ("    last run : " + $task.LastRunTime + "  result=" + $task.LastTaskResult)
    Say ("    action   : " + $task.Definition.Actions.Item(1).Path + " " + $task.Definition.Actions.Item(1).Arguments)
    exit 0
}

if ($Remove) {
    $svc = (GetService)
    try {
        $svc.GetFolder('\').DeleteTask($taskName, 0)
    } catch {
        Say "[!] could not remove ${taskName}: $($_.Exception.Message)"; exit 1
    }
    Say "[+] removed: $taskName"; exit 0
}

if ($RunNow) {
    $svc = (GetService)
    try { $svc.GetFolder('\').GetTask($taskName).Run($null) } catch { Say "[x] run failed: $($_.Exception.Message)"; exit 1 }
    Say "[+] started: $taskName"
    exit 0
}

# ---------- 定位 node 与 cli ----------
$repoRoot = Split-Path -Parent $PSScriptRoot
$cliPath = Join-Path $repoRoot 'src\cli.mjs'
if (-not (Test-Path $cliPath)) { Say "[x] cli not found: $cliPath"; exit 1 }

# node 优先级：包内 runtime > 系统安装路径 > PATH。
# **不要**用 PATH 里排在前面却是宿主沙箱的临时 node（重启/换会话就没了）。
$candidates = @(
    (Join-Path $repoRoot 'runtime\node.exe'),
    'C:\Program Files\nodejs\node.exe',
    'C:\Program Files (x86)\nodejs\node.exe'
)
$nodeExe = $null
foreach ($c in $candidates) { if (Test-Path $c) { $nodeExe = $c; break } }
if (-not $nodeExe) {
    $found = where.exe node 2>$null
    foreach ($p in ($found -split "`n")) {
        $p = $p.Trim()
        if ($p -and $p -notmatch 'sandbox_runtime|Temp\\') { $nodeExe = $p; break }
    }
}
if (-not $nodeExe) { Say "[x] Node not found (install Node, or use the full package with runtime\node.exe)"; exit 1 }
Say "[*] node: $nodeExe"
Say "[*] cli : $cliPath"

# ---------- 建任务 ----------
$svc = (GetService)
$root = $svc.GetFolder('\')

$td = $svc.NewTask(0)
$td.RegistrationInfo.Description = "cxstudy cookie keepalive, every $IntervalMinutes min"
$td.Settings.Enabled = $true
$td.Settings.StartWhenAvailable = $true
$td.Settings.DisallowStartIfOnBatteries = $false
$td.Settings.StopIfGoingOnBatteries = $false
$td.Settings.ExecutionTimeLimit = 'PT10M'
$td.Settings.Hidden = $false

$trig = $td.Triggers.Create(1)  # 1 = TASK_TRIGGER_TIME
$trig.StartBoundary = (Get-Date).ToString('yyyy-MM-ddTHH:mm:ss')
$trig.Repetition.Interval = "PT${IntervalMinutes}M"
# Duration 留空 = 无限重复

$act = $td.Actions.Create(0)   # 0 = TASK_ACTION_EXEC
$act.Path = $nodeExe
$act.Arguments = '"' + $cliPath + '" auth keepalive --once'
$act.WorkingDirectory = $repoRoot

# 3 = TASK_LOGON_INTERACTIVE_TOKEN：以当前登录用户身份跑，不需要管理员、不存密码
$root.RegisterTaskDefinition($taskName, $td, 6, $null, $null, 3) | Out-Null

Say ""
Say "[+] scheduled task '$taskName' every $IntervalMinutes min"
Say "    check  : scripts\install-keepalive-task.ps1 -Check"
Say "    runnow : scripts\install-keepalive-task.ps1 -RunNow"
Say "    remove : scripts\install-keepalive-task.ps1 -Remove"
Say "    note   : runs as your user, no admin needed; Node runs headless, no window pops up."
exit 0
