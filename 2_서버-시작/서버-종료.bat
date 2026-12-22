@echo off
rem Stop the server and turn off the mobile hotspot.
chcp 65001 >nul
for %%I in ("%~dp0..") do set "ROOT=%%~fI"
if not exist "%ROOT%\scripts\stop-booth.ps1" (
  echo Please extract the whole ZIP file first, then run this file again.
  pause
  exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%ROOT%\scripts\stop-booth.ps1"
pause
