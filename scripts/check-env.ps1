# 环境自检：判断"当前这台机器是不是你自己的电脑"，以及它能不能跑 cxa。
# 用法：在项目目录双击运行，或终端里  .\scripts\check-env.ps1
# 退出码：0 = 本机可用；3 = 云端/沙箱（不可用）；4 = 本机但没找到 Chrome/Edge

$sandbox = $env:DOUBAO_SANDBOX_TYPE
$isWin = ($env:OS -eq 'Windows_NT')
$inContainer = (Test-Path '/.dockerenv') -or (Test-Path '/run/.containerenv')

$likelyCloud = $false
$reasons = @()
if ($sandbox -and $sandbox -ne 'Local') { $likelyCloud = $true; $reasons += "DOUBAO_SANDBOX_TYPE=$sandbox" }
if (-not $isWin -and -not $env:DISPLAY -and -not $env:WAYLAND_DISPLAY) { $likelyCloud = $true; $reasons += "无图形显示" }
if ($inContainer) { $likelyCloud = $true; $reasons += "容器标记" }

$chrome = $null
$candidates = @(
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
  "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe",
  "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
  "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe"
)
foreach ($p in $candidates) { if ($p -and (Test-Path $p)) { $chrome = $p; break } }

Write-Output "------------- cxstudy 环境自检 -------------"
Write-Output ("系统          : " + $(if ($isWin) { "Windows" } else { "非 Windows（很可能是云端 Linux）" }))
Write-Output ("沙箱标记      : " + $(if ($sandbox) { $sandbox } else { "（无）" }))
Write-Output ("浏览器        : " + $(if ($chrome) { $chrome } else { "没找到 Chrome / Edge" }))
Write-Output ("判定          : " + $(if ($likelyCloud) { "云端 / 沙箱机器" } else { "你自己的电脑" }))
if ($reasons.Count -gt 0) { Write-Output ("判定依据      : " + ($reasons -join "、")) }
Write-Output "------------------------------------------"

if ($likelyCloud) {
  Write-Output ""
  Write-Output "[!] 这里是云端/沙箱，不是你的电脑。cxa 在这里跑不通，扩展装了也会随沙箱消失。"
  Write-Output "    改法（按顺序试）："
  Write-Output "    1. 把任务交给桌面客户端的『本机 / 这台电脑』，不要用手机端、网页版或云端窗口"
  Write-Output "    2. 确认浏览器窗口出现在你自己的任务栏里；独立远程窗口就是云端"
  Write-Output "    3. 换到本机之后，在这个项目目录里重新执行：node src/cli.mjs setup"
  Write-Output ""
  exit 3
}

if (-not $chrome) {
  Write-Output ""
  Write-Output "[!] 这台是你的电脑，但没找到 Chrome 或 Edge。先装一个，或设置 CX_CHROME_PATH 指向浏览器 exe。"
  Write-Output ""
  exit 4
}

Write-Output ""
Write-Output "[OK] 本机 + 浏览器就位，可以跑了。下一步：node src/cli.mjs setup"
Write-Output ""
exit 0
