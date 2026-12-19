@echo off
rem Opens the Chimerikal desktop app (Tauri) in development mode, so code edits show up live.
rem Double-click it, or run it from a terminal. Close the app window to stop it.
setlocal
cd /d "%~dp0"
title Chimerikal desktop

rem Already open from this folder: show that window. A second one would save over the first one's session.
set "APP=%~dp0apps\desktop\src-tauri\target\debug\chimerikal-desktop.exe"
powershell -NoProfile -Command "$p = Get-Process chimerikal-desktop -ErrorAction SilentlyContinue | Where-Object Path -eq $env:APP | Select-Object -First 1; if ($p) { [void](New-Object -ComObject WScript.Shell).AppActivate($p.Id); exit 9 }"
if "%errorlevel%"=="9" (
  echo The app is already open.
  exit /b 0
)

rem rustup installs Rust for this user only; make sure this window can find it.
if exist "%USERPROFILE%\.cargo\bin\cargo.exe" set "PATH=%USERPROFILE%\.cargo\bin;%PATH%"

where npm >nul 2>nul || (
  echo Node.js was not found. Install it from https://nodejs.org and try again.
  goto :failed
)
where cargo >nul 2>nul || (
  echo Rust was not found. Install it from https://rustup.rs and try again.
  goto :failed
)

rem Install packages on the first run, after an update that changes them, and after the folder is moved or renamed
rem (the links in node_modules point at the old place). The copy says which list was installed last.
set "INSTALLED=node_modules\.run-desktop-lock.json"
set "READY=1"
if not exist "node_modules\@chimerikal\shell\package.json" set "READY="
fc /b package-lock.json "%INSTALLED%" >nul 2>nul || set "READY="
if not defined READY (
  echo Installing packages...
  call npm install || goto :failed
  copy /y package-lock.json "%INSTALLED%" >nul
)

rem The app window loads http://127.0.0.1:5173, from the dev server already running there (such as the browser
rem preview) or one started for it: apps\desktop\scripts\dev-server.mjs.
echo Starting. The first time, and after changes to the Rust side, this can take a few minutes.
call npm run tauri:dev || goto :failed
exit /b 0

:failed
echo.
echo The desktop app did not start, or stopped with an error. See the messages above.
pause
exit /b 1
