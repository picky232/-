@echo off
rem Open the dashboard window only. The booth does not have to be running.
chcp 65001 >nul
if not exist "%~dp0scripts\open-dashboard.ps1" (
  echo Please extract the whole ZIP file first, then run this file again.
  pause
  exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\open-dashboard.ps1"
if errorlevel 1 pause
