@echo off
rem cxstudy launcher installer - copies app to LOCALAPPDATA and makes shortcuts
setlocal EnableExtensions
set "SRC=%~dp0"
set "DST=%LOCALAPPDATA%\cxstudy\app"

echo [1/3] copying to %DST%
if not exist "%DST%" mkdir "%DST%"
robocopy "%SRC%." "%DST%" /E /NFL /NDL /NJH /NJS /XD "%DST%" >nul
if errorlevel 8 ( echo copy failed & pause & exit /b 1 )

echo [2/3] creating shortcuts
powershell -NoProfile -ExecutionPolicy Bypass -Command "$d=Join-Path $env:LOCALAPPDATA 'cxstudy\app'; $w=New-Object -ComObject WScript.Shell; foreach($dir in @([Environment]::GetFolderPath('Desktop'),[Environment]::GetFolderPath('Programs'))){ $s=$w.CreateShortcut((Join-Path $dir 'cxstudy.lnk')); $s.TargetPath=(Join-Path $d 'Launcher.exe'); $s.WorkingDirectory=$d; $s.Save() }"

echo [3/3] starting launcher
start "" "%DST%\Launcher.exe"
exit /b 0
