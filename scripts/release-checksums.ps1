<#
.SYNOPSIS
  Writes SHA256SUMS.txt for the current release artifacts (Sprint 5 signing decision).

.DESCRIPTION
  v1 ships UNSIGNED (no code-signing certificate yet -- see docs/ROADMAP.md Sprint 5).
  Checksums are the integrity story until/unless signing is purchased: publish the
  SHA256SUMS.txt contents alongside any download so users can verify with
  Get-FileHash. Each line also records size and Authenticode status honestly.

.EXAMPLE
  powershell -File scripts/release-checksums.ps1
#>
[CmdletBinding()]
param(
  [string]$ReleaseDir = "src-tauri\target\release",
  [string]$OutFile = "src-tauri\target\release\SHA256SUMS.txt"
)

$ErrorActionPreference = "Stop"

$artifacts = @()
$portable = Join-Path $ReleaseDir "utility-hub.exe"
if (Test-Path -LiteralPath $portable) { $artifacts += Get-Item -LiteralPath $portable }
$nsisDir = Join-Path $ReleaseDir "bundle\nsis"
if (Test-Path -LiteralPath $nsisDir) { $artifacts += Get-ChildItem -LiteralPath $nsisDir -Filter "*.exe" }
$msiDir = Join-Path $ReleaseDir "bundle\msi"
if (Test-Path -LiteralPath $msiDir) { $artifacts += Get-ChildItem -LiteralPath $msiDir -Filter "*.msi" }

if ($artifacts.Count -eq 0) {
  throw "No artifacts found under $ReleaseDir -- run 'npm run tauri build' first."
}

$lines = @()
$lines += "# Utility Hub release checksums -- generated $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')"
$lines += "# Verify a download with:  Get-FileHash <file> -Algorithm SHA256"
foreach ($file in $artifacts) {
  $hash = (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
  $sig = (Get-AuthenticodeSignature -LiteralPath $file.FullName).Status
  $line = "{0}  {1}  ({2:N2} MiB, signature: {3})" -f $hash, $file.Name, ($file.Length / 1MB), $sig
  $lines += $line
  Write-Output $line
}

$outFull = if ([System.IO.Path]::IsPathRooted($OutFile)) { $OutFile } else { Join-Path (Get-Location) $OutFile }
$lines | Set-Content -LiteralPath $outFull -Encoding UTF8
Write-Output "Wrote $outFull"
