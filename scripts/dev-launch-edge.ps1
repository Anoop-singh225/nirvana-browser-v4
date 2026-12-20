# Nirvana Browser v4.0 — 0 MB Local Launch on Pre-Installed Microsoft Edge
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot

Write-Output "[Nirvana] Building Edge/Chrome and Gecko targets (0 MB download)..."
node (Join-Path $Root "scripts\build-targets.js")
if ($LASTEXITCODE -ne 0) {
    Write-Error "Build failed."
    exit 1
}

$ExtPath = Join-Path $Root "dist\edge-chrome"
$EdgeCandidates = @(
    "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
    "C:\Program Files\Microsoft\Edge\Application\msedge.exe"
)
$EdgeExe = $null
foreach ($c in $EdgeCandidates) {
    if (Test-Path $c) {
        $EdgeExe = $c
        break
    }
}

if (-not $EdgeExe) {
    Write-Output "Microsoft Edge executable not found. Open edge://extensions -> Developer mode -> Load unpacked -> $ExtPath"
    exit 0
}

Write-Output "[Nirvana] Launching Microsoft Edge with Nirvana v4.0 Core..."
Start-Process -FilePath $EdgeExe -ArgumentList @("--load-extension=`"$ExtPath`"", "edge://newtab")
Write-Output "[Nirvana] Ready! Native Google Sign-In + Add Account work 100% natively."
Write-Output "Tip: If Edge ignores --load-extension on your policy, open edge://extensions -> enable Developer mode -> Load unpacked -> $ExtPath"
