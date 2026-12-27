@echo off
cd /d "%~dp0"
title Zalo Personal Listener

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

call npm run start
if errorlevel 1 goto :err
goto :eof

:err
echo.
echo [Loi] Chuong trinh da dung voi ma loi %errorlevel%.
pause
