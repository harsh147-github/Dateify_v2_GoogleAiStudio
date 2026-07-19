# Installs a minimal Android SDK (command-line only) sufficient to build the
# Dateify debug APK: platform-tools, platforms;android-36, build-tools;36.0.0.
# Idempotent — re-running skips work already done.
$ErrorActionPreference = 'Stop'

$Sdk    = Join-Path $env:LOCALAPPDATA 'Android\Sdk'
$Clt    = Join-Path $Sdk 'cmdline-tools'
$Latest = Join-Path $Clt 'latest'
New-Item -ItemType Directory -Force -Path $Sdk | Out-Null

$mgr = Join-Path $Latest 'bin\sdkmanager.bat'
if (-not (Test-Path $mgr)) {
  $tmp = Join-Path $env:TEMP ('clt_' + [guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Force -Path $tmp | Out-Null
  $zip = Join-Path $tmp 'clt.zip'
  Write-Host '== downloading cmdline-tools =='
  curl.exe -L --fail -o $zip 'https://dl.google.com/android/repository/commandlinetools-win-11076708_latest.zip'
  Write-Host '== extracting =='
  Expand-Archive -Path $zip -DestinationPath $tmp -Force
  New-Item -ItemType Directory -Force -Path $Latest | Out-Null
  Copy-Item -Path (Join-Path $tmp 'cmdline-tools\*') -Destination $Latest -Recurse -Force
  Remove-Item -Recurse -Force $tmp
}

Write-Host '== accepting licenses =='
$y = ("y`r`n" * 60)
$y | & $mgr "--sdk_root=$Sdk" --licenses

Write-Host '== installing platform-tools, platforms;android-36, build-tools;36.0.0 =='
& $mgr "--sdk_root=$Sdk" "platform-tools" "platforms;android-36" "build-tools;36.0.0"

Write-Host ("SDK_ROOT=" + $Sdk)
Write-Host 'SDK_INSTALL_DONE'
