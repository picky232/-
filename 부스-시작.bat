@echo off
rem Turn on the mobile hotspot, start the server and open the dashboard window.
rem Closing this window stops the server.
chcp 65001 >nul
if not exist "%~dp0scripts\start-booth.ps1" (
  echo Please extract the whole ZIP file first, then run this file again.
  pause
  exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start-booth.ps1"
pause
