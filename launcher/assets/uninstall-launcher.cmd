@echo off
chcp 65001 >nul
rem 卸载超星小助手（双击版）—— 只删本机程序，不动服务端的学习数据。
rem
rem 2026-12-02 重写（第四次评审 P1）：
rem   · 旧版把落点写死成 %LOCALAPPDATA%\cxstudy\app（0.17–0.19.2 的旧位置），
rem     现在默认装到别的盘，旧脚本「删了个空目录还报 removed」。
rem   · 旧版也不管全局命令与计划任务，等于没卸干净。
rem   · 本文件里**不许出现维护者的本机路径字面量**（local-paths 门会真拦，本机实测 5 处）。
rem
rem 现在的做法：从**开始菜单/桌面的快捷方式**（.lnk）读 Launcher.exe 的真实位置 → 得到安装目录
rem → 调该目录自己的 scripts\uninstall.mjs（先预演：全局命令 / 计划任务 / 配置目录 / 代码目录）。
rem 快捷方式是安装器建的，所以换盘、换 --dest、换 Windows 账户都跟着走。
setlocal enabledelayedexpansion
title 卸载 超星小助手

set "FOUND="
for /f "usebackq delims=" %%P in (`powershell -NoProfile -ExecutionPolicy Bypass -Command "$w=New-Object -ComObject WScript.Shell; $dirs=@([Environment]::GetFolderPath('Programs'),[Environment]::GetFolderPath('Desktop')); foreach($d in $dirs){ foreach($n in @('超星小助手.lnk','cxstudy.lnk')){ $p=Join-Path $d $n; if(Test-Path $p){ $t=$w.CreateShortcut($p).TargetPath; if($t -and (Test-Path $t)){ Split-Path -Parent $t; break } } } }"`) do (
  if not defined FOUND set "FOUND=%%P"
)

rem 兜底①：安装器会在安装目录写 .install-path；先看当前用户目录下那个自建位置
if not defined FOUND if exist "%LOCALAPPDATA%\cxstudy-app\.install-path" set "FOUND=%LOCALAPPDATA%\cxstudy-app"

rem 兜底②：.install-path 里记着真实路径（第一行就是目录）
if not defined FOUND (
  for %%C in ("%LOCALAPPDATA%\cxstudy-app" "%LOCALAPPDATA%\cxstudy\app") do (
    if not defined FOUND if exist "%%~C\.install-path" (
      for /f "usebackq delims=" %%L in ("%%~C\.install-path") do if not defined FOUND set "FOUND=%%L"
    )
  )
)

if not defined FOUND (
  echo.
  echo 没找到安装目录。我试过两条路：
  echo   1. 开始菜单 / 桌面的「超星小助手」快捷方式（读它指向的 Launcher.exe）
  echo   2. %%LOCALAPPDATA%% 下的 .install-path 记录
  echo.
  echo 当初用 setup.exe --dest 装到别处、又删了快捷方式的话：
  echo   进那个目录，双击同名 uninstall-launcher.cmd
  echo 或者开命令行（先预演，不删东西）：
  echo   node scripts\uninstall.mjs
  echo.
  pause
  exit /b 2
)

echo 安装目录：!FOUND!
echo.

rem 两种布局都要认：
rem   ① 平铺（离线包 / 源码目录）：<dir>\scripts\uninstall.mjs
rem   ② 启动器安装包：<dir>\toolkit\scripts\uninstall.mjs   ← 默认安装就是这种
set "ROOT="
if exist "!FOUND!\scripts\uninstall.mjs" set "ROOT=!FOUND!"
if not defined ROOT if exist "!FOUND!\toolkit\scripts\uninstall.mjs" set "ROOT=!FOUND!\toolkit"

if not defined ROOT (
  echo 这个目录里没找到 scripts\uninstall.mjs（平铺与 toolkit\ 两种布局都试过）：
  echo   !FOUND!
  echo 可能不是完整安装。你可以直接删掉这个目录，但下面两样要另外清：
  echo   全局命令 cxa / cxa.cmd  → 从 PATH 所在目录删
  echo   计划任务 cxa-remind      → 任务计划程序里删
  pause
  exit /b 3
)

set "NODE=!FOUND!\runtime\node.exe"
if not exist "!NODE!" set "NODE=node"

echo 先【预演】：列出全局命令 / 计划任务 / 配置目录 / 代码目录，一个都不删。
echo 看清之后再按下面的提示加 --yes 才会真删。
echo.
"!NODE!" "!ROOT!\scripts\uninstall.mjs"
echo.
echo ---- 预演结束。要真删，复制这行执行（保留登录态就加 --keep-creds）----
echo   "!NODE!" "!ROOT!\scripts\uninstall.mjs" --yes
echo.
pause
