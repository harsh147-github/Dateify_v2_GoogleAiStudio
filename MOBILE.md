# Dateify — Mobile Build Guide (Capacitor)

This wraps the **vanilla HTML + JavaScript** web app in
`V2/Whatif_AutoDates (1)/webapp/` into native **Android** and **iOS** apps using
[Capacitor](https://capacitorjs.com). `scripts/build-android.mjs` syncs the webapp
into `www/`, bakes the backend URL into `mobile-env.js`, and runs `cap sync`. The
app is **self-contained**: the WebView loads the bundled `www/` from the device
(origin `https://localhost`) — it does NOT load a remote URL — and calls the
cloud backend for data/matching via the baked `DATEIFY_API_BASE`. This is the
Play-Store-safe layout (real installed app, not a URL shell). To change the UI
you ship a new build; the backend still updates independently on Render.

- **App name:** Dateify
- **Bundle / Application ID:** `com.dateify.app`
- **Config:** [`capacitor.config.json`](capacitor.config.json)

## The one-command workflow

Any time you change the web app:

```bash
npm run sync          # build web + copy into native projects
```

Platform shortcuts:

```bash
npm run android       # build + sync + open Android Studio
npm run android:run   # build + sync + run on a connected device/emulator
npm run icons         # regenerate app icons + splash from resources/icon.svg
```

---

## ANDROID (you can do all of this on Windows)

### 1. Install Android Studio (one time)
Download: https://developer.android.com/studio
During setup, let it install the **Android SDK**, **SDK Platform**, and an
**emulator** image. Android Studio bundles a compatible JDK (17/21), so you don't
need to manage Java yourself — build through Android Studio, not the raw
command line (your system Java is 22, which some Gradle/AGP versions dislike).

### 2. Open the project
```bash
npm run android
```
This builds the web app, syncs it, and opens `android/` in Android Studio.
Wait for the Gradle sync to finish (bottom status bar).

### 3. Run it
Plug in an Android phone (USB debugging on) **or** start an emulator, then press
the green ▶ **Run** button. The app installs and launches.

### 4. Build a signed release for the Play Store

**a. Create your signing keystore (one time).** From the `android/` folder:
```bash
keytool -genkey -v -keystore dateify-release.jks -keyalg RSA -keysize 2048 -validity 10000 -alias dateify
```
> ⚠️ Back up `dateify-release.jks` and its passwords forever. Lose them and you
> can never update the app on the same Play listing.

**b. Tell Gradle about it.** Copy the template and fill in your passwords:
```bash
cp android/keystore.properties.example android/keystore.properties
```
Both `keystore.properties` and `*.jks` are gitignored.

**c. Build the AAB** (the format Google Play wants):
In Android Studio → **Build → Generate Signed Bundle / APK → Android App Bundle**,
or from `android/`:
```bash
./gradlew bundleRelease        # Windows: gradlew.bat bundleRelease
```
Output: `android/app/build/outputs/bundle/release/app-release.aab`

### 5. Submit to Google Play
1. Create a Google Play Console account ($25 one-time): https://play.google.com/console
2. Create the app → fill listing (name, description, screenshots, icon, privacy policy URL).
3. Upload the `.aab` to an Internal Testing track first, then Production.
4. Complete the Data Safety form, content rating, and (for a dating app) the
   appropriate age rating + declarations.

---

## iOS / APP STORE (requires a Mac OR a cloud-Mac build)

You're on Windows, so you cannot build iOS locally. Two options:

- **Option A — Borrow/rent a Mac.** Install Xcode, then on the Mac:
  ```bash
  npm install
  npx cap add ios
  npm run sync
  npx cap open ios          # opens Xcode
  ```
  Set the bundle id to `com.dateify.app`, pick your Apple team, Archive, and
  upload via Xcode Organizer.

- **Option B — Cloud build (no Mac needed).** Use a CI service that provides
  macOS runners: [Codemagic](https://codemagic.io) or
  [Ionic Appflow](https://ionic.io/appflow). Point it at this repo; it runs
  `npm ci && npm run build && npx cap sync ios` and produces a signed `.ipa`.

### App Store requirements to know up front
- **Apple Developer Program:** $99/year — https://developer.apple.com/programs
- **In-App Purchase is mandatory** for the subscription. Use **StoreCard/RevenueCat**
  with Apple IAP — an external/web payment (Stripe, etc.) will be **rejected**.
- **Guideline 4.2 (minimum functionality):** met because Capacitor bundles the
  app natively rather than pointing at a website.
- **Account deletion** must be available in-app (you have a Settings screen — add
  a "Delete account" action that calls your Base44 backend).
- A **privacy policy URL** and App Privacy ("nutrition label") answers are required.

---

## ⚠️ Two things to verify before submitting

1. **Login flow inside the native shell.** Base44 auth may use an OAuth browser
   redirect. Inside Capacitor the app runs from `https://localhost`, so a redirect
   back to your web origin may not return to the app. Test login on a real device
   early. If it breaks, use `@capacitor/browser` for the OAuth step or Base44's
   token-based login, with a deep link (`com.dateify.app://`) as the redirect.

2. **Backend reachability.** The bundled app calls the Base44 backend over HTTPS.
   Confirm the `appId` in [`src/api/base44Client.js`](src/api/base44Client.js)
   points at your live, deployed Base44 app (see [SETUP.md](SETUP.md)).

---

## In-app purchases (revenue)

For both stores, the cleanest cross-platform path is **RevenueCat**:
1. `npm install @revenuecat/purchases-capacitor`
2. Create products in App Store Connect **and** Google Play Console (e.g.
   Monthly ₹299 / $3.99, Annual ₹2499).
3. Wire RevenueCat in a Settings "Go Premium" flow; on a successful purchase,
   call your Base44 backend to set `is_premium = true`.
