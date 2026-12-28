@echo off
setlocal
set "INSTALL_DIR=%LOCALAPPDATA%\DigiversumHelper"
set "EDGE_EXE=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
if not exist "%EDGE_EXE%" set "EDGE_EXE=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"

if not exist "%INSTALL_DIR%" mkdir "%INSTALL_DIR%"
if errorlevel 1 goto install_failed

xcopy /E /I /Y "%~dp0Digiversum-DOM-Helper" "%INSTALL_DIR%\Digiversum-DOM-Helper" >nul
if errorlevel 1 goto install_failed
copy /Y "%~dp0Start-Digiversum-Helper.bat" "%USERPROFILE%\Desktop\Start-Digiversum-Helper.bat" >nul
if errorlevel 1 goto install_failed
if exist "%INSTALL_DIR%\OCR-Hotkey-Helper.ps1" del /Q "%INSTALL_DIR%\OCR-Hotkey-Helper.ps1"

if exist "%EDGE_EXE%" start "" "%EDGE_EXE%" "edge://extensions"
explorer.exe "%INSTALL_DIR%\Digiversum-DOM-Helper"
echo.
echo Setup files are installed. In Edge, turn on Developer mode, click Load unpacked, and select the Digiversum-DOM-Helper folder shown in Explorer.
echo After loading the extension once, use the Start-Digiversum-Helper.bat file on your Desktop.
pause
endlocal
exit /b 0

:install_failed
echo Setup could not copy every required file. Please extract the complete ZIP folder and run this installer again.
pause
endlocal
exit /b 1
