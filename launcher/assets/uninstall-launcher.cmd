@echo off
rem remove launcher install (course data lives on server, not here)
rem 安装目录不再假设 %LOCALAPPDATA%：读安装时写下的 .install-path，
rem 没有该文件时才回退到默认的 D:\DeepSeek\cxstudy-app。
setlocal EnableExtensions
set "HERE=%~dp0"
set "DST="
if exist "%HERE%.install-path" set /p DST=<"%HERE%.install-path"
if "%DST%"=="" if exist "%HERE%..\.install-path" set /p DST=<"%HERE%..\.install-path"
if "%DST%"=="" set "DST=D:\DeepSeek\cxstudy-app"

echo [1/2] 停止进程并删除 %DST%
taskkill /f /im Launcher.exe >nul 2>nul
if exist "%DST%" rd /s /q "%DST%"

echo [2/2] 删除桌面 / 开始菜单快捷方式
powershell -NoProfile -ExecutionPolicy Bypass -Command "$w=New-Object -ComObject WScript.Shell; foreach($p in @([Environment]::GetFolderPath('Programs')+'\cxstudy.lnk', [Environment]::GetFolderPath('Desktop')+'\cxstudy.lnk')){ if(Test-Path $p){ Remove-Item $p -Force } }"

echo removed. 学习数据在服务端，不受影响；watch 状态保留在 %%LOCALAPPDATA%%\cxstudy\watch
pause
