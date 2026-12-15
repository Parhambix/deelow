$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$runDir = Join-Path $root '.local-run'
foreach ($name in @('web', 'api')) {
    $pidFile = Join-Path $runDir "$name.pid"
    if (-not (Test-Path $pidFile)) { continue }
    $processId = [int](Get-Content -Raw $pidFile)
    $process = Get-CimInstance Win32_Process -Filter "ProcessId=$processId" -ErrorAction SilentlyContinue
    if ($process -and (($name -eq 'api' -and $process.CommandLine -match 'uvicorn app\.main:app') -or ($name -eq 'web' -and $process.CommandLine -match 'vite\\bin\\vite\.js|npm-cli|npm run dev'))) {
        & taskkill.exe /PID $processId /T /F | Out-Null
    }
    Remove-Item -LiteralPath $pidFile -Force
}
Write-Output 'Deelow local processes stopped.'
