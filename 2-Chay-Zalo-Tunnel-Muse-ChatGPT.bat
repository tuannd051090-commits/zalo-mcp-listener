@echo off
cd /d "%~dp0"
title Zalo Listener + Cloudflare Tunnel (Muse / ChatGPT)

if not exist "node_modules" (
  echo [Auto] Dang cai dat thu vien lan dau...
  call npm install
  if errorlevel 1 goto :err
)

if not exist "dist\daemon.js" (
  echo [Auto] Dang build TypeScript...
  call npm run build
  if errorlevel 1 goto :err
)

powershell -ExecutionPolicy Bypass -File "%~dp0scripts\start-tunnel.ps1"
if errorlevel 1 goto :err
goto :eof

:err
echo.
echo [Loi] Chuong trinh da dung voi ma loi %errorlevel%.
pause
