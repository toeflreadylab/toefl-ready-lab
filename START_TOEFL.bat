@echo off
rem ===========================================================================
rem  TOEFL iBT 2026 Prep - portable launcher
rem  Double-click this file. Nothing needs to be installed.
rem  It starts a small local server (this computer only, no internet) and opens
rem  the application in Microsoft Edge or Google Chrome.
rem ===========================================================================
setlocal
cd /d "%~dp0"
title TOEFL iBT Prep

if not exist "app\index.html" (
  echo This launcher must stay inside the TOEFL_IBT_Prep folder, next to the "app" folder.
  pause
  exit /b 1
)

if exist "server\ToeflServer.exe" goto run

echo First start: preparing the local server...
call "server\build_server.bat"
if exist "server\ToeflServer.exe" goto run

echo.
echo The local server could not be prepared on this computer.
echo See README.txt, section "If the application does not start".
pause
exit /b 1

:run
start "TOEFL iBT Prep server" /min "server\ToeflServer.exe" --root "%~dp0."
exit /b 0
