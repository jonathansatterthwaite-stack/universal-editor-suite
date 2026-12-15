@echo off
rem Opens the Chimerikal desktop app (Tauri) in development mode, so code edits show up live.
rem Double-click it, or run it from a terminal. Close the app window to stop it.
setlocal
cd /d "%~dp0"
title Chimerikal desktop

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

rem Install packages on the first run, and again after the folder is moved or renamed
rem (the links in node_modules point at the old place).
if not exist "node_modules\@chimerikal\shell\package.json" (
  echo Installing packages...
  call npm install || goto :failed
)

rem The app window loads http://127.0.0.1:5173. If a dev server is already running there,
rem such as the browser preview, the app uses it instead of starting a second one.
echo The first start compiles the Rust side and can take a few minutes.
netstat -ano | findstr /c:"LISTENING" | findstr /c:"127.0.0.1:5173 " >nul
if errorlevel 1 (
  call npm run tauri:dev
) else (
  echo A dev server is already running on port 5173, so the app will use it.
  call npm run tauri -w @chimerikal/desktop -- dev --config "%~dp0apps\desktop\src-tauri\tauri.attach.conf.json"
)
if errorlevel 1 goto :failed
exit /b 0

:failed
echo.
echo The desktop app did not start. See the messages above.
pause
exit /b 1
