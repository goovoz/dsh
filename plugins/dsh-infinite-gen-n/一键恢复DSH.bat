@echo off
chcp 65001 >nul
set "GENN_RECOVER=%~dp0recover-dsh.ps1"
pushd "%TEMP%"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%GENN_RECOVER%" %*
set "EC=%ERRORLEVEL%"
popd
if not defined NO_PAUSE (echo %cmdcmdline% | find /i "/c" >nul && pause)
exit /b %EC%
