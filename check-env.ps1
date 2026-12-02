# 超星小助手 · 环境检查（只读）
# 不安装、不修改 PATH、不写用户目录；只读版本、路径、磁盘空间。
# 退出码：0 = 可以继续（可能有提醒）；1 = 有硬项不过，先修再装。

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location -LiteralPath $Root

$hard = 0
$warn = 0

function Item($tag, $msg, $color) {
  Write-Host ("  [{0}] {1}" -f $tag, $msg) -ForegroundColor $color
}

Write-Host ""
Write-Host "超星小助手 · 环境检查（只读，不会安装任何东西）" -ForegroundColor Cyan
Write-Host ("  目录: {0}" -f $Root) -ForegroundColor DarkGray
Write-Host ""

# ---------------------------------------------------------------- 0. 位置提醒
Item "提示" "如果你在豆包「云电脑」里，看不到用户本机 D 盘/桌面，请先停。" DarkYellow
Item "提示" "在工作任务 → 云电脑 → 添加本地电脑，切到本机后再解压、再跑。" DarkYellow
Item "提示" "能看到这个包目录的完整路径 = 本机；只看到聊天里的附件 = 云端。" DarkYellow
if ($env:CXA_ALLOW_CLOUD) {
  $warn++
  Item "WARN" "检测到 CXA_ALLOW_CLOUD，云端放行已开启；只在受控调试时用，不要发给普通用户。" Yellow
}
if ($env:SESSIONNAME -match 'RDP') {
  $warn++
  Item "WARN" "当前像远程桌面会话（$env:SESSIONNAME）；确认这是用户自己的电脑，不是云端容器。" Yellow
}

# ---------------------------------------------------------------- 1. Node
$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) {
  $hard++
  Item "FAIL" "没有找到 Node.js。先装 Node 22+：https://nodejs.org/ （国内可用清华镜像）" Red
} else {
  try {
    $nodeVer = (& node -v).Trim()
    $major = [int](($nodeVer -replace '^v', '') -split '\.')[0]
    if ($major -lt 22) {
      $hard++
      Item "FAIL" "Node $nodeVer 太旧，需要 22 或更高。" Red
    } else {
      Item "OK" "Node $nodeVer（>= 22）" Green
    }
  } catch {
    $hard++
    Item "FAIL" "node -v 执行失败：$($_.Exception.Message)" Red
  }
}

# ---------------------------------------------------------------- 2. npm
$npm = Get-Command npm -ErrorAction SilentlyContinue
if (-not $npm) {
  $warn++
  Item "WARN" "没有找到 npm；不能用 install.cmd 全局安装，但仍可用 start.cmd / node src\cli.mjs 零安装运行。" Yellow
} else {
  try {
    $npmVer = (& npm --version).Trim()
    Item "OK" "npm $npmVer" Green
  } catch {
    $warn++
    Item "WARN" "npm --version 执行失败；全局安装可能不可用。" Yellow
  }
}

# ---------------------------------------------------------------- 3. 浏览器
$localApp = [Environment]::GetFolderPath('LocalApplicationData')
$browserPaths = @(
  (Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe'),
  (Join-Path ${env:ProgramFiles(x86)} 'Google\Chrome\Application\chrome.exe'),
  (Join-Path $localApp 'Google\Chrome\Application\chrome.exe'),
  (Join-Path $env:ProgramFiles 'Microsoft\Edge\Application\msedge.exe'),
  (Join-Path ${env:ProgramFiles(x86)} 'Microsoft\Edge\Application\msedge.exe'),
  (Join-Path $localApp 'Microsoft\Edge\Application\msedge.exe')
)
$browser = $browserPaths | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -First 1
if (-not $browser) {
  $warn++
  Item "WARN" "没有找到 Chrome/Edge。查课表可以，但播放/登录会失败；先装浏览器再跑 play。" Yellow
} else {
  Item "OK" "浏览器：$browser" Green
}

# ---------------------------------------------------------------- 4. 磁盘
$target = if (Test-Path 'D:\') { 'D' } elseif (Test-Path 'E:\') { 'E' } else { 'C' }
try {
  $freeMB = [math]::Round((Get-PSDrive -Name $target).Free / 1MB)
  if ($freeMB -lt 200) {
    $hard++
    Item "FAIL" "$target 盘只剩 ${freeMB} MB，至少留 200 MB。" Red
  } else {
    Item "OK" "$target 盘可用 ${freeMB} MB" Green
  }
} catch {
  $warn++
  Item "WARN" "读不到 $target 盘空间：$($_.Exception.Message)" Yellow
}

# ---------------------------------------------------------------- 5. 包文件
$required = @('package.json', 'manifest.json', 'src\cli.mjs', 'mcp\server.mjs')
$missing = @($required | Where-Object { -not (Test-Path -LiteralPath (Join-Path $Root $_)) })
if ($missing.Count -gt 0) {
  $hard++
  Item "FAIL" "包不完整，缺：$($missing -join ', ')；重新解压一次完整 zip。" Red
} else {
  $manifestPath = Join-Path $Root 'manifest.json'
  $manifestText = [IO.File]::ReadAllText($manifestPath, [Text.Encoding]::UTF8)
  $pkgVersion = ($manifestText | ConvertFrom-Json).pkgVersion
  Item "OK" "包内版本：$pkgVersion" Green
}

# ---------------------------------------------------------------- 6. 已装版本
$cxa = Get-Command cxa -ErrorAction SilentlyContinue
if ($cxa) {
  try {
    $installed = (& cxa --version 2>$null | Select-Object -First 1)
    if ($installed -and $installed.Trim() -ne $pkgVersion) {
      $warn++
      Item "WARN" "本机已装 cxa $installed，包内是 $pkgVersion；安装会覆盖旧版，装完务必再核一次。" Yellow
      Item "提示" "下一步：双击 install.cmd 覆盖安装；装完 cxa --version 必须等于 $pkgVersion。若 where cxa 指向别的目录，先处理 PATH。" DarkGray
    } else {
      Item "OK" "本机 cxa 版本与包一致：$installed" Green
    }
  } catch {
    $warn++
    Item "WARN" "本机有 cxa 命令但版本读不出来；安装后请重新跑 cxa --version。" Yellow
  }
} else {
  Item "INFO" "本机还没装 cxa；可先用 start.cmd 零安装运行，不装也能查。" DarkGray
}

# ---------------------------------------------------------------- 结论
Write-Host ""
if ($hard -gt 0) {
  Write-Host "结论：有 $hard 个硬项不过，先按上面的 FAIL 修，再安装。" -ForegroundColor Red
  Write-Host "下一步：修完后关闭本窗口 → 重新打开 → 再双击 check-env.cmd 复核；需要全局命令再双击 install.cmd。" -ForegroundColor DarkGray
  exit 1
}
if ($warn -gt 0) {
  Write-Host "结论：可以继续，但有 $warn 个提醒（见 WARN）；不影响先试 start.cmd。" -ForegroundColor Yellow
  Write-Host "下一步：先双击 start.cmd 零安装试跑；要全局 cxa 再双击 install.cmd（会覆盖旧版，装完核 cxa --version）。" -ForegroundColor DarkGray
  exit 0
}
Write-Host "结论：环境就绪。建议先双击 start.cmd 零安装试跑，再决定要不要 install.cmd。" -ForegroundColor Green
Write-Host "下一步：start.cmd 跑通后，要全局命令再双击 install.cmd；装完 cxa --version 应等于包内版本。" -ForegroundColor DarkGray
exit 0
