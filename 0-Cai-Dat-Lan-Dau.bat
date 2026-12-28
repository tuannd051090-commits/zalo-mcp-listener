@echo off
cd /d "%~dp0"
title Cai dat lan dau - Zalo Personal Listener + MCP

echo ==========================================================
echo   CAI DAT LAN DAU - ZALO PERSONAL LISTENER + MCP SERVER
echo ==========================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [Loi] Chua tim thay Node.js tren may.
  echo Vui long cai Node.js v20+ tai: https://nodejs.org/
  pause
  exit /b 1
)

where npm >nul 2>nul
if errorlevel 1 (
  echo [Loi] Chua tim thay npm tren may.
  pause
  exit /b 1
)

for /f "tokens=*" %%v in ('node -v') do set NODE_VER=%%v
echo [1/4] Node.js: %NODE_VER%

echo [2/4] Kiem tra file .env va ZALO_API_TOKEN...
if not exist ".env" (
  copy ".env.example" ".env" >nul
  echo       Da tao file .env tu .env.example
)

node -e "const fs=require('fs'),c=require('crypto');let s=fs.readFileSync('.env','utf8');if(/^ZALO_API_TOKEN=\s*$/m.test(s)){const t=c.randomBytes(16).toString('hex');s=s.replace(/^ZALO_API_TOKEN=\s*$/m,'ZALO_API_TOKEN='+t);fs.writeFileSync('.env',s);console.log('       Da tu tao ZALO_API_TOKEN ngau nhien trong .env');}"
if errorlevel 1 goto :err

echo [3/4] Dang cai dat thu vien npm install...
call npm install
if errorlevel 1 (
  echo [Canh bao] npm install gap loi, dang thu lai voi --legacy-peer-deps...
  if exist "package-lock.json" del /f /q "package-lock.json"
  if exist "node_modules" rmdir /s /q "node_modules"
  call npm install --legacy-peer-deps
  if errorlevel 1 goto :err
)

echo [4/4] Dang build TypeScript...
call npm run build
if errorlevel 1 goto :err

if exist "skills\zalo-auto-reply\SKILL.md" (
  if exist "%USERPROFILE%\.gemini" (
    if not exist "%USERPROFILE%\.gemini\config\skills\zalo-auto-reply" mkdir "%USERPROFILE%\.gemini\config\skills\zalo-auto-reply" >nul 2>nul
    copy /Y "skills\zalo-auto-reply\SKILL.md" "%USERPROFILE%\.gemini\config\skills\zalo-auto-reply\SKILL.md" >nul 2>nul
    echo [Skill] Da cai dat skill zalo-auto-reply vao Antigravity!
  )
)

echo.
echo ==========================================================
echo   CAI DAT HOAN TAT!
echo ==========================================================
echo   Cac buoc tiep theo - bam dup file .bat tuong ung:
echo   - 1-Chay-Zalo-Listener.bat           : Dung cho Antigravity, Claude, Cursor, Windsurf, VS Code
echo   - 2-Chay-Zalo-Tunnel-Muse-ChatGPT.bat: Dung cho Meta Muse App, ChatGPT
echo   - 3-Bat-Antigravity-Watcher.bat      : Tu danh thuc Antigravity khi co tin Zalo moi
echo   - 4-Bat-Watcher-ChatGPT-Claude.bat   : Danh thuc ChatGPT / Claude / Thong bao Desktop
echo ==========================================================
echo.
pause
goto :eof

:err
echo.
echo [Loi] Cai dat that bai voi ma loi %errorlevel%.
pause
exit /b %errorlevel%
