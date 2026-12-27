@echo off
cd /d "%~dp0"
title Cai dat lan dau - Zalo Personal Listener & MCP

echo ==========================================================
echo   CAI DAT LAN DAU - ZALO PERSONAL LISTENER + MCP SERVER
echo ==========================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [Loi] Chua tim thay Node.js tren may.
  echo Vui long cai Node.js (v20+) tai: https://nodejs.org/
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

powershell -NoProfile -Command "$p = '.env'; $c = Get-Content $p -Raw; if ($c -match '(?m)^ZALO_API_TOKEN=\s*$') { $b = New-Object byte[] 16; [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); $t = ($b | ForEach-Object { $_.ToString('x2') }) -join ''; $c = $c -replace '(?m)^ZALO_API_TOKEN=\s*$', \"ZALO_API_TOKEN=$t\"; Set-Content -Path $p -Value $c -NoNewline; Write-Host '       Da tu tao ZALO_API_TOKEN ngau nhien trong .env' }"

echo [3/4] Dang cai dat thu vien (npm install)...
call npm install
if errorlevel 1 goto :err

echo [4/4] Dang build TypeScript va kiem tra (npm run build)...
call npm run build
if errorlevel 1 goto :err

echo.
echo ==========================================================
echo   CAI DAT HOAN TAT!
echo ==========================================================
echo   Cac buoc tiep theo (bam dup file .bat tuong ung):
echo   - 1-Chay-Zalo-Listener.bat          : Dung cho Antigravity, Claude, Cursor, Windsurf, VS Code
echo   - 2-Chay-Zalo-Tunnel-Muse-ChatGPT.bat: Dung cho Meta Muse App, ChatGPT (tu dong mo HTTPS tunnel)
echo   - 3-Bat-Antigravity-Watcher.bat     : Tu danh thuc Antigravity khi co tin Zalo moi
echo   - 4-Bat-Watcher-ChatGPT-Claude.bat  : Danh thuc ChatGPT / Claude / Thong bao Desktop
echo ==========================================================
echo.
pause
goto :eof

:err
echo.
echo [Loi] Cai dat that bai voi ma loi %errorlevel%.
pause
exit /b %errorlevel%
