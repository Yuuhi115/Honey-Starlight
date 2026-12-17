param(
    [ValidateSet("start", "stop", "restart", "status")]
    [string]$Action = "status"
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
$FrontendDir = Join-Path $RepoRoot "frontend"
$LogDir = Join-Path $RepoRoot "scripts"

$Services = @(
    @{ Name = "Player"; Port = 1420; Script = "dev:player"; Url = "http://localhost:1420"; Log = (Join-Path $LogDir "player-dev.log") },
    @{ Name = "Admin";  Port = 1421; Script = "dev:admin";  Url = "http://localhost:1421"; Log = (Join-Path $LogDir "admin-dev.log") }
)

function Get-PortPids {
    param([int]$Port)
    $conns = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
    if (-not $conns) { return @() }
    return @($conns | Select-Object -ExpandProperty OwningProcess -Unique)
}

function Show-Status {
    Write-Host ""
    Write-Host "=== Honey & Starlight Frontend Services ===" -ForegroundColor Cyan
    foreach ($svc in $Services) {
        $pids = Get-PortPids -Port $svc.Port
        if ($pids.Count -gt 0) {
            Write-Host ("  [RUNNING] {0,-6} | Port {1} | PID {2} | {3}" -f $svc.Name, $svc.Port, ($pids -join ","), $svc.Url) -ForegroundColor Green
        } else {
            Write-Host ("  [STOPPED] {0,-6} | Port {1} | {2}" -f $svc.Name, $svc.Port, $svc.Url) -ForegroundColor Yellow
        }
    }
    Write-Host ""
}

function Start-Services {
    foreach ($svc in $Services) {
        $pids = Get-PortPids -Port $svc.Port
        if ($pids.Count -gt 0) {
            Write-Host "[SKIP] $($svc.Name) is already running on port $($svc.Port) (PID: $($pids -join ','))" -ForegroundColor Yellow
            continue
        }
        Write-Host "[START] Starting $($svc.Name) on port $($svc.Port)..." -ForegroundColor Cyan
        $cmdLine = "/c npm run $($svc.Script) > `"$($svc.Log)`" 2>&1"
        Start-Process -FilePath "cmd.exe" -ArgumentList $cmdLine -WorkingDirectory $FrontendDir -WindowStyle Hidden | Out-Null

        $ready = $false
        for ($i = 0; $i -lt 20; $i++) {
            Start-Sleep -Milliseconds 500
            if ((Get-PortPids -Port $svc.Port).Count -gt 0) {
                $ready = $true
                break
            }
        }
        if ($ready) {
            Write-Host "[OK] $($svc.Name) ready -> $($svc.Url)" -ForegroundColor Green
        } else {
            Write-Host "[WARN] $($svc.Name) did not open port $($svc.Port) within 10s. Check log: $($svc.Log)" -ForegroundColor Red
        }
    }
    Show-Status
}

function Stop-Services {
    foreach ($svc in $Services) {
        $pids = Get-PortPids -Port $svc.Port
        if ($pids.Count -eq 0) {
            Write-Host "[INFO] $($svc.Name) (port $($svc.Port)) is not running." -ForegroundColor DarkGray
            continue
        }
        foreach ($procId in $pids) {
            Write-Host "[STOP] Stopping $($svc.Name) on port $($svc.Port) (PID: $procId)..." -ForegroundColor Cyan
            & taskkill /PID $procId /T /F | Out-Null
        }
    }
    Start-Sleep -Milliseconds 500
    Show-Status
}

switch ($Action) {
    "start"   { Start-Services }
    "stop"    { Stop-Services }
    "restart" { Stop-Services; Start-Services }
    "status"  { Show-Status }
}
