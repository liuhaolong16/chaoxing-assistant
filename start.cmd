@echo off
REM Zero-install launcher. Runs the CLI directly from this folder.
REM Does not run npm link and does not change PATH.
setlocal
cd /d "%~dp0"

where node >nul 2>&1
if errorlevel 1 (
  echo [X] Node.js not found. Install Node 22 or newer from https://nodejs.org
  pause
  exit /b 2
)

if "%~1"=="" (
  node "src\cli.mjs"
  echo.
  pause
  exit /b %ERRORLEVEL%
)

node "src\cli.mjs" %*
exit /b %ERRORLEVEL%
