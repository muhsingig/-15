@echo off
rem Double-click to start Afterglow. First run installs Electron (one time, ~100 MB).
cd /d "%~dp0"
if not exist "node_modules\electron\dist\electron.exe" (
  echo Installing Afterglow for the first time...
  call npm install || (echo Install failed. Is Node.js installed? https://nodejs.org & pause & exit /b 1)
)
start "" "node_modules\electron\dist\electron.exe" .
