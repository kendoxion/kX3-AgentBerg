@echo off
chcp 65001 >nul
title InvokerKX3 - Cloudflare Workers 1-Click Deploy
set "NODE_OPTIONS=--dns-result-order=ipv4first --no-network-family-autoselection"
set "WRANGLER_SEND_METRICS=false"
where pwsh >nul 2>&1
if %errorlevel%==0 (
  pwsh -NoProfile -ExecutionPolicy Bypass -File "%~dp0deploy-cloudflare.ps1"
) else (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0deploy-cloudflare.ps1"
)
echo.
pause
