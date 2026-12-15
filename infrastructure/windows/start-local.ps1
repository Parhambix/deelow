$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$runDir = Join-Path $root '.local-run'
$backendDir = Join-Path $root 'backend'
$frontendDir = Join-Path $root 'frontend'
$python = Join-Path $backendDir '.venv\Scripts\python.exe'
$pgbin = 'C:\Program Files\PostgreSQL\18\bin'
$pgdata = Join-Path $runDir 'pgdata'
$dbPort = 15432

if (-not (Test-Path $python)) { throw 'Backend virtual environment is missing. Create backend\.venv and install backend dependencies first.' }
if (-not (Test-Path (Join-Path $frontendDir 'node_modules'))) { throw 'Frontend dependencies are missing. Run npm install in frontend first.' }
if (-not (Test-Path (Join-Path $backendDir '.env'))) { throw 'backend\.env is missing. Configure it from .env.example first.' }
New-Item -ItemType Directory -Path $runDir -Force | Out-Null

# Use one durable local PostgreSQL cluster for every local launch. Never run initdb,
# dropdb, or recreate the database here: a missing cluster/database is an error.
if (-not (Test-Path (Join-Path $pgdata 'global\pg_control'))) {
    throw "Persistent PostgreSQL data is missing at '$pgdata'. Refusing to create a fresh database."
}
$pgctl = Join-Path $pgbin 'pg_ctl.exe'
$pgIsReady = Join-Path $pgbin 'pg_isready.exe'
$psql = Join-Path $pgbin 'psql.exe'
if (-not (Test-Path $pgctl) -or -not (Test-Path $pgIsReady) -or -not (Test-Path $psql)) {
    throw "PostgreSQL 18 tools were not found in '$pgbin'."
}
& $pgctl status -D $pgdata *> $null
$pgRunning = $LASTEXITCODE -eq 0
$portListeners = @(Get-NetTCPConnection -State Listen -LocalPort $dbPort -ErrorAction SilentlyContinue)
$activePortListeners = @($portListeners | Where-Object { Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue })
if ($activePortListeners.Count -gt 0 -and -not $pgRunning) {
    throw "Port $dbPort already has a listener, but PostgreSQL does not recognize '$pgdata' as its running cluster. Refusing to start a second server or risk the existing data."
}
& $pgIsReady -h 127.0.0.1 -p $dbPort *> $null
$portReady = $LASTEXITCODE -eq 0
if ($portReady -and -not $pgRunning) {
    throw "Port $dbPort is occupied by a PostgreSQL server that does not use this project's persistent data directory. Refusing to connect to it."
}
if (-not $pgRunning) {
    & $pgctl start -D $pgdata -o "-h 127.0.0.1 -p $dbPort" -l (Join-Path $runDir 'postgres.log') -w -t 20
    if ($LASTEXITCODE -ne 0) { throw 'PostgreSQL did not start from the existing data directory. No database was created or replaced.' }
}
& $psql -h 127.0.0.1 -p $dbPort -U postgres -d deelow -v ON_ERROR_STOP=1 -c 'SELECT 1' *> $null
if ($LASTEXITCODE -ne 0) { throw 'The persistent PostgreSQL cluster is running, but its deelow database is unavailable. Refusing to start the API against a different database.' }

try { Invoke-WebRequest -UseBasicParsing 'http://127.0.0.1:8000/api/v1/health/live' -TimeoutSec 2 | Out-Null; $apiIsUp = $true } catch { $apiIsUp = $false }
if (-not $apiIsUp) {
    $previousDatabaseUrl = $env:DATABASE_URL
    $env:DATABASE_URL = "postgresql+asyncpg://postgres@127.0.0.1:$dbPort/deelow"
    try { $api = Start-Process -FilePath $python -ArgumentList @('-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', '8000') -WorkingDirectory $backendDir -WindowStyle Hidden -RedirectStandardOutput (Join-Path $runDir 'api.stdout.log') -RedirectStandardError (Join-Path $runDir 'api.stderr.log') -PassThru }
    finally { $env:DATABASE_URL = $previousDatabaseUrl }
    Set-Content -Path (Join-Path $runDir 'api.pid') -Value $api.Id -Encoding ascii
}

try { Invoke-WebRequest -UseBasicParsing 'http://127.0.0.1:4173/admin' -TimeoutSec 2 | Out-Null; $webIsUp = $true } catch { $webIsUp = $false }
if (-not $webIsUp) {
    $node = (Get-Command node.exe -ErrorAction Stop).Source
    $vite = Join-Path $frontendDir 'node_modules\vite\bin\vite.js'
    $web = Start-Process -FilePath $node -ArgumentList @($vite, '--host', '127.0.0.1', '--port', '4173') -WorkingDirectory $frontendDir -WindowStyle Hidden -RedirectStandardOutput (Join-Path $runDir 'web.stdout.log') -RedirectStandardError (Join-Path $runDir 'web.stderr.log') -PassThru
    Set-Content -Path (Join-Path $runDir 'web.pid') -Value $web.Id -Encoding ascii
}

Write-Output 'Deelow is starting locally.'
Write-Output 'App:   http://localhost:4173/app/events'
Write-Output 'Admin: http://localhost:4173/admin'
Write-Output 'API:   http://localhost:8000/docs'
