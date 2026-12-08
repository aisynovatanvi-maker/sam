# SAM backup script (database + uploads + config)
# Usage: powershell -ExecutionPolicy Bypass -File scripts\backup.ps1
param(
  [string]$BackupRoot = "backups",
  [string]$DbName = "sam_dev",
  [string]$DbUser = "sam_dev",
  [string]$DbPassword = "",
  [string]$DbHost = "127.0.0.1",
  [int]$DbPort = 3306
)

$timestamp = Get-Date -Format "yyyyMMdd_HHmmss"
$backupDir = Join-Path $BackupRoot "sam_$timestamp"
New-Item -ItemType Directory -Force -Path $backupDir | Out-Null

# Database dump (requires mysqldump on PATH)
$dumpFile = Join-Path $backupDir "database.sql"
$mysqldump = "C:\xampp\mysql\bin\mysqldump.exe"
if (-not (Test-Path $mysqldump)) { $mysqldump = "mysqldump" }

$pwArg = if ($DbPassword) { "-p$DbPassword" } else { "-p" }
& $mysqldump -h $DbHost -P $DbPort -u $DbUser $pwArg $DbName --single-transaction --routines --triggers 2>$null | Out-File -FilePath $dumpFile -Encoding utf8
if ($LASTEXITCODE -ne 0) { Write-Warning "mysqldump failed; ensure mysqldump is available and credentials are provided." }

# Uploads
$uploads = "apps\api\uploads"
if (Test-Path $uploads) {
  Copy-Item -Path $uploads -Destination (Join-Path $backupDir "uploads") -Recurse -Force
}

# Config (non-secret template only)
if (Test-Path ".env.example") { Copy-Item ".env.example" (Join-Path $backupDir ".env.example") -Force }

Write-Output "Backup created at $backupDir"
