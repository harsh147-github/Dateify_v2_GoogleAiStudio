# Install debug APK on a running Android emulator (API server on host :3000).
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$adb = Join-Path $env:LOCALAPPDATA 'Android\Sdk\platform-tools\adb.exe'
$apk = Join-Path $root 'android\app\build\outputs\apk\debug\app-debug.apk'

if (-not (Test-Path $adb)) {
  throw 'adb not found. Run scripts/setup-android-sdk.ps1 first.'
}

if (-not (Test-Path $apk)) {
  Write-Host 'Debug APK missing - building...'
  Push-Location $root
  node scripts/build-android.mjs --debug
  Pop-Location
}

Write-Host 'Waiting for emulator...'
& $adb wait-for-device
for ($i = 0; $i -lt 90; $i++) {
  $boot = & $adb shell getprop sys.boot_completed 2>$null
  if ($boot -match '1') { break }
  Start-Sleep -Seconds 2
}

Write-Host ('Installing ' + $apk)
& $adb install -r $apk
& $adb shell am start -n com.dateify.app/.MainActivity
Write-Host 'Done. Start backend: cd V2/Whatif_AutoDates (1)/backend && npm start'
