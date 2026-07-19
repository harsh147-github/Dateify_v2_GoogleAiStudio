# Opens Dateify.apk in Explorer (selected) for Nearby Share / Samsung Quick Share.
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$apk = Join-Path $root 'dist\android\Dateify.apk'

if (-not (Test-Path $apk)) {
  Write-Host 'Building APK first...'
  Push-Location $root
  npm run android:apk
  Pop-Location
}

if (-not (Test-Path $apk)) {
  throw "APK not found: $apk"
}

# Select the file in Explorer — then right-click Share or use the Share icon.
explorer.exe "/select,$apk"

Write-Host ''
Write-Host '=== Share to your Samsung phone ==='
Write-Host ''
Write-Host 'On this PC (one-time):'
Write-Host '  Settings -> System -> Nearby sharing -> ON (Everyone nearby)'
Write-Host ''
Write-Host 'On Samsung:'
Write-Host '  Quick settings -> Quick Share -> ON'
Write-Host '  (or Settings -> Connected devices -> Quick Share)'
Write-Host ''
Write-Host 'In the Explorer window that just opened:'
Write-Host '  1. Right-click Dateify.apk'
Write-Host '  2. Share (or click Share in the toolbar)'
Write-Host '  3. Pick your phone from the list'
Write-Host '  4. Accept on the phone -> open the file -> Install'
Write-Host ''
Write-Host "File: $apk"
Write-Host ''
Write-Host 'No Nearby Share? Use Wi-Fi instead: npm run android:serve'
Write-Host '  then open http://YOUR_PC_IP:8765/ on the phone browser.'
