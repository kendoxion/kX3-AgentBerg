@echo off
title InvokerKX3 - Cloudflare Workers 1-Click Deploy
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0deploy-cloudflare.ps1"
echo.
pause
