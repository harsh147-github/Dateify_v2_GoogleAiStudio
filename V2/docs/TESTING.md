# Dateify V2 — Testing guide

Use this during the **feedback & polish** phase before final release.

---

## Environments

| Environment | Frontend | Backend | Best for |
|-------------|----------|---------|----------|
| **Web local** | `http://localhost:3000` (served by Express) | Same origin `:3000` | Fast UI/copy iteration |
| **Web + Claude** | Same | Same + `ANTHROPIC_API_KEY` in `.env` | AI quality review |
| **Android debug** | Capacitor WebView | `http://10.0.2.2:3000` on host PC | Mobile UX, gestures, keyboard |
| **Android release** | Bundled `www/` | Baked `--api-base` or offline mocks | Store candidate / offline demo |

---

## Web test script (~15 min)

1. **Welcome** — GET STARTED navigates to connect.
2. **Connect** — enter phone or email → request code → verify OTP.  
   - Confirm `localStorage.dateify.session` has `token` + `user` after verify.  
   - Reload page: should stay logged in / not force re-auth awkwardly.
3. **Import** — upload or skip profile; CONTINUE should require import completed; SKIP FOR NOW should still work.
4. **Calibrate** — complete at least 6 turns; tone should feel coherent.
5. **Compile** — animation runs; lands on live or shows success path.
6. **Live café** — date loop runs; open Profiles sheet; Escape closes; no hidden focus traps.

### DevTools checks

```javascript
// In browser console on any screen:
JSON.parse(localStorage.getItem('dateify.session'))
localStorage.getItem('dateify.apiBase')  // empty on web = same-origin OK
window.DATEIFY_API_BASE
```

### API smoke (optional)

```powershell
cd "V2\Whatif_AutoDates (1)\backend"
npm run check
```

---

## Android emulator test script

**Prerequisites:** SDK installed (`scripts/setup-android-sdk.ps1`), AVD `Dateify_Pixel6` exists.

```powershell
# 1. Backend on host
cd "F:\Project-WhatIf\Dateify\V2\Whatif_AutoDates (1)\backend"
npm start

# 2. Emulator
& "$env:LOCALAPPDATA\Android\Sdk\emulator\emulator.exe" -avd Dateify_Pixel6

# 3. Build + install
cd F:\Project-WhatIf\Dateify
npm run android:build:debug
powershell -ExecutionPolicy Bypass -File scripts\install-emulator.ps1
```

Repeat the web test script on the emulator. Pay extra attention to:

- Soft keyboard covering OTP inputs
- Safe areas / status bar (dark theme)
- Back button behavior (Capacitor `singleTask`)
- Network errors if backend is stopped (mock fallback behavior)

### adb helpers

```powershell
$adb = "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe"
& $adb shell am start -n com.dateify.app/.MainActivity
& $adb logcat -d | Select-String -Pattern "chromium|Capacitor|Console" | Select-Object -Last 20
& $adb uninstall com.dateify.app   # clean install
```

---

## What to file as feedback

For each issue, capture:

1. **Platform** — web Chrome / Android emulator / physical device
2. **Screen** — connect, import, calibrate, compile, live
3. **Steps** — numbered reproduction
4. **Expected** vs **actual**
5. **Severity** — blocker / annoying / polish
6. **Screenshot** if visual

Log in [pending.md](../pending.md) → Feedback log table.

---

## Troubleshooting

| Symptom | Fix |
|---------|-----|
| `EADDRINUSE :3000` | `netstat -ano \| findstr :3000` then end the PID, or use another `PORT` in `.env` |
| Emulator can’t reach API | Backend on host; debug build uses `10.0.2.2:3000`; check Windows firewall |
| OTP always mock | Backend not running or wrong `DATEIFY_API_BASE` |
| Blank café background | Re-run `node scripts/gen-cafe-asset.mjs` then rebuild |
| Changes not in APK | Edit `webapp/` only → `npm run android:build:debug` (not `www/` directly) |
| `adb` not found | Run `scripts/setup-android-sdk.ps1` |
