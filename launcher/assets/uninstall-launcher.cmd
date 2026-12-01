@echo off
chcp 65001 >nul
rem 卸载超星小助手（学习数据在服务端，这里只删本机程序）
setlocal
set "DST=%LOCALAPPDATA%\cxstudy\app"
taskkill /f /im Launcher.exe >nul 2>nul
if exist "%DST%" rd /s /q "%DST%"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$w=New-Object -ComObject WScript.Shell; foreach($dir in @([Environment]::GetFolderPath('Programs'),[Environment]::GetFolderPath('Desktop'))){ foreach($n in @('超星小助手.lnk','cxstudy.lnk')){ $p=Join-Path $dir $n; if(Test-Path $p){Remove-Item $p -Force} } }"
echo removed. watch state kept in %LOCALAPPDATA%\cxstudy\watch
pause
