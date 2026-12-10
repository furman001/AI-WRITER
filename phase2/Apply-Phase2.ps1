<#
  Copies the Phase 2 files over your existing AI Writer project.
  It only adds or replaces the files in this package. It never deletes anything and never
  touches your .env files, node_modules or .venv.

  Usage (PowerShell), from the folder that contains this script:
    .\Apply-Phase2.ps1 -Project "C:\Users\QC\Documents\AI WRITER\ai-writer"
#>
param(
  [Parameter(Mandatory = $true)]
  [string]$Project
)

$ErrorActionPreference = 'Stop'
$source = Join-Path $PSScriptRoot 'ai-writer'

if (-not (Test-Path (Join-Path $Project 'docker-compose.yml'))) {
  throw "'$Project' does not look like the ai-writer project folder (docker-compose.yml not found)."
}

robocopy $source $Project /E /NFL /NDL /NJH /NJS /NP
if ($LASTEXITCODE -ge 8) { throw "Copy failed (robocopy exit code $LASTEXITCODE)." }

Write-Host "Done. Phase 2 files copied to $Project" -ForegroundColor Green
Write-Host "Next: follow the 'Phase 2 steps' you were given (update .env files, uv sync, pnpm install, migrate)."
exit 0
