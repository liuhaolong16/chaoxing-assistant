# 给 Windows 产物做 Authenticode 签名
#
# 用法（本机或 CI）：
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/sign-windows.ps1 `
#     -FilePath dist/cxstudy-setup-0.24.1.exe `
#     -PfxPath C:\path\cert.pfx `
#     -PfxPassword $env:CXSTUDY_SIGN_PFX_PASSWORD `
#     -TimestampUrl http://timestamp.digicert.com
#
# 说明：
#   - 只签名调用方指定的单个文件；不遍历目录、不改文件内容以外的任何东西。
#   - 签名后立刻 signtool verify /pa；失败就非 0 退出，不能当成功。
#   - 证书和密码只从参数/环境变量进来，不写进仓库、不 echo。

param(
    [Parameter(Mandatory = $true)][string]$FilePath,
    [Parameter(Mandatory = $true)][string]$PfxPath,
    [string]$PfxPassword = "",
    [string]$TimestampUrl = "http://timestamp.digicert.com"
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path -LiteralPath $FilePath)) {
    throw "待签名文件不存在: $FilePath"
}
if (-not (Test-Path -LiteralPath $PfxPath)) {
    throw "证书不存在: $PfxPath"
}

function Find-SignTool {
    $cmd = Get-Command signtool.exe -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }

    $roots = @()
    if (${env:ProgramFiles(x86)}) { $roots += (Join-Path ${env:ProgramFiles(x86)} "Windows Kits\10\bin") }
    if ($env:ProgramFiles) { $roots += (Join-Path $env:ProgramFiles "Windows Kits\10\bin") }
    foreach ($root in $roots) {
        if (-not (Test-Path -LiteralPath $root)) { continue }
        $found = Get-ChildItem -LiteralPath $root -Recurse -Filter signtool.exe -ErrorAction SilentlyContinue |
            Where-Object { $_.FullName -match "\\x64\\signtool\.exe$" } |
            Sort-Object FullName -Descending |
            Select-Object -First 1
        if ($found) { return $found.FullName }
    }
    return $null
}

$signtool = Find-SignTool
if (-not $signtool) {
    throw "找不到 signtool.exe：请安装 Windows SDK（Windows Kits 10）或把 signtool 加进 PATH"
}

Write-Host "signtool: $signtool"
Write-Host "签名: $FilePath"

$signArgs = @("sign", "/fd", "SHA256", "/td", "SHA256", "/tr", $TimestampUrl, "/f", $PfxPath)
if ($PfxPassword -ne "") { $signArgs += @("/p", $PfxPassword) }
$signArgs += @($FilePath)

& $signtool @signArgs
if ($LASTEXITCODE -ne 0) {
    throw "signtool sign 失败，退出码 $LASTEXITCODE"
}

Write-Host "校验签名: $FilePath"
& $signtool verify /pa /v $FilePath
if ($LASTEXITCODE -ne 0) {
    throw "signtool verify 失败，退出码 $LASTEXITCODE；这个文件不能当已签名交付"
}

Write-Host "✓ 已签名并通过 verify /pa: $FilePath"
