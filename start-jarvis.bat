@echo off
title J.A.R.V.I.S. Desktop Assistant
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js not found. Please install Node.js 20+ from https://nodejs.org
  pause
  exit /b 1
)

echo Stopping any previous J.A.R.V.I.S. server on port 3742...
powershell -NoProfile -Command "Get-NetTCPConnection -LocalPort 3742 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }" >nul 2>nul

echo Starting J.A.R.V.I.S. core server...
start "JARVIS Server" /min cmd /c "node server.mjs"

timeout /t 2 /nobreak >nul

set "URL=http://127.0.0.1:3742"
set "EDGE=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
set "EDGE64=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"
set "CHROME=%ProgramFiles%\Google\Chrome\Application\chrome.exe"

if exist "%EDGE%" (
  start "" "%EDGE%" --app=%URL% --window-size=1360,860
) else if exist "%EDGE64%" (
  start "" "%EDGE64%" --app=%URL% --window-size=1360,860
) else if exist "%CHROME%" (
  start "" "%CHROME%" --app=%URL% --window-size=1360,860
) else (
  start "" "%URL%"
)

echo J.A.R.V.I.S. HUD launched! Keep the minimized "JARVIS Server" window open while using it.
timeout /t 2 /nobreak >nul
