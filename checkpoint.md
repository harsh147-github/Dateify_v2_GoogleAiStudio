# Dateify — Project Checkpoint & Context

**Last updated:** 2026-07-02 (IST)  
**Git HEAD:** `4a5cb595842d106f83cc30b53335fac2901c00c2` (`4a5cb59` — merge of PR #1) · last app commit `21a0bab`  
**Live backend:** https://dateify-jg2h.onrender.com (auto-deploys from `main`; serves app at `/`, marketing site at `/site`)  
**GitHub:** https://github.com/harsh147-github/dateify  
**Latest APK:** `F:\Project-WhatIf\Dateify\dist\android\Dateify.apk` (~20.7 MB, release variant) · signed **AAB** ready for Play Store  
**Latest build stamp (in app):** `build 2026-07-01 18:22` (UTC; shown in live café header)

> **Claude Code:** Also read [CLAUDE.md](CLAUDE.md) at repo root. Open **`F:\Project-WhatIf\Dateify`**, not only `V2/`.

### Related records (keep in sync)
| Log | Path |
|-----|------|
| Master index | [RECORDS.md](RECORDS.md) |
| Changelog (all commits, dated) | [CHANGELOG.md](CHANGELOG.md) |
| Session narrative | [logs/DEVELOPMENT_LOG.md](logs/DEVELOPMENT_LOG.md) |
| APK / deploy builds | [logs/BUILD_LOG.md](logs/BUILD_LOG.md) |
| Open work | [V2/pending.md](V2/pending.md) |

Use this file when loading the project into **Claude Code** or any new session.

---

## 1. What Dateify Is

Dateify is a dating-agent app: the user onboards, uploads profile photos, calibrates personality via chat, and their **AI agent** then swipes/matches and goes on **virtual café dates** on their behalf.

| Layer | Role |
|-------|------|
| **Webapp** (`V2/Whatif_AutoDates (1)/webapp/`) | All user-facing screens (HTML + JS). This is the **canonical** frontend. |
| **Backend** (`V2/Whatif_AutoDates (1)/backend/`) | Express + Claude API. Auth, vision ingest, personality chat, matchmaking, café converse. |
| **Android** (`android/` + Capacitor) | Packages `www/` (synced copy of webapp) into `Dateify.apk`. |
| **Agent memory** (`V2/Whatif_AutoDates (1)/agent-memory/`) | Per-user `memory.md` files written by ingest/compile/finalize. |

---

## 2. Repository Layout (load these paths)

```
F:\Project-WhatIf\Dateify\                    ← Git repo root
├── CHECKPOINT.md                           ← THIS FILE
├── package.json                            ← Capacitor + Three.js + build scripts
├── render.yaml                             ← Render.com deploy blueprint
├── capacitor.config.json
├── scripts/
│   ├── build-android.mjs                   ← Sync webapp→www, bundle Three.js, Gradle APK
│   ├── bundle-three.mjs                    ← Builds match.bundle.js + cafe3d.bundle.js
│   ├── sync-webapp.mjs                     ← Copies webapp → www
│   ├── gen-cafe-asset.mjs                  ← Generates cafe.jpg backdrop
│   └── package-phone-apk.mjs               ← Copies APK to dist/android/Dateify.apk
├── www/                                    ← Staged web bundle (Capacitor webDir) — DO NOT edit by hand
├── dist/android/Dateify.apk                ← Phone-installable APK
├── android/                                ← Capacitor Android project
└── V2/Whatif_AutoDates (1)/                ← Main app source
    ├── webapp/                             ← ★ CANONICAL FRONTEND — edit here only
    │   ├── index.html → connect → import → calibrate → compile → match → live
    │   ├── flow.js                         ← Navigation + /api fetch rewrite for mobile
    │   ├── mobile-env.js                   ← Injected at APK build (API URL + build stamp)
    │   ├── auth.js, screen3.js, chat.js, date.js, memory.js
    │   ├── match.js + match.bundle.js      ← Screen 5.5 bedroom 3D (Three.js IIFE)
    │   ├── cafe3d.js + cafe3d.bundle.js    ← Screen 6 café 3D
    │   ├── sims-agent.js                   ← Sims-style toon humanoids (bed + café)
    │   ├── chat-training.js                ← Offline chat voice stubs (mirrors backend)
    │   └── assets/
    │       ├── low_poly_isometric_room.glb ← ~15 MB bedroom model
    │       ├── cafe.glb                    ← ~5.6 MB café backdrop
    │       └── cafe.jpg
    ├── backend/                            ← ★ CANONICAL BACKEND
    │   ├── server.js                       ← Main Express app (~1100 lines)
    │   ├── store.js                        ← JSON persistence (db.json on Render /var/data)
    │   ├── matchmaking.js                  ← Elite 3-stage match pipeline
    │   ├── chat-training.js                ← Dating-app voice training + stub replies
    │   ├── global-chatbot.js               ← Shared calibration brain (all users)
    │   ├── package.json                    ← sharp, @anthropic-ai/sdk, multer, etc.
    │   └── README.md                       ← API docs
    ├── agent-memory/                       ← User agent markdown memories
    ├── chat.js, date.js                    ← ⚠ LEGACY duplicates at parent level — prefer webapp/
    └── README.md
```

### Important: two copies of some files

The folder `V2/Whatif_AutoDates (1)/` has **legacy** `chat.js` and `date.js` at the parent level. The **APK and Render serve `webapp/` only**. Always edit `webapp/chat.js`, `webapp/date.js`, etc.

---

## 3. User Flow (screens)

| # | File | Purpose |
|---|------|---------|
| 0 | `webapp/index.html` | Welcome / entry |
| 1 | `webapp/connect.html` | Login/signup (OTP email works; SMS stub) |
| 2 | `webapp/import.html` | Upload dating-app screenshots + profile photos |
| 3 | `webapp/calibrate.html` | Screen 4 — personality calibration chat with AI match persona |
| 4 | `webapp/compile.html` | Agent compile animation; calls compile-memory API |
| 5 | `webapp/match.html` | Screen 5.5 — 3D bedroom, agent swiping, elite match engine |
| 6 | `webapp/live.html` | Screen 6 — 3D café dates, vibe meter, profiles tray |

Navigation order is defined in `webapp/flow.js` → `ORDER` array.

---

## 4. Work Completed (chronological)

### Phase 1 — Foundation (`400749c` … `9b6fd44`)
- Full Dateify webapp + Express backend
- OTP auth (email/phone stubs)
- Claude vision ingest for profile/type screenshots
- Screen flow, agent memory (`memory.md`)
- Render deploy config (quoted path for folder with spaces)
- Capacitor Android packaging

### Phase 2 — 3D & matching (`2d2620f` … `d26f1c6`)
- Screen 5.5: Three.js bedroom (`low_poly_isometric_room.glb`), agent on bed
- Pre-bundled `match.bundle.js` for Android WebView (ESM/import-map unreliable)
- Screen 6: `cafe3d.js` + `cafe.glb` isometric café, seated agents
- Deeper café conversations via `/api/agent/date/converse`
- Claude-ranked matches from photo data

### Phase 3 — Stress-test fixes (`f441597`)
- Chatbot answers direct questions (no deflecting)
- Photo authenticity / legitimacy in vision extraction
- Brighter bedroom, visible agent
- Café scale/camera/lighting tuning

### Phase 4 — Photo extraction fix (`75fed3a`)
- **Problem:** `EXTRACTION_FAILED` on 8 phone photos — Claude vision ~5 MB/image base64 limit
- **Fix:** Server-side `sharp` resize (`backend/server.js`), client compression (`webapp/screen3.js`), batch 4 images per API call
- Dependency: `sharp` in `backend/package.json`

### Phase 5 — Natural chatbot voice (`795eb8d`)
- `backend/chat-training.js` + `webapp/chat-training.js`
- Real texting patterns, few-shot examples, intent classification, stub replies
- Wired into `buildPersonaSystem`, café date converse, calibration mocks

### Phase 6 — Global calibration brain (`715ed20`)
- `backend/global-chatbot.js` — every Screen 4 finalize ingests transcript into shared brain
- Stores golden exchanges, openers, voice rules in persistent `store` (`db.json` on Render `/var/data`)
- Every 3 sessions: async Claude distill into shared brain
- Injected into personality chat + café converse system prompts
- Endpoints: `GET /api/chatbot/stats`, `GET /api/chatbot/opener`

### Phase 7 — Sims polish + elite matching (`cb63217`)
- **`webapp/sims-agent.js`** — MeshToonMaterial Sims-style humanoids; `readUserLook()` from localStorage
- **`webapp/match.js`** — Sims lying agent, better lights, OrbitControls auto-rotate, filter messaging
- **`backend/matchmaking.js`** — Elite-only: compat ≥76, max 3 matches, stricter physical/personality thresholds
- **`webapp/date.js`** — Elite queue filter, vibe threshold default 78, 3 date rounds
- Chat opener ban list started; server temperature increases

### Phase 8 — Café overlay bug + chat hardening (`e6541b8`)
- **Café bug:** 2D CSS agents rendered **on top of** 3D canvas → user always saw lame capsule figures
  - Fix: `date.js` uses stub elements when `DateifyCafe3D` present; `live.html` `.mode-3d` hides `#scene`
  - Larger Sims agents in café (`FRAME.fgScale` 0.245), closer camera
- **Sims upgrade:** Proper faces (eyes, brows, nose, lips, blush, hair volume) in `sims-agent.js`
- **Chat:** Client `sanitizeRobinReply()` bans clichés; server `scrubChatReply()`; brain purges bad openers on load
- **Build verification:** `window.DATEIFY_BUILD` stamped in APK (`mobile-env.js`)
- **Bedroom:** Brighter exposure (1.88), lighter fog

### Phase 9 — Agent SOUL + autonomous-launch hardening (`bbb33d2` → `2f03fe7`, 2026-06-22/24)
- **Agent SOUL** (`backend/`): memory-grounded, non-repetitive, self-improving date agents; seeded from the calibration chat before the first date
- Agent memory keyed by **stable device id** (not IP) — fixes lost/clobbered SOUL
- Backend hardening: one-request crash DoS stopped, always-JSON errors
- Autonomous launch: cost caps, login binding, background matchmaking
- **Postgres store** (env-gated via `DATABASE_URL`; `db.json` fallback)

### Phase 10 — Revenue + production launch readiness (PR #1, merged `4a5cb59`, 2026-06-30 → 07-02) ← **CURRENT**
- **Money loop:** `entitlements.js` (Free = 1 date/day · Premium ₹299/mo · **3-day free trial**), `billing.js` (Razorpay subscriptions, signature-verified webhook), 402 paywall + `webapp/billing.js` checkout modal. Dormant until `RAZORPAY_*` env vars set.
- **Trust & safety:** Claude-vision photo moderation on ingest, 18+ age gate + Claude-vision age verification (`age-verify.js`), legal pages (privacy/terms/guidelines, India/DPDP), GDPR account deletion via `webapp/account.html`
- **Ops:** hardened Dockerfile, helmet + Redis-shared rate limiting, multi-instance correctness, env-gated Sentry, health watchdog + scheduled health-monitor workflow, CI (19 tests + boot smoke) gating health-checked auto-deploy to Render
- **Testing:** `test/critical.test.js` (money + safety), `test/engine.test.js` (matching + SOUL + privacy boundary), `test/simulate.js` (30-user stress harness)
- **Release:** signed Play Store **AAB** (`gen-keystore.mjs` + release signing), production-pointed APK
- **UI:** ragdoll figures removed from Screens 5.5 + 6, terminal-style date dialogue; account/settings page

---

## 5. Key Technical Decisions

### Why APK stays ~21 MB
Size is dominated by **fixed 3D assets**, not code:
- `low_poly_isometric_room.glb` ≈ 15 MB
- `cafe.glb` ≈ 5.6 MB
- Three.js bundles ≈ 1.2 MB combined

Sims characters are **procedural geometry in code** — no extra MB of character models.

### Why `match.bundle.js` / `cafe3d.bundle.js` exist
Android WebView often breaks ES modules / import maps. `scripts/bundle-three.mjs` uses esbuild to produce classic IIFE scripts that load everywhere.

### API routing on mobile
`webapp/flow.js` rewrites `/api/*` to `window.DATEIFY_API_BASE`. APK build injects:
```
DATEIFY_API_URL=https://dateify-jg2h.onrender.com
```
via `scripts/build-android.mjs` → `www/mobile-env.js`.

### Elite matching philosophy
User should feel **advantage** of Dateify = only top-tier matches, not everyone.
- Pipeline: physical filter → personality filter → compat ≥76 → max 3 in queue
- Café: default vibe threshold 78, 3 date rounds, server verdict ≥78 for match

### Chat anti-repeat
Banned phrases (client + server):
- "pickup line", "profile did the work/job", "heavy lifting", "universe has taste", etc.

Opener flow: Claude (3 attempts, temp 1.05) → filtered brain opener → fresh static pool.

---

## 6. Backend API Quick Reference

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/api/health` | Health check (`claude: true` if API key set) |
| POST | `/api/auth/request-code` | OTP request |
| POST | `/api/auth/verify-code` | OTP verify → session token |
| POST | `/api/agent/ingest` | Multipart screenshots → Claude vision → memory.md |
| POST | `/api/agent/personality/chat` | Calibration chat (Robin persona) |
| POST | `/api/agent/personality/finalize` | Profile JSON + memory + ingest to global brain |
| GET | `/api/chatbot/stats` | Global brain stats |
| GET | `/api/chatbot/opener` | Fresh opener (?name=&gender=) |
| POST | `/api/agent/compile-memory` | Build agent from identity+profile+type+personality |
| POST | `/api/agent/match/run` | Run elite match pipeline → queue |
| GET | `/api/agent/match/queue` | Get persisted queue |
| POST | `/api/agent/date/converse` | Café date dialogue + compatibility score |
| GET | `/api/agent/candidate` | Single candidate agent |
| GET | `/api/agent/matches` | Match history |

Default model: `process.env.DATEIFY_MODEL || 'claude-sonnet-4-5'`

---

## 7. localStorage Keys (frontend state)

| Key | Content |
|-----|---------|
| `dateify.session` | Auth token + user |
| `dateify.gender` | User gender |
| `dateify.import.profile` | Vision-extracted profile (physical, prompts, photos count) |
| `dateify.appearance` | Compiled appearance signature (skin, hair, etc.) |
| `dateify.personality` | Calibrated personality JSON (summary, traits, voice, talks_about) |
| `dateify.matchQueue` | Elite shortlist from Screen 5.5 |
| `dateify.matches` | Café matches (initials only, vibe scores) |
| `dateify.filters` | Age, distance, vibeTh (default 78), intent |
| `dateify.apiBase` | Optional API override |

---

## 8. Environment Variables (backend)

| Variable | Purpose |
|----------|---------|
| `ANTHROPIC_API_KEY` | Claude API (required for real AI) |
| `DATEIFY_MODEL` | Override model slug |
| `DATEIFY_DATA_DIR` | Persistent data dir (Render: `/var/data`) |
| `DATEIFY_MEMORY_DIR` | Agent memory dir (Render: `/var/data/agent-memory`) |
| `NODE_ENV` | `production` on Render |
| `TWILIO_*` / `RESEND_*` | SMS/email OTP (stubs if unset) |

**Do not commit** `Env_Keys..txt` or `.env` with real keys.

---

## 9. How to Run Locally

### Backend only
```powershell
cd "F:\Project-WhatIf\Dateify\V2\Whatif_AutoDates (1)\backend"
npm install
$env:ANTHROPIC_API_KEY = "your-key"
npm run dev
# → http://localhost:3000 serves webapp + /api
```

### Rebuild Three.js bundles (after editing match.js, cafe3d.js, or sims-agent.js)
```powershell
cd F:\Project-WhatIf\Dateify
node scripts/bundle-three.mjs
```

### Build hosted APK (points to Render backend)
```powershell
cd F:\Project-WhatIf\Dateify
$env:DATEIFY_API_URL = "https://dateify-jg2h.onrender.com"
npm run android:apk:hosted
# Output: dist\android\Dateify.apk
```

### Sync webapp to www without full APK build
```powershell
node scripts/sync-webapp.mjs
```

---

## 10. Deploy

### Render (backend + static webapp)
- Blueprint: `render.yaml`
- Auto-deploy from `main` on GitHub
- Persistent disk at `/var/data` (Starter plan)
- Health: `GET /api/health`

### Git push
```powershell
cd F:\Project-WhatIf\Dateify
git add -A
git commit -m "your message"
git push origin main
```

---

## 11. Verify Correct Build on Phone

After installing APK (uninstall old app first):

| Screen | Expected |
|--------|----------|
| Live café header | `build 2026-06-17 15:18` (or newer stamp) |
| Screen 5.5 HUD | `elite match engine · applying your filters…` (NOT "booting match engine") |
| Screen 5.5 agent | Sims-style toon character on bed with phone, orbiting camera |
| Screen 6 café | 3D Sims characters at table — NOT white-dot 2D CSS blobs on top |
| Screen 6 opener | `elite shortlist only — let's go` or `hunting top-tier matches only` |
| Screen 4 chat | Openers should NOT repeat "pickup line / profile did the job" |

---

## 12. Known Issues / Not Yet Done

| Item | Status |
|------|--------|
| SMS OTP | Stub only (`sms: false` on health) — email OTP works in dev |
| Photoreal Sims from user photos | Procedural toon only — no custom GLB avatars per user yet |
| Parent-level `chat.js` / `date.js` | Legacy copies — can confuse; webapp/ is canonical |
| APK size | ~21 MB is expected (GLB assets dominate) |
| User must reinstall APK | Old installs show pre-fix UI regardless of Render deploy |

---

## 13. Files to Read First in a New Session

1. `CHECKPOINT.md` (this file)
2. `V2/Whatif_AutoDates (1)/webapp/flow.js` — navigation + API rewrite
3. `V2/Whatif_AutoDates (1)/backend/server.js` — all APIs
4. `V2/Whatif_AutoDates (1)/webapp/chat.js` — Screen 4 calibration
5. `V2/Whatif_AutoDates (1)/webapp/match.js` — Screen 5.5
6. `V2/Whatif_AutoDates (1)/webapp/date.js` + `cafe3d.js` — Screen 6
7. `V2/Whatif_AutoDates (1)/webapp/sims-agent.js` — 3D character builder
8. `V2/Whatif_AutoDates (1)/backend/global-chatbot.js` — shared learning
9. `V2/Whatif_AutoDates (1)/backend/matchmaking.js` — elite pipeline
10. `scripts/build-android.mjs` — APK pipeline

---

## 14. Suggested Next Steps (if continuing)

- **Go-live config (payments):** create the ₹299/mo plan in Razorpay + set `RAZORPAY_KEY_ID/SECRET/WEBHOOK_SECRET/PLAN_ID` in Render
- **Ops config:** `SENTRY_DSN`, prod Postgres (`DATABASE_URL`) + backups, `REDIS_URL` for shared rate-limit/sessions
- Play Store listing + upload the signed AAB
- Wire Twilio/Resend for production OTP
- Custom Sims avatar from user photo features (vision → hair/skin/glasses → `readUserLook()`)
- Replace or compress 15 MB bedroom GLB if APK size matters

---

## 15. Git Commit History (recent)

```
4a5cb59 Merge PR #1: Revenue system (Razorpay ₹299/mo) + self-running production deployment
21a0bab Remove ragdoll figures on Screen 5.5 + 6, add terminal dialogue
dd02ed7 Add 3-day free trial (Hinge-style trust-building) + simulate script
686da4f Add multi-user global simulation harness (30-user stress test)
5c912ac Signed release build: keystore + AAB ready for Play Store
2e29d6b Build production-pointed APK (paywall + all changes bundled)
f169392 Test the matching engine + SOUL (the app's core purpose)
9b26382 Add critical-path test suite (money + safety) and gate CI on it
69aeba3 Account/settings UI + automated health monitor + web API-base bugfix
390951a Fill legal pages with accurate defaults (India/DPDP, vendors, price)
81ff7e6 Multi-instance correctness + multer 2.x security upgrade
3e90377 Scale hardening (helmet, Redis-shared rate limiting) + project README
3d8785f Age verification (Claude-vision 18+) + Android release-signing tooling
51b3b29 Launch-blockers: photo moderation, legal pages, 18+ gate, error tracking, watchdog
c3629cb Revenue system + production-grade, self-running deployment
2f03fe7 Add Postgres backend for the store (env-gated, scale-ready)
367b681 Autonomous-launch hardening: cost caps, login binding, background matchmaking
369e1df Seed agent SOUL from calibration chat (grounded before first date)
a80d11b Key agent memory by stable device id, not IP (fixes lost/clobbered SOUL)
baf1503 Add Agent SOUL: memory-grounded, non-repetitive, self-improving date agents
bbb33d2 Harden backend: stop one-request crash DoS, always return JSON errors
e6541b8 Fix café 2D overlay bug, upgrade Sims agents, hard-block chat clichés
cb63217 Polish Sims agents, elite matching, and stop repetitive chat openers
715ed20 Add global calibration brain that learns from every user session
795eb8d Train chatbot on real dating-app conversations for natural voice
75fed3a Fix profile photo extraction failing on large phone uploads
f441597 Stress-test fixes: chatbot, photo authenticity, 3D cafe, bedroom
d26f1c6 Add 3D cafe (Screen 6): cafe.glb + seated ragdoll agents
4af84a3 Rebuild 3D match bundle
2d2620f Deeper cafe dates; longer Screen 5.5; Claude-ranked matches
1e48cf6 Fix photo picker double-trigger; deepen Claude vision extraction
a8646c4 Fix Render blueprint (quoted path for spaces in folder name)
400749c Dateify app + backend (initial)
```

---

*Generated for handoff to Claude Code. Open repo at `F:\Project-WhatIf\Dateify` and attach this file + [RECORDS.md](RECORDS.md) as context.*

---

## 16. Record-keeping (dated logs)

All timestamps in project logs use **IST (UTC+5:30)** unless marked UTC.

| File | Auto-updated? | Contents |
|------|---------------|----------|
| `CHANGELOG.md` | Manual on releases | Every git commit with date/time |
| `logs/DEVELOPMENT_LOG.md` | Manual per session | Why/what/user issues/fixes |
| `logs/BUILD_LOG.md` | **Auto** on `npm run android:*` | APK path, git hash, API URL, size |
| `RECORDS.md` | Manual | Index of all docs |
| `V2/docs/PROGRESS.md` | Manual | V2 phase milestones |

