@echo off
setlocal
title K LIVE BOX - Preview 3099
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0start_dev.ps1" %*
set "KLB_EXIT=%ERRORLEVEL%"
if not "%KLB_EXIT%"=="0" if "%~1"=="" pause
exit /b %KLB_EXIT%
