@echo off
setlocal
set "KX3_DIR=%~dp0"
set "KX3_DATA=%KX3_DIR%userdata"
if not exist "%KX3_DATA%\tmp" mkdir "%KX3_DATA%\tmp"
set "TMP=%KX3_DATA%\tmp"
set "TEMP=%KX3_DATA%\tmp"
set "APPDATA=%KX3_DATA%\roaming"
set "LOCALAPPDATA=%KX3_DATA%\local"
set "NODE_OPTIONS=--dns-result-order=ipv4first"
if not exist "%APPDATA%" mkdir "%APPDATA%"
if not exist "%LOCALAPPDATA%" mkdir "%LOCALAPPDATA%"

if exist "%KX3_DIR%release\win-unpacked\InvokerKX3.exe" (
  start "" "%KX3_DIR%release\win-unpacked\InvokerKX3.exe"
) else (
  cd /d "%KX3_DIR%"
  call npm.cmd start
)
