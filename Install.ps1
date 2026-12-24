[CmdletBinding()]
param([switch]$CheckOnly, [switch]$WithOmo)
$ErrorActionPreference = 'Stop'
Push-Location $PSScriptRoot
try {
    if (-not (Get-Command node -ErrorAction SilentlyContinue) -or [int](& node -p 'process.versions.node.split(".")[0]') -lt 24) {
        throw 'Install Node.js 24 LTS or newer with npm, then reopen PowerShell.'
    }
    if (-not (Get-Command git -ErrorAction SilentlyContinue)) { throw 'Install Git for Windows and reopen PowerShell.' }
    & node src/ai.mjs --workflow
    if ($LASTEXITCODE) { throw 'Missing workflow files.' }
    if ($CheckOnly) { return }
    if ($env:OS -ne 'Windows_NT') { throw 'Use Install.ps1 on Windows.' }
    if (-not (Get-Command codex.exe -ErrorAction SilentlyContinue) -and -not (Get-Command codex.cmd -ErrorAction SilentlyContinue)) {
        Push-Location extras/windows
        try { & npm.cmd ci --ignore-scripts --no-audit --no-fund } finally { Pop-Location }
        if ($LASTEXITCODE) { throw 'Failed to install Codex.' }
    }
    if ($WithOmo) {
        & npm.cmd ci --ignore-scripts --no-audit --no-fund
        if ($LASTEXITCODE) { throw 'Optional OMO setup failed.' }
        & node node_modules/omo-ai/bin/senpi-patch.mjs
        if ($LASTEXITCODE) { throw 'Optional OMO patch failed.' }
    }
    & node src/ai.mjs doctor
    if ($LASTEXITCODE) { throw 'The selected CLI is unavailable.' }
    $bin = Join-Path $PSScriptRoot 'bin'
    $userPath = [Environment]::GetEnvironmentVariable('Path','User')
    if (($userPath -split ';') -notcontains $bin) {
        [Environment]::SetEnvironmentVariable('Path',("$userPath;$bin").Trim(';'),'User')
    }
    $env:Path = "$bin;$env:Path"
    & node src/ai.mjs engines
    Write-Host 'Ready. Keep this folder in place. Run ai login for first-time Codex sign-in, then ai in your project.'
} finally { Pop-Location }
