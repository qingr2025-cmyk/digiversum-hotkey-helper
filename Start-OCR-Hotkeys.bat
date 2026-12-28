@echo off
setlocal
powershell.exe -NoProfile -STA -ExecutionPolicy Bypass -File "%~dp0OCR-Hotkey-Helper.ps1"
pause
endlocal
