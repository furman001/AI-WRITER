<#
  Copies this update over your AI Writer project (adds or replaces files only; never deletes
  anything and never touches your .env files).
  Usage, from this folder:
    .\Apply-Update.ps1 -Project "C:\Users\QC\Documents\AI WRITER\ai-writer"
#>
param([Parameter(Mandatory = $true)][string]$Project)
$ErrorActionPreference = 'Stop'
if (-not (Test-Path (Join-Path $Project 'docker-compose.yml'))) {
  throw "'$Project' does not look like the ai-writer project folder."
}
Copy-Item -Path (Join-Path $PSScriptRoot 'ai-writer\*') -Destination $Project -Recurse -Force
Write-Host "Done. Files copied to $Project" -ForegroundColor Green
