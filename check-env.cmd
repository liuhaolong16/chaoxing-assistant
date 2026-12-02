@echo off
REM Read-only environment check. Does NOT install or change PATH.
REM Double-click this file, or run: install.cmd /check
setlocal
cd /d "%~dp0"

where powershell >nul 2>&1
if errorlevel 1 (
  echo [X] PowerShell not found. This package needs Windows PowerShell.
  pause
  exit /b 1
)

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0check-env.ps1"
set RC=%ERRORLEVEL%
echo.
pause
exit /b %RC%
