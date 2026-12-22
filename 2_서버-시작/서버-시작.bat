@echo off
rem Turn on the hotspot, start the server and open the dashboard. Closing this window stops the server.
chcp 65001 >nul
for %%I in ("%~dp0..") do set "ROOT=%%~fI"
if not exist "%ROOT%\scripts\start-booth.ps1" (
  echo Please extract the whole ZIP file first, then run this file again.
  pause
  exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%ROOT%\scripts\start-booth.ps1"
pause
