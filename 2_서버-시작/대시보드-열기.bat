@echo off
rem Open the dashboard window only. The booth does not have to be running.
chcp 65001 >nul
for %%I in ("%~dp0..") do set "ROOT=%%~fI"
if not exist "%ROOT%\scripts\open-dashboard.ps1" (
  echo Please extract the whole ZIP file first, then run this file again.
  pause
  exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%ROOT%\scripts\open-dashboard.ps1"
if errorlevel 1 pause
