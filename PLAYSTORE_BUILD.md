# Dateify — Play Store release build

## One-time setup

1. **Android SDK** (command-line, no Android Studio required):

   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts/setup-android-sdk.ps1
   ```

2. **Release signing keystore** (one time; back up the `.jks` and passwords):

   ```powershell
   keytool -genkey -v -keystore android/dateify-release.jks -keyalg RSA -keysize 2048 -validity 10000 -alias dateify
   copy android\keystore.properties.example android\keystore.properties
   ```

   Fill in `android/keystore.properties` with your keystore path and passwords. **Never commit** the `.jks` or `keystore.properties` files.

## Build artifacts

| Command | Output |
|---------|--------|
| `npm run android:build:debug` | `android/app/build/outputs/apk/debug/app-debug.apk` |
| `npm run android:build:release` | `android/app/build/outputs/bundle/release/app-release.aab` (upload to Play Console) |
| | `android/app/build/outputs/apk/release/app-release.apk` (sideload / QA) |

**Play Console upload:** use the `.aab` file from `bundleRelease`.

### Production API URL

Release builds ship with **no baked-in API base** (offline mock auth/agent). Before a production release with a hosted backend:

```powershell
node scripts/build-android.mjs --api-base https://api.yourdateify.com
```

## Emulator test (full stack)

1. Start backend on the host:

   ```powershell
   cd "V2/Whatif_AutoDates (1)/backend"
   npm start
   ```

2. Build debug APK (API base defaults to `http://10.0.2.2:3000`):

   ```powershell
   npm run android:build:debug
   ```

3. Install on a running emulator:

   ```powershell
   $env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
   & "$env:ANDROID_HOME\platform-tools\adb.exe" install -r android\app\build\outputs\apk\debug\app-debug.apk
   ```

`10.0.2.2` is the emulator’s alias for your PC’s `localhost`.

## Play Store checklist

- [ ] Signed AAB (`app-release.aab`)
- [ ] Privacy policy URL
- [ ] App icon & screenshots (512×512 icon, phone screenshots)
- [ ] `versionCode` / `versionName` in `android/app/build.gradle`
- [ ] Hosted backend + `--api-base` for production
- [ ] Real OTP provider (Twilio/SendGrid) on server — dev OTP must not ship
