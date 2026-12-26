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

# 3. Check cloudflared
$Cf = Get-Command cloudflared -ErrorAction SilentlyContinue
if (-not $Cf) {
    Write-Host "[Auto] cloudflared not found. Installing via winget..." -ForegroundColor Yellow
    winget install --id Cloudflare.cloudflared --accept-source-agreements --accept-package-agreements
    $Cf = Get-Command cloudflared -ErrorAction SilentlyContinue
    if (-not $Cf) {
        Write-Host "[!] Please restart PowerShell so 'cloudflared' is in PATH, then run again." -ForegroundColor Red
        exit 1
    }
}

# 4. Start Zalo Daemon in background
Write-Host "[Auto] Starting Zalo Listener Daemon on http://${HostAddr}:${Port}..." -ForegroundColor Cyan
$DaemonProc = Start-Process -FilePath "node" -ArgumentList "dist/daemon.js" -WorkingDirectory $RepoRoot -PassThru -NoNewWindow

try {
    # 5. Start cloudflared tunnel and capture public URL
    Write-Host "[Auto] Starting Cloudflare Tunnel..." -ForegroundColor Cyan
    $TunnelUrl = $null
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $Cf.Source
    $psi.Arguments = "tunnel --url http://${HostAddr}:${Port}"
    $psi.RedirectStandardError = $true
    $psi.RedirectStandardOutput = $true
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true

    $CfProc = [System.Diagnostics.Process]::Start($psi)

    while (-not $CfProc.HasExited) {
        $line = $CfProc.StandardError.ReadLine()
        if ($null -eq $line) { break }
        if (-not $TunnelUrl -and $line -match "(https://[a-zA-Z0-9-]+\.trycloudflare\.com)") {
            $TunnelUrl = $Matches[1]
            $McpUrl = "$TunnelUrl/mcp"
            try { Set-Clipboard -Value $McpUrl } catch {}
            Write-Host ""
            Write-Host "==========================================================" -ForegroundColor Green
            Write-Host " SAN SANG KET NOI META MUSE / CHATGPT:" -ForegroundColor Green
            Write-Host " MCP URL (da copy vao Clipboard): $McpUrl" -ForegroundColor Yellow
            Write-Host " Bearer Token (ZALO_API_TOKEN)  : $Token" -ForegroundColor Yellow
            Write-Host "==========================================================" -ForegroundColor Green
            Write-Host " Nhan Ctrl+C de dung ca Daemon va Tunnel." -ForegroundColor DarkGray
            Write-Host ""
        }
    }
} finally {
    if ($CfProc -and -not $CfProc.HasExited) {
        Stop-Process -Id $CfProc.Id -Force -ErrorAction SilentlyContinue
    }
    if ($DaemonProc -and -not $DaemonProc.HasExited) {
        Stop-Process -Id $DaemonProc.Id -Force -ErrorAction SilentlyContinue
    }
}
