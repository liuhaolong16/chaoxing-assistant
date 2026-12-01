@echo off
chcp 65001 >nul
rem 超星小助手 便携安装 - 复制到 LOCALAPPDATA 并建快捷方式
setlocal EnableExtensions
set "SRC=%~dp0"
set "DST=%LOCALAPPDATA%\cxstudy\app"

echo [1/3] copying to %DST%
if not exist "%DST%" mkdir "%DST%"
robocopy "%SRC%." "%DST%" /E /NFL /NDL /NJH /NJS /XD "%DST%" >nul
if errorlevel 8 ( echo copy failed & pause & exit /b 1 )

echo [2/3] creating shortcuts
powershell -NoProfile -ExecutionPolicy Bypass -Command "$d=Join-Path $env:LOCALAPPDATA 'cxstudy\app'; $w=New-Object -ComObject WScript.Shell; foreach($dir in @([Environment]::GetFolderPath('Desktop'),[Environment]::GetFolderPath('Programs'))){ $s=$w.CreateShortcut((Join-Path $dir '超星小助手.lnk')); $s.TargetPath=(Join-Path $d 'Launcher.exe'); $s.WorkingDirectory=$d; $s.IconLocation=(Join-Path $d 'Launcher.exe') + ',0'; $s.Description='超星小助手 - 学习通课程助手'; $s.Save(); $old=Join-Path $dir 'cxstudy.lnk'; if(Test-Path $old){Remove-Item $old -Force} }"

echo [3/3] starting launcher
start "" "%DST%\Launcher.exe"
exit /b 0
