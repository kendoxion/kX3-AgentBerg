@echo off
title InvokerKX3 - Cloudflare Workers 1-Click Deploy
where pwsh >nul 2>&1
if %errorlevel%==0 (
  pwsh -NoProfile -ExecutionPolicy Bypass -File "%~dp0deploy-cloudflare.ps1"
) else (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0deploy-cloudflare.ps1"
)
echo.
pause
