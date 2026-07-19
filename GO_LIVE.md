# Dateify — Go-Live Runbook

Everything needed to take Dateify from this repo to **real users on their phones** and a **live marketing site + forum**. Split into what's already done in code vs. what needs *your* accounts/keys (I can't do these from the build environment).

---

## 0. The three things that ship

| Piece | What it is | Hosts on | Status |
|-------|-----------|----------|--------|
| **Backend** | Express API + serves the app UI | Render (or any Node host) | code-ready |
| **Android app** | Capacitor APK/AAB wrapping the web app | Google Play | code-ready, needs SDK build + Play account |
| **Marketing site + forum** | `website/` static site, forum talks to backend API | Vercel/Netlify (or the backend itself) | code-ready |

---

## 1. Deploy the backend (do this first — everything points at it)

1. On Render, create a **Web Service** from this repo (a `dateify-beta` service is defined in `render.yaml`), or use the runbook in `BETA.md`.
2. Set these environment variables (dashboard → Environment):
   - `ANTHROPIC_API_KEY` — **required.** Without it the agent is stubbed and every photo upload is held as `pending_review` (safe, but the flow stalls). This is also what makes the agent actually good.
   - `DATEIFY_NEVER_EXPOSE_CODE=1` — never return OTP codes in API responses.
   - `DATEIFY_ADMIN_TOKEN=<random secret>` — needed to read `/api/admin/feedback` and `/api/admin/events`.
   - `DATEIFY_MODERATION=1` and (recommended for a public launch) `DATEIFY_AGE_REQUIRED=1`.
   - `DATEIFY_CORS_ORIGINS=https://<your-marketing-domain>` — so the forum on the site can call the API.
   - Payments (when ready): `RAZORPAY_KEY_ID/KEY_SECRET/WEBHOOK_SECRET/PLAN_ID` (create the ₹299/mo plan in Razorpay first).
   - SMS/email (for real OTP): `TWILIO_*` (needs Indian DLT sender registration) and/or `RESEND_*`.
   - Persistence: mount a disk and set `DATEIFY_DATA_DIR` / `DATEIFY_MEMORY_DIR`; for scale set `DATABASE_URL` (Postgres) and `REDIS_URL`.
3. Health-check the deploy: `GET https://<backend>/api/health` → `{"ok":true,...}`.

## 1.5 Fastest path to real users — the installable PWA (no store, no wait)

The web app is now an **installable PWA**. The moment the backend is hosted (§1),
anyone can use Dateify on their phone **today** — no Play Store needed:
- Open the backend URL in Chrome on Android → menu → **"Add to Home Screen"** →
  it installs with the Dateify icon and opens full-screen like a native app.
- On iPhone: Safari → Share → **"Add to Home Screen"**.
- A service worker (`webapp/sw.js`) caches the app shell so it loads instantly
  and survives a flaky connection; API calls always go to the network.

Share the backend URL (or the marketing site's "Get the app" button) and people
are using it in real life while the Play Store build is in review.

## 2. Ship the Android app to Play Store

**No local Android SDK?** A GitHub Actions workflow (`.github/workflows/android-release.yml`)
builds the AAB in the cloud: add the keystore + `DATEIFY_API_URL` as repo secrets,
then **Actions → "Build Android release" → Run** (or push a `v*` tag) and download
the signed `.aab` from the run's Artifacts. The steps below are the manual/local
equivalent.


**Code-ready:** `applicationId com.dateify.app`, `versionCode 1`, adaptive launcher icons, and release signing wired to `keystore.properties`. The build needs a machine with the **Android SDK** (this environment doesn't have it), so run on your machine or CI.

1. `npm run android:keystore` — generates the upload keystore + `keystore.properties` (keep these secret and backed up; losing them means you can't update the app).
2. Point the app at the deployed backend and build the signed release:
   `DATEIFY_API_URL=https://<backend> npm run android:build:release`
   → produces a signed **AAB** in `android/app/build/outputs/bundle/release/`.
3. In **Google Play Console** (needs a one-time $25 developer account):
   - Create the app → upload the AAB to internal testing first.
   - **Data safety** form: declare photos + phone number collected, used for matching, deletable in-app.
   - **Content rating**: complete the questionnaire → this is a dating app (Mature 17+).
   - **Privacy policy URL**: point at your hosted `privacy.html` (see §3).
   - Store listing: title, short/long description (copy from the marketing site), screenshots, 512px icon, feature graphic.
   - Roll out to internal testers → closed testing → production.
4. For each update, bump `versionCode` in `android/app/build.gradle`.

## 3. Deploy the marketing site + forum

The `website/` folder is a self-contained static site (`index.html` landing, `forum.html`, `config.js`, `vercel.json`).

**Option A — separate static host (recommended, like Hinge):**
1. Deploy `website/` to Vercel or Netlify (drag-and-drop or connect the repo, root = `website/`). `vercel.json` sets clean URLs + security headers.
2. Edit `website/config.js` → `window.DATEIFY_API_BASE = "https://<backend>"` so the forum reaches the API.
3. Add the site's domain to `DATEIFY_CORS_ORIGINS` on the backend (§1).
4. Copy the app's legal pages (`webapp/privacy.html`, `terms.html`, `guidelines.html`) into `website/` (or link to the backend-served copies) so the footer + Play Store privacy URL resolve.

**Option B — same origin (simplest, NO extra host, NO CORS) — now built in:** the backend already serves the marketing site + forum at **`/site`**. Once the backend is deployed (§1), your site is live at `https://<backend>/site` and the forum at `https://<backend>/site/forum.html` — no Vercel/Netlify account needed, and `config.js` can stay `""`. Legal pages are bundled into `website/` so the footer + Play Store privacy URL resolve.

---

## 4. Pre-flight checklist (before inviting real users)

- [ ] Backend `/api/health` green with `claude:true`, `billing.configured` as intended.
- [ ] Real OTP delivery works end-to-end on a real Indian number (Twilio DLT), `DATEIFY_NEVER_EXPOSE_CODE=1`.
- [ ] Upload a real photo → moderation runs (not `pending_review`) → agent compiles.
- [ ] One full loop: signup → agent → match → date → (hit the paywall) → subscribe (Razorpay test mode).
- [ ] Account delete wipes data and logs you out (token 401s).
- [ ] Marketing site loads; forum can post + reply from a phone browser.
- [ ] Play Console internal-testing build installs on a real device and points at the live backend.

## 5. What still needs *you* (I can't do these from here)
- Google Play developer account + uploading the AAB + store listing/screenshots.
- Cloud accounts + secrets: Render (backend), Vercel/Netlify (site), Anthropic key, Razorpay plan+keys, Twilio DLT.
- Pointing your domain's DNS at the site + backend.
- The Android SDK build machine (or wiring the existing GitHub Actions CI to build the AAB).
