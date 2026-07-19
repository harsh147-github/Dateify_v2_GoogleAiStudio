# Dateify (V2) — complete working app

> **Pre-release tracker:** [pending.md](../../pending.md) · [Testing guide](../../docs/TESTING.md) · [Progress log](../../docs/PROGRESS.md)

Dateify builds you a personal **AI dating agent**. You teach it who you are
(import your existing profile, optionally your "type", and calibrate its voice
in a short chat), it compiles a `memory.md` identity, then your "mini‑you" goes
speed‑dating other agents in a live café and surfaces only the matches worth
your time.

This folder is the **only** active codebase (the root `src/` + `base44/` is a
deprecated V1, kept for reference only).

```
V2/Whatif_AutoDates (1)/
├─ webapp/            ← the app the user runs (clean, navigable build)
│  ├─ index.html      Welcome / splash            → Get Started
│  ├─ connect.html    Phone/email OTP auth + agent intro
│  ├─ import.html     Import profile + physical type (Claude vision)
│  ├─ calibrate.html  Vibe chat with an AI persona (learns your voice)
│  ├─ compile.html    Fuses everything into memory.md (+ appearance signature)
│  ├─ live.html       Live speed‑dating café (the home screen)
│  ├─ flow.js         Navigation + configurable API base (loaded first)
│  └─ *.js, assets/   Per‑screen controllers + café art
├─ backend/           ← Express API (auth + the four agent endpoints)
│  └─ server.js       Claude‑powered; falls back to safe stubs with no API key
└─ agent-memory/      ← memory.md the agent writes/reads
```

The original `Dateify *.html` screen snapshots remain in this folder for
reference; `webapp/` is the wired-together, runnable version.

## Run it locally (web)

```bash
cd backend
npm install
# optional — enables real Claude. Without it the app runs on safe stubs/mocks:
setx ANTHROPIC_API_KEY "sk-ant-..."     # (Windows) then reopen the shell
npm run dev                              # http://localhost:3000
```

`npm run dev` serves `webapp/` and the `/api/*` endpoints from the same origin,
so the whole flow (Welcome → café) works with zero config. Open
<http://localhost:3000>.

### Real Claude vs. offline mode
Every AI endpoint calls Claude when `ANTHROPIC_API_KEY` is set and degrades to a
deterministic stub/mock otherwise, so the app is always clickable end‑to‑end.
Optional: `DATEIFY_MODEL` (default `claude-sonnet-4-5`).

| Endpoint | Purpose | Claude |
|---|---|---|
| `POST /api/auth/request-code` / `verify-code` | phone/email OTP login | n/a |
| `POST /api/agent/ingest` | Screen 3 — vision-extract profile/type from screenshots | ✅ vision |
| `POST /api/agent/personality/chat` / `finalize` | Screen 4 — calibrate voice | ✅ |
| `POST /api/agent/compile-memory` | Screen 5 — appearance signature + memory.md | ✅ |
| `POST /api/agent/date/converse` | Screen 6 — simulate a café date + score | ✅ |

## Build the Android APK

The Capacitor project lives at the repository root (`../../`). It wraps the
**V2 `webapp/`** bundle.

```bash
# from the repo root (F:\Project-WhatIf\Dateify)
node scripts/sync-webapp.mjs          # webapp/ -> ./www  (Capacitor webDir)
npx cap sync android                  # copy www into the android project

# one-time: install a minimal Android SDK (cmdline-tools, platform 36, build-tools 36)
powershell -ExecutionPolicy Bypass -File scripts/setup-android-sdk.ps1

cd android
./gradlew assembleDebug               # → app/build/outputs/apk/debug/app-debug.apk
```

Install `app-debug.apk` on a phone (enable "install from unknown sources").

### Pointing the APK at a real backend
In the APK there is no same-origin server, so the app falls back to offline
mocks by default. To use a live backend, host `backend/` somewhere and set the
base URL (consumed by `flow.js`) — either bake it into `webapp/index.html`
before building:

```html
<script>window.DATEIFY_API_BASE = "https://your-backend.example.com";</script>
```

or set it at runtime from the device:
`localStorage.setItem('dateify.apiBase', 'https://your-backend.example.com')`.
