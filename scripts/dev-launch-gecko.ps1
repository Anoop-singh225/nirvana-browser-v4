# Nirvana Browser v4.0 — Gecko Developer Edition Launcher
# Note: Only run after installing Firefox Developer Edition (~70 MB) when on Wi-Fi.
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot

Write-Output "[Nirvana] Building Gecko target..."
node (Join-Path $Root "scripts\build-targets.js")
if ($LASTEXITCODE -ne 0) {
    Write-Error "Build failed."
    exit 1
}

$FfCandidates = @(
    "C:\Program Files\Firefox Developer Edition\firefox.exe",
    "C:\Program Files\Mozilla Firefox\firefox.exe"
)
$FfExe = $null
foreach ($c in $FfCandidates) {
    if (Test-Path $c) {
        $FfExe = $c
        break
    }
}

if (-not $FfExe) {
    Write-Output "Gecko runtime not installed yet (0 MB used so far)."
    Write-Output "When you have Wi-Fi, install Firefox Developer Edition (~70 MB) and re-run this script."
    exit 0
}

$ProfileDir = Join-Path $Root "profiles\nirvana-dev"
$ChromeDir = Join-Path $ProfileDir "chrome"
New-Item -ItemType Directory -Force -Path $ChromeDir | Out-Null
Copy-Item -Force (Join-Path $Root "gecko-config\prefs\user.js") (Join-Path $ProfileDir "user.js")
Copy-Item -Force (Join-Path $Root "gecko-config\chrome\userChrome.css") (Join-Path $ChromeDir "userChrome.css")

$ExtManifest = Join-Path $Root "dist\gecko\manifest.json"
Write-Output "[Nirvana] Profile seeded at $ProfileDir"
Write-Output "[Nirvana] Load extension via about:debugging#/runtime/this-firefox -> Load Temporary Add-on -> $ExtManifest"
Start-Process -FilePath $FfExe -ArgumentList @("-no-remote", "-profile", "`"$ProfileDir`"")
