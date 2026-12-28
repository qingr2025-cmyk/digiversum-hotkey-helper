@echo off
setlocal
set "APP_DIR=%LOCALAPPDATA%\DigiversumHelper"
set "EDGE_EXE=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
if not exist "%EDGE_EXE%" set "EDGE_EXE=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"

if not exist "%APP_DIR%\OCR-Hotkey-Helper.ps1" (
  echo Run Install-Helper.bat first.
  pause
  exit /b 1
)

if exist "%EDGE_EXE%" (
  start "" "%EDGE_EXE%" "https://app.digiversum.at/tippen/lektion/1-03"
) else (
  start "" "https://app.digiversum.at/tippen/lektion/1-03"
)
start "Digiversum OCR Helper" powershell.exe -NoProfile -STA -ExecutionPolicy Bypass -File "%APP_DIR%\OCR-Hotkey-Helper.ps1"
endlocal
