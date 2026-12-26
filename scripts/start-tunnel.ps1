$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $RepoRoot

# 1. Ensure .env exists and has ZALO_API_TOKEN
$EnvFile = Join-Path $RepoRoot ".env"
$ExampleFile = Join-Path $RepoRoot ".env.example"
if (-not (Test-Path $EnvFile)) {
    Copy-Item $ExampleFile $EnvFile
}

$EnvContent = Get-Content $EnvFile -Raw
if ($EnvContent -match "(?m)^ZALO_API_TOKEN=\s*$") {
    $Bytes = New-Object byte[] 16
    [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($Bytes)
    $Token = ($Bytes | ForEach-Object { $_.ToString("x2") }) -join ""
    $EnvContent = $EnvContent -replace "(?m)^ZALO_API_TOKEN=\s*$", "ZALO_API_TOKEN=$Token"
    Set-Content -Path $EnvFile -Value $EnvContent -NoNewline
    Write-Host "[Auto] Generated ZALO_API_TOKEN in .env" -ForegroundColor Green
} else {
    if ($EnvContent -match "(?m)^ZALO_API_TOKEN=(.+)$") {
        $Token = $Matches[1].Trim()
    }
}

# Load .env into current process
Get-Content $EnvFile | ForEach-Object {
    if ($_ -match "^\s*([^#][^=]+)=(.*)$") {
        [Environment]::SetEnvironmentVariable($Matches[1].Trim(), $Matches[2].Trim(), "Process")
    }
}

$Port = if ($env:ZALO_DAEMON_PORT) { $env:ZALO_DAEMON_PORT } else { "3456" }
$HostAddr = if ($env:ZALO_DAEMON_HOST) { $env:ZALO_DAEMON_HOST } else { "127.0.0.1" }

# 2. Build if dist/daemon.js does not exist
if (-not (Test-Path (Join-Path $RepoRoot "dist\daemon.js"))) {
    Write-Host "[Auto] Building TypeScript..." -ForegroundColor Cyan
    npm run build
}

# 3. Check cloudflared (PATH or local bin/cloudflared.exe)
$LocalBinDir = Join-Path $RepoRoot "bin"
$LocalCfExe = Join-Path $LocalBinDir "cloudflared.exe"
$Cf = Get-Command cloudflared -ErrorAction SilentlyContinue
$CfPath = if ($Cf) { $Cf.Source } elseif (Test-Path $LocalCfExe) { $LocalCfExe } else { $null }

if (-not $CfPath) {
    Write-Host "[Auto] Downloading cloudflared.exe directly from GitHub..." -ForegroundColor Yellow
    New-Item -ItemType Directory -Path $LocalBinDir -Force | Out-Null
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    $DownloadUrl = "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe"
    Invoke-WebRequest -Uri $DownloadUrl -OutFile $LocalCfExe -UseBasicParsing
    $CfPath = $LocalCfExe
    Write-Host "[Auto] Downloaded to $LocalCfExe" -ForegroundColor Green
}

# 4. Start Zalo Daemon in background
Write-Host "[Auto] Starting Zalo Listener Daemon on http://${HostAddr}:${Port}..." -ForegroundColor Cyan
$DaemonProc = Start-Process -FilePath "node" -ArgumentList "dist/daemon.js" -WorkingDirectory $RepoRoot -PassThru -NoNewWindow

try {
    # 5. Start cloudflared tunnel and capture public URL
    Write-Host "[Auto] Starting Cloudflare Tunnel..." -ForegroundColor Cyan
    $TunnelUrl = $null
    $CfLog = Join-Path $RepoRoot "cloudflared.log"
    if (Test-Path $CfLog) { Remove-Item $CfLog -Force -ErrorAction SilentlyContinue }
    $CfProc = Start-Process -FilePath $CfPath -ArgumentList "tunnel --url http://${HostAddr}:${Port} --logfile `"$CfLog`"" -PassThru -NoNewWindow

    $Printed = $false
    while (-not $CfProc.HasExited) {
        if (-not $Printed -and (Test-Path $CfLog)) {
            $logText = Get-Content $CfLog -Raw -ErrorAction SilentlyContinue
            if ($logText -match "(https://[a-zA-Z0-9-]+\.trycloudflare\.com)") {
                $TunnelUrl = $Matches[1]
                $McpUrl = "$TunnelUrl/mcp"
                try { Set-Clipboard -Value $McpUrl } catch {}
                Write-Host ""
                Write-Host "==========================================================" -ForegroundColor Green
                Write-Host " SAN SANG KET NOI META MUSE / CHATGPT:" -ForegroundColor Green
                Write-Host " MCP URL (da copy vao Clipboard): $McpUrl" -ForegroundColor Yellow
                Write-Host " Bearer Token (ZALO_API_TOKEN)  : $Token" -ForegroundColor Yellow
                Write-Host "==========================================================" -ForegroundColor Green
                Write-Host " Giu cua so nay mo! Nhan Ctrl+C de dung ca Daemon va Tunnel." -ForegroundColor DarkGray
                Write-Host ""
                $Printed = $true
            }
        }
        Start-Sleep -Milliseconds 500
    }
    if ($CfProc.HasExited) {
        Write-Host "[!] cloudflared exited with code $($CfProc.ExitCode)." -ForegroundColor Red
    }
} finally {
    if ($CfProc -and -not $CfProc.HasExited) {
        Stop-Process -Id $CfProc.Id -Force -ErrorAction SilentlyContinue
    }
    if ($DaemonProc -and -not $DaemonProc.HasExited) {
        Stop-Process -Id $DaemonProc.Id -Force -ErrorAction SilentlyContinue
    }
}
