# Dateify V2 — Progress log

> **Read first:** [../../checkpoint.md](../../checkpoint.md) (canonical). This file is supplementary.

Chronological record of major work through the **beta hardening** and **Android packaging** phases. For what’s still open, see [pending.md](../pending.md).

---

## 2026-06-17 20:42–20:48 IST — Sims polish, café fix, chat hardening (`cb63217` → `e6541b8`)

- `sims-agent.js`, elite matching, café 2D overlay fix, chat opener bans
- Docs: CHECKPOINT, CHANGELOG, RECORDS, logs/DEVELOPMENT_LOG, logs/BUILD_LOG
- APK: `dist/android/Dateify.apk`, build stamp in `mobile-env.js`

---

## 2026-06-17 19:39–20:08 IST — Photo fix + global brain (`75fed3a` → `715ed20`)

- `EXTRACTION_FAILED` fix (sharp + compression), `chat-training.js`, `global-chatbot.js`

---

## 2026-06-17 18:24–19:21 IST — 3D scenes + stress test

- `match.bundle.js`, `cafe3d.bundle.js`, bedroom + café 3D

---

## 2026-06-17 — Android packaging & emulator validation

- Installed Android SDK (platform-tools, platform-36, build-tools 36.0.0) via `scripts/setup-android-sdk.ps1`
- Added `scripts/build-android.mjs` — sync webapp → `www`, inject `mobile-env.js` API base, `cap sync`, Gradle build
- Added `scripts/gen-cafe-asset.mjs` — generates `webapp/assets/cafe.jpg`
- Added `scripts/stage-android-artifacts.mjs` — copies builds to `dist/android/`
- Added `scripts/install-emulator.ps1` — install debug APK on running emulator
- Added `mobile-env.js` to all HTML pages (before `flow.js`)
- Android network security config for cleartext `10.0.2.2` (emulator dev)
- Created AVD **Dateify_Pixel6** (Android 34, x86_64)
- **Built:** `dateify-debug.apk`, `dateify-release.aab` (unsigned)
- **Tested:** debug APK installed and launched on emulator; backend on host `:3000`

---

## 2026-06-17 — Production hardening pass (web + backend)

### Backend (`backend/server.js`, `matchmaking.js`)

- Fixed `MEMORY_FILE` undefined → per-user memory via `userMemoryFile(bucketId)`
- `compile-memory` registers agent in matchmaking pool
- `date/converse` records matches server-side
- Added `GET /api/agent/candidate`, `GET /api/agent/matches`

### Frontend

- **`auth.js`** — persist `dateify.session` with token on server verify
- **`flow.js`** — inject `Authorization: Bearer` on all `/api/*` fetches
- **`screen3.js`** — CONTINUE requires completed profile import
- **`date.js`** — sheet a11y (`aria-hidden`, Escape, close on boot)

### Tooling

- `backend/package.json` — Windows-safe `dev` script, `check` script
- `backend/.env.example` — documented env vars

---

## Pre-hardening stress test findings (addressed unless noted in pending.md)

| Finding | Resolution |
|---------|------------|
| Memory writes returned 500 | Fixed |
| Real auth didn’t save session | Fixed |
| No Bearer token on API calls | Fixed |
| Import CONTINUE skipped without profile | Fixed |
| Live sheet a11y / click interception | Improved |
| Dev OTP visible in UI | **Still open** — hide for production |
| Server candidates not used in live UI | **Still open** — wire `GET /api/agent/candidate` |
| Matches only in localStorage | **Still open** — sync from server |
| No signed release AAB | **Still open** — needs keystore |
| No real SMS/email OTP | **Still open** — needs provider |

---

## Architecture snapshot

**Flow:** `index.html` → `connect.html` → `import.html` → `calibrate.html` → `compile.html` → `live.html`

**Persistence:**

- Server: `backend/.data/db.json`, `agent-memory/users/*.md`
- Client: `localStorage` (`dateify.session`, `dateify.profile`, `dateify.matches`, etc.)

**Mobile wrapper:** Capacitor at `F:\Project-WhatIf\Dateify\` — `appId: com.dateify.app`, `webDir: www`

**Deprecated:** Parent repo `src/` + `base44/` (V1 React) — do not use for V2 work.
