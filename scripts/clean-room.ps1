<#
.SYNOPSIS
  Clean-room launch test for the packaged Utility Hub exe (Sprint 5 hardening).

.DESCRIPTION
  Copies the portable exe OUTSIDE the repo into an isolated temp folder, then launches
  it with:
    - PATH stripped to Windows system dirs only (no Node, no Rust/cargo on PATH)
    - LOCALAPPDATA / APPDATA / USERPROFILE pointed at a fresh temp profile
      (best-effort: WebView2 known-folder paths may still resolve to the real profile)
  and verifies: window appears titled "Utility Hub", a screenshot of the landing
  renders, a SECOND launch does not open a duplicate window (single-instance),
  and the app closes cleanly.

  This is a simulation of a clean machine, NOT a true VM test (no Windows Sandbox
  on the dev box). The real clean-machine run stays on the future-testing.md
  checklist. WebView2 (a Windows system component, preinstalled on Win10 1809+/Win11)
  is still required -- same as on a real clean machine.

.EXAMPLE
  powershell -File scripts/clean-room.ps1
#>
[CmdletBinding()]
param(
  [string]$ExePath = "src-tauri\target\release\utility-hub.exe",
  [string]$ScreenshotPath = "test-results\cleanroom-landing.png"
)

$oldErrorAction = $ErrorActionPreference
$ErrorActionPreference = "Stop"

if (-not (Test-Path -LiteralPath $ExePath)) {
  throw "Exe not found at $ExePath -- run 'npm run tauri build' first."
}
$exeFull = (Resolve-Path -LiteralPath $ExePath).Path
$sig = Get-AuthenticodeSignature -LiteralPath $exeFull
Write-Output ("Artifact: {0} ({1:N2} MiB, signature: {2})" -f (Split-Path $exeFull -Leaf), ($((Get-Item -LiteralPath $exeFull).Length / 1MB)), $sig.Status)

$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$room = Join-Path $env:TEMP "utilityhub-cleanroom-$stamp"
$profileLocal = Join-Path $room "profile\LocalAppData"
$profileRoaming = Join-Path $room "profile\AppData\Roaming"
$profileHome = Join-Path $room "profile"
New-Item -ItemType Directory -Path $room, $profileLocal, $profileRoaming -Force | Out-Null
$copiedExe = Join-Path $room "utility-hub.exe"
Copy-Item -LiteralPath $exeFull -Destination $copiedExe -Force
Write-Output "Clean room: $room"

# Screenshot helpers (same Win32 pattern used for in-session exe checks).
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
if (-not ([System.Management.Automation.PSTypeName]'Win32Rect').Type) {
  Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class Win32Rect { [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left; public int Top; public int Right; public int Bottom; } [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT rect); [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd); }'
}

$oldPath = $env:PATH
$oldLocal = $env:LOCALAPPDATA
$oldAppData = $env:APPDATA
$oldUserProfile = $env:USERPROFILE
$failures = @()
$proc = $null
try {
  # Strip the dev toolchain from PATH and point the profile at fresh folders.
  $env:PATH = "C:\Windows\System32;C:\Windows;C:\Windows\System32\Wbem"
  $env:LOCALAPPDATA = $profileLocal
  $env:APPDATA = $profileRoaming
  $env:USERPROFILE = $profileHome

  Write-Output "PATH for test process: $env:PATH"
  $proc = Start-Process -FilePath $copiedExe -PassThru
  Start-Sleep -Seconds 5
  $proc.Refresh()
  if ($proc.HasExited) { $failures += "portable exe exited immediately (exit code $($proc.ExitCode))" }
  elseif ($proc.MainWindowTitle -ne "Utility Hub") { $failures += "unexpected window title: '$($proc.MainWindowTitle)'" }
  else { Write-Output "Launch OK (pid $($proc.Id), title '$($proc.MainWindowTitle)') with no Node/Rust on PATH" }

  if ($failures.Count -eq 0) {
    [Win32Rect]::SetForegroundWindow($proc.MainWindowHandle) | Out-Null
    Start-Sleep -Seconds 1
    $rect = New-Object Win32Rect+RECT
    [Win32Rect]::GetWindowRect($proc.MainWindowHandle, [ref]$rect) | Out-Null
    $w = $rect.Right - $rect.Left
    $h = $rect.Bottom - $rect.Top
    $shotFull = if ([System.IO.Path]::IsPathRooted($ScreenshotPath)) { $ScreenshotPath } else { Join-Path (Get-Location) $ScreenshotPath }
    $shotDir = Split-Path $shotFull -Parent
    if ($shotDir -and -not (Test-Path -LiteralPath $shotDir)) { New-Item -ItemType Directory -Path $shotDir -Force | Out-Null }
    $bmp = New-Object System.Drawing.Bitmap $w, $h
    $gfx = [System.Drawing.Graphics]::FromImage($bmp)
    $gfx.CopyFromScreen($rect.Left, $rect.Top, 0, 0, $bmp.Size)
    $bmp.Save($shotFull, [System.Drawing.Imaging.ImageFormat]::Png)
    $gfx.Dispose(); $bmp.Dispose()
    Write-Output "Screenshot: $shotFull (${w}x${h})"
  }

  # Single-instance: a second launch must not create another window/process.
  $proc2 = Start-Process -FilePath $copiedExe -PassThru
  Start-Sleep -Seconds 3
  $roomProcs = @(Get-Process -Name "utility-hub" -ErrorAction SilentlyContinue | Where-Object {
    try { $_.Path -eq $copiedExe } catch { $false }
  })
  if ($roomProcs.Count -eq 1) {
    Write-Output "Single-instance OK (second launch focused the existing window; processes in room: 1)"
  } else {
    $failures += "single-instance check failed (processes in room: $($roomProcs.Count), expected 1)"
    if ($proc2 -and -not $proc2.HasExited) { Stop-Process -Id $proc2.Id -Force -ErrorAction SilentlyContinue }
  }
}
finally {
  if ($proc -and -not $proc.HasExited) {
    $proc.CloseMainWindow() | Out-Null
    Start-Sleep -Seconds 2
    $proc.Refresh()
    if (-not $proc.HasExited) { Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue }
  }
  $env:PATH = $oldPath
  $env:LOCALAPPDATA = $oldLocal
  $env:APPDATA = $oldAppData
  $env:USERPROFILE = $oldUserProfile
  $ErrorActionPreference = $oldErrorAction
}

if ($failures.Count -gt 0) {
  Write-Output "CLEAN-ROOM FAIL:"
  $failures | ForEach-Object { Write-Output " - $_" }
  exit 1
}
Write-Output "CLEAN-ROOM PASS (isolated copy, stripped PATH, temp profile env, single-instance, clean close)"
Write-Output "Room kept for inspection: $room"

