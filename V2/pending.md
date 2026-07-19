# Dateify V2 — Pending work & polish tracker

**Last updated:** 2026-07-02 IST (HEAD `4a5cb59` — PR #1 merged: Razorpay ₹299/mo + trial, moderation, 18+ verify, legal pages, CI tests, signed AAB)  
**Phase:** Launch-ready on `main` → **set go-live env config** (Razorpay plan/keys, `SENTRY_DSN`, prod Postgres) and verify on phone (build stamp `2026-07-01 18:22` in café header).  
**Records:** [../../RECORDS.md](../../RECORDS.md) · **[../../checkpoint.md](../../checkpoint.md)** ← start here for full state

Use this file as the single source of truth for what’s left. Add your feedback under [Feedback log](#feedback-log) as you test.

---

## Test the app now

### Phone install (recommended for your feedback)

**APK:** `F:\Project-WhatIf\Dateify\dist\android\Dateify-install.apk`  
**Guide:** [dist/android/INSTALL_ON_PHONE.md](../../dist/android/INSTALL_ON_PHONE.md)

```powershell
cd F:\Project-WhatIf\Dateify
npm run android:build:phone   # rebuild after webapp changes
```

Phone and PC must be on the same Wi‑Fi; backend running on PC (`npm start` in `backend/`).

### Web (fastest iteration)

```powershell
cd "F:\Project-WhatIf\Dateify\V2\Whatif_AutoDates (1)\backend"
npm install   # first time only
npm start     # http://localhost:3000
```

Open **http://localhost:3000** and walk: Welcome → Connect (OTP) → Import → Calibrate → Compile → Live café.

Optional: set `ANTHROPIC_API_KEY` in `backend/.env` (copy from `.env.example`) for real Claude instead of stubs.

### Android emulator (full mobile stack)

```powershell
# Terminal 1 — backend (must be running)
cd "F:\Project-WhatIf\Dateify\V2\Whatif_AutoDates (1)\backend"
npm start

# Terminal 2 — emulator
$env:LOCALAPPDATA\Android\Sdk\emulator\emulator.exe -avd Dateify_Pixel6

# Terminal 3 — install debug APK (points at PC via 10.0.2.2:3000)
cd F:\Project-WhatIf\Dateify
npm run android:build:debug
powershell -ExecutionPolicy Bypass -File scripts\install-emulator.ps1
```

Physical device: install `dist\android\dateify-debug.apk` after `npm run android:stage`, and ensure phone and PC share a network with backend reachable (or use a deployed API + `--api-base`).

More detail: [docs/TESTING.md](docs/TESTING.md)

---

## What’s done (major milestones)

| Area | Status |
|------|--------|
| Full onboarding flow (6 screens) | ✅ Wired end-to-end |
| Express backend + auth OTP | ✅ Working (dev OTP in non-prod) |
| Per-user memory paths + compile/ingest/finalize | ✅ Fixed (was 500) |
| Bearer token on API calls + session persist | ✅ Fixed |
| Agent registration + server match recording | ✅ Wired in backend |
| Import gate (CONTINUE requires profile) | ✅ Tightened |
| Live café sheet a11y / focus / Escape | ✅ Improved |
| Capacitor Android wrapper | ✅ `com.dateify.app` |
| Debug APK build + emulator install | ✅ Tested |
| Release AAB build | ✅ Built (**unsigned** — see below) |
| `mobile-env.js` API base injection | ✅ Debug → `10.0.2.2:3000`, release → offline |
| Café backdrop asset | ✅ `webapp/assets/cafe.jpg` |
| Build scripts | ✅ `build-android.mjs`, auto `logs/BUILD_LOG.md` |
| **Screen 5.5 — 3D bedroom** | ✅ `match.js` + `match.bundle.js`, Sims agent on bed, elite filter HUD |
| **Screen 6 — 3D café** | ✅ `cafe3d.js` + `cafe.glb`, Sims seated agents (2D overlay bug fixed `e6541b8`) |
| **Sims agents** | ✅ `webapp/sims-agent.js` — toon humanoids from user photo data |
| **Elite matching** | ✅ Max 3 queue, compat ≥76, café vibeTh 78 (`matchmaking.js`) |
| **Global calibration brain** | ✅ `global-chatbot.js` — all users feed shared voice (`715ed20`) |
| **Natural chatbot** | ✅ `chat-training.js` + banned opener scrub (`795eb8d` → `e6541b8`) |
| **Photo extraction** | ✅ Large phone uploads fixed — `sharp` + compression (`75fed3a`) |
| **Hosted APK** | ✅ `dist/android/Dateify.apk` → Render backend; build stamp in app |
| **Project records** | ✅ `checkpoint.md`, `CHANGELOG.md`, `logs/DEVELOPMENT_LOG.md` (`7015c04`) |
| **Claude Code entry** | ✅ `CLAUDE.md` + `V2/checkpoint.md` pointer at repo root |

**Full state:** read [checkpoint.md](../../checkpoint.md) — this table may still lag; trust checkpoint + CHANGELOG.

---

## Pending before final polished release

### P0 — Play Store blockers

- [ ] **Release signing** — create `android/dateify-release.jks` + `android/keystore.properties`, rebuild signed AAB  
  → See `F:\Project-WhatIf\Dateify\PLAYSTORE_BUILD.md`
- [ ] **Hosted production backend** — deploy `backend/`, rebuild with  
  `node scripts/build-android.mjs --api-base https://api.yourdomain.com`
- [ ] **Real OTP** — Twilio/SendGrid (or similar); remove dev OTP UI from production builds
- [ ] **Privacy policy URL** — required for Play Console
- [ ] **Play listing assets** — 512×512 icon, feature graphic, phone screenshots, short/long description

### P1 — Product polish (your feedback phase)

- [ ] **Hide dev OTP hint** in production (`auth.js` `devhint` when `_via === 'server'` and `NODE_ENV=production`)
- [ ] **Live café: server-backed candidates** — wire `GET /api/agent/candidate` on boot (backend exists; frontend still uses local mock roster)
- [ ] **Matches sync** — hydrate `dateify.matches` from `GET /api/agent/matches` on live screen load
- [ ] **Session persistence QA** — reload after login on mobile; confirm no bounce to connect
- [ ] **Offline vs online UX** — clear indicator when running on mocks vs live API
- [ ] **Error states** — toast/copy when API fails mid-flow (not silent mock fallback)
- [ ] **Calibrate minimum turns** — confirm copy matches enforced behavior (6 turns)
- [ ] **Visual polish pass** — spacing, typography, animations on small phones
- [ ] **Reduce motion** — verify `prefers-reduced-motion` on compile animation + café

### P2 — Nice to have / post-MVP

- [ ] Push notifications (needs `google-services.json`)
- [ ] Deep links / app links for OTP magic links
- [ ] Photo upload encryption pipeline (server TODOs in `server.js`)
- [ ] Analytics / crash reporting
- [ ] iOS Capacitor target
- [ ] Automated E2E tests (Playwright on webapp)

---

## Known issues & watch list

| Issue | Severity | Notes |
|-------|----------|-------|
| Release AAB unsigned | Blocker for Play | Needs keystore; `jarsigner -verify` reports unsigned |
| Dev OTP visible on connect | High for prod | `// DEV: code is …` in `auth.js` |
| Mock fallback masks API errors | Medium | User may think save worked when server failed |
| `EADDRINUSE :3000` | Low | Kill existing node process before `npm start` |
| Backend port on emulator | Info | Use `10.0.2.2:3000`, not `localhost` |
| V1 root `src/` deprecated | Info | Do not edit; active code is `V2/Whatif_AutoDates (1)/` |

---

## Feedback log

_Add entries as you test. Format: date, platform, screen, issue, desired change._

| # | Date | Platform | Screen | Issue / feedback | Priority | Status |
|---|------|----------|--------|------------------|----------|--------|
| 1 | | web / android | | _your notes here_ | | open |
| 2 | | | | | | |
| 3 | | | | | | |

**How to give feedback efficiently**

1. One row per distinct issue (not one giant paragraph).
2. Include steps to reproduce.
3. Mark **blocker** vs **polish** vs **later**.
4. Screenshot or screen recording helps for UI issues.

---

## Where to change what

| Goal | Primary files |
|------|----------------|
| Onboarding copy / layout | `webapp/*.html`, `webapp/screens.js` |
| Auth + OTP | `webapp/auth.js`, `backend/server.js` |
| Profile import | `webapp/screen3.js`, `POST /api/agent/ingest` |
| Calibration chat | `webapp/chat.js`, personality endpoints |
| Memory compile | `webapp/memory.js`, `webapp/compile.html` |
| Live café / dates | `webapp/date.js`, `webapp/live.html` |
| Navigation + API base | `webapp/flow.js`, `webapp/mobile-env.js` |
| Server persistence | `backend/store.js`, `backend/matchmaking.js`, `agent-memory/` |
| Android build | `F:\Project-WhatIf\Dateify\scripts\build-android.mjs`, `android/app/build.gradle` |
| Capacitor config | `F:\Project-WhatIf\Dateify\capacitor.config.json` |

After **any** `webapp/` change:

```powershell
cd F:\Project-WhatIf\Dateify
node scripts/sync-webapp.mjs          # or full: npm run android:build:debug
```

---

## Build artifacts (current)

| Artifact | Path |
|----------|------|
| Staged debug APK | `F:\Project-WhatIf\Dateify\dist\android\dateify-debug.apk` |
| Staged release AAB | `F:\Project-WhatIf\Dateify\dist\android\dateify-release.aab` |
| Gradle outputs | `F:\Project-WhatIf\Dateify\android\app\build\outputs\` |

Regenerate staged copies: `npm run android:stage` from repo root.

---

## Repo layout (reference)

```
F:\Project-WhatIf\Dateify\          ← Capacitor + Android + build scripts
├─ android/                         Native Android project
├─ www/                             Synced copy of webapp (do not edit by hand)
├─ scripts/                         sync-webapp, build-android, install-emulator
├─ dist/android/                    Staged APK/AAB for sharing
├─ PLAYSTORE_BUILD.md
└─ V2\
   ├─ pending.md                    ← this file
   ├─ docs\                         TESTING.md, PROGRESS.md
   └─ Whatif_AutoDates (1)\         ← active app
      ├─ webapp\                    Frontend (source of truth)
      ├─ backend\                   Express API
      └─ agent-memory\              Compiled memory files
```

---

## Related docs

- [docs/TESTING.md](docs/TESTING.md) — detailed test matrix & troubleshooting
- [docs/PROGRESS.md](docs/PROGRESS.md) — chronological fix log from hardening pass
- [Whatif_AutoDates (1)/README.md](Whatif%20AutoDates%20(1)/README.md) — app architecture & API table
- [../PLAYSTORE_BUILD.md](../PLAYSTORE_BUILD.md) — signing & Play Console upload

---

## Next session checklist

When resuming work after your feedback round:

1. Read [Feedback log](#feedback-log) and triage into P0/P1/P2.
2. Implement P0/P1 items in `webapp/` or `backend/`.
3. `npm run android:build:debug` + emulator smoke test.
4. Update this file — check off items, add new findings.
5. When ready for store: keystore → signed release → `--api-base` production URL.
