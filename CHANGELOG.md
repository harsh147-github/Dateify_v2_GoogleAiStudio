# Changelog

All notable changes to Dateify. Timestamps are **IST (UTC+5:30)** from git unless noted.

Format based on [Keep a Changelog](https://keepachangelog.com/).  
For session detail see [logs/DEVELOPMENT_LOG.md](logs/DEVELOPMENT_LOG.md).  
For APK/backend builds see [logs/BUILD_LOG.md](logs/BUILD_LOG.md).

---

## [Unreleased]

### 2026-07-08 — Import step: no fabrication + face verification (anti-catfishing)
**Stop fabricating the profile (`a4f0a9a`).** The import screen (`screen3.js`) was the last un-gated fake path: when `/api/agent/ingest` failed (e.g. Render cold-start), it silently fell back to an in-browser mock that INVENTED Hinge prompts — so one real selfie produced assumed answers. Gated behind `dateify.allowMock`; a real build now shows an honest error and re-runs the real Claude-vision extraction, which reads only prompt text that's actually present. Hardened the extraction prompt so plain photos yield ZERO prompts.
**Face verification (`d162aab`, `77c5a40`).** New anti-catfishing flow, verified end-to-end in a real browser (fake camera, zero page errors): the user records a short live **video selfie**; `backend/face-verify.js` + `POST /api/agent/verify-face` run a liveness/anti-spoof check on the frames and a same-person match against the imported photos via Claude vision. Mismatch → warn + require retry; Continue is gated until verified (or the server says verification is unavailable). Only the verdict + a salted hash signature ("Verification Data") is stored — never raw video — purged on account delete. `computeFaceVector()` is the seam for a real face-embedding model. Two real integration bugs the browser test caught + fixed: `Permissions-Policy: camera=()` blocked getUserMedia (→ `camera=(self)`); AndroidManifest had no `CAMERA` permission (→ added, + iOS `NSCameraUsageDescription`). Privacy policy updated for Verification Data.

### 2026-07-07 — Polish pass: real-server wiring + self-hosted fonts
**Nothing fake/mock (`c396355`, `8fc70fe`).** Gated every client-side fallback that used to fabricate a result on a network failure — fake login (`auth.js`), fake date convo (`date.js`), fake match stats (`match.js`), fake calibration reply + agent profile (`chat.js`) — behind the dev-only `dateify.allowMock` flag. A real build now shows an honest "can't reach the server" error and lets the user retry instead of building a hollow imitation.
**Dead-APK wiring fix (`9a59f48`).** A release build with no `--api-base`/`DATEIFY_API_URL` used to bake an **empty** backend URL → an APK whose `/api` calls hit nothing. Release builds now default to the production backend `https://dateify-jg2h.onrender.com` and the build shouts if a release ends up with a non-HTTPS base. Fixed stale dead-URL refs (`dateify-backend` → `dateify-jg2h`) in the release workflow + docs.
**Self-hosted fonts (`47e848c`).** Removed the app's last external runtime dependency: Pixelify Sans, JetBrains Mono, Newsreader, Space Grotesk are now bundled as woff2 under `webapp/fonts/` + a local `fonts.css`; every HTML page rewired off Google Fonts; service worker precaches the CSS and caches the woff2 (correct typeface instantly + offline). `scripts/selfhost-fonts.mjs` regenerates the set.
**Android build actually built (`1f1e4c3`, `010d5f0`, `ccb80db`).** Triggered the real cloud build (`android-release.yml`) and fixed three genuine, previously-hidden blockers that each stopped any APK from being produced: (1) `cordova.variables.gradle` (Capacitor-generated, gitignored) was absent in CI and the `|| true` hid it — sync now runs as its own required step; (2) Capacitor CLI needs Node ≥22, workflow had Node 20; (3) Capacitor 8's Android module compiles Java source-release 21, workflow had JDK 17. After all three: **build green**, producing `dateify-test-apk` (21.2 MB, installable) + `dateify-play-store-aab` (20.1 MB), both with the live backend URL baked in.
Verified live against a running server: 19/19 tests, health green, app served, internals 404, full auth flow (request→verify→token→authed call), trial-on-read fix, phone E.164 dedupe, OTP throttle, session-revoke-on-delete, 30-user integrity sim (0 self/same-gender/PII). Fonts browser-verified: load, zero console errors, zero external requests.

### 2026-07-03 — Go-live: safety, agent power, website + forum (PR #3 + #4)
**PR #3 (`32c3596`) — beta hardening + agent power.** Fixed 5 launch blockers from STRESS_TEST_REPORT.md: (U1) stopped serving backend source + users' `agent-memory/*.md` over HTTP; (U2) phone E.164 normalization so one number = one account; (U3) server-side OTP throttle; (U4) photo moderation now **fails closed** (holds uploads as `pending_review` when it can't screen, instead of accepting them once the LLM budget is spent); (U5) account-delete revokes sessions + trial no longer starts on a passive read. Plus (U6) combinatorial conversation "rizz" engine (`conversation.js`), (U8) vision attribute normalization (`vision-schema.js`), (U9) hardened 24/7 auto-matchmaking (re-entrancy guard, failure backoff, stats), and (U11) in-app feedback + funnel analytics.
**PR #4 (`120ccf7`) — website + forum + wiring.** Wired the feedback widget app-wide via `flow.js` (it shipped in U11 but was never included on any page) with a `screen_view` funnel event. Added `website/` (Hinge-style landing with a live-typing agent café-date terminal + the "50 red flags → 3 green forests" thesis) and `forum.html` backed by `backend/forum.js` + `/api/forum/*`. Added `GO_LIVE.md` + `BETA.md` runbooks.
Verified end-to-end on `main`: 19/19 tests, 0 privacy leaks, app UI serves, PII paths 404, full loop (auth→match→date→forum→feedback) works; landing + forum browser-verified.
**Deferred:** U7 (local-embedding semantic matching) — canonical vision matching covers the gap; heavy dep not worth it for a 24/7 server.

### Planned
- Razorpay: create the ₹299/mo plan in dashboard + set live keys/webhook in Render (then payments go live)
- Ops: set `SENTRY_DSN` + uptime alerting, switch prod store to Postgres (`DATABASE_URL`) + backups, Redis for sessions/rate-limit (`REDIS_URL`), CDN for GLB assets
- Production SMS/email OTP (Twilio/Resend)
- Photoreal Sims avatars from user photo features
- Play Store listing + upload of signed AAB

---

## [2026-07-02] — PR #1 merged to `main` · launch-ready

### 2026-07-02 — `4a5cb59` (merge commit)
**Merge PR #1: Revenue system (Razorpay ₹299/mo) + self-running production deployment**
- All 15 commits below (2026-06-30 → 2026-07-02, branch `claude/gallant-sammet-d02040`) are now on `main`.
- CI green at merge (19 backend tests + boot smoke). Merging to `main` triggers the health-gated auto-deploy to Render.
- ⚠ Payments stay dormant until `RAZORPAY_*` env vars + the ₹299/mo plan exist in Render/Razorpay.

### 2026-07-02 00:34 IST — `21a0bab`
**Remove ragdoll figures on Screens 5.5 + 6, add terminal dialogue**
- Ragdoll/capsule agents removed from bedroom + café scenes; terminal-style dialogue for the date conversation

### 2026-07-02 00:26 IST — `dd02ed7`
**3-day free trial (Hinge-style trust-building) + simulate script**
- Trial entitlement wired into plans/gating; covered by the simulation script

### 2026-07-02 00:16 IST — `686da4f`
**Multi-user global simulation harness**
- `backend/test/simulate.js` — 30-user stress test of the full onboarding → match → date loop

### 2026-07-02 00:04 IST — `5c912ac`
**Signed release build**
- Play Store keystore generated; signed **AAB** built and ready for upload

### 2026-07-01 20:29 IST — `2e29d6b`
**Production-pointed APK**
- Paywall + all branch changes bundled; build stamp `2026-07-01 18:22` (see [BUILD_LOG](logs/BUILD_LOG.md))

### 2026-06-30 — Matching-engine + SOUL test coverage (the app's core purpose)
- New `backend/test/engine.test.js` (10 tests) covering what the app fundamentally does: `scoreCompatibility` (bounds, monotonicity, determinism), `runMatchPipeline` (3-stage funnel, opposite-gender filter, synthetic fallback), `pickCandidate` (self-exclusion, opposite-gender), the **cross-user privacy boundary** (a candidate exposed to another user leaks no contact/identity/memory), and SOUL anti-repetition + bounded learning.
- `npm test` now runs both suites (19 tests total); CI gates on them before any deploy.

### 2026-06-30 — Account/settings UI, automated health monitor, web API-base bugfix
- **Fix (web):** `flow.js` now ignores the unreplaced `__DATEIFY_API_BASE__` build placeholder — previously the web-served app prefixed every `/api/*` call with the literal placeholder and 404'd (APK was unaffected since the build substitutes it). Web API calls now work same-origin.
- New `webapp/account.html` — reachable **Account & Settings**: plan status, **Upgrade to Premium**, cancel subscription, **age verification (selfie)**, and **Delete account & data** (Google Play *requires* a reachable in-app deletion path). Linked from `index.html` + a ⚙ on `live.html`.
- New `.github/workflows/health-monitor.yml` — **scheduled (every 6h) production health check** that auto-opens/comments a GitHub issue on failure and auto-closes it on recovery. "Automated checkup" with no servers to babysit.
- Verified in-browser: settings page loads plan (200), all sections render; API-base fix confirmed.

### 2026-06-30 — Age verification + Android release-signing tooling
- New `backend/age-verify.js` — **functional 18+ age assurance** via Claude-vision facial age estimation (an Ofcom-accepted method), fail-closed, with a vendor hook for stronger assurance. Routes `POST /api/age/selfie` (auth) + `GET /api/age/status`; dates gated when `DATEIFY_AGE_REQUIRED=1`; `ageverify` data purged on account delete.
- New `scripts/gen-keystore.mjs` (+ `npm run android:keystore`) — generates the Play Store upload keystore + `keystore.properties` (refuses to overwrite; 27-yr validity). Android `build.gradle` already wires release signing from it → `npm run android:build:release` yields a **signed AAB**.
- `npm run watchdog` shortcut; env docs for `DATEIFY_AGE_REQUIRED`.
- Verified: age endpoints respond + auth-gated, keystore guard refuses weak/empty password, server boots clean.

### 2026-06-30 — Launch-blockers: moderation, legal, age gate, error tracking, watchdog
**Closing Play-Store / legal P0s that don't need external accounts.**
- New `backend/moderation.js` — Claude-vision photo screening on `/api/agent/ingest`; rejects explicit/minor/violent/illegal uploads (422 `REJECTED_CONTENT`) before extraction/storage, reusing the prepared images. Toggle `DATEIFY_MODERATION`.
- New legal pages served by the app: `webapp/{privacy,terms,guidelines}.html` + `legal.css` (GDPR/DPDP, 18+, data-deletion, AI processing, Razorpay) — review + fill placeholders before publishing.
- 18+ **age gate** on `index.html` (blocks until confirmed, links Terms/Privacy) + legal footer links.
- Env-gated **Sentry** error tracking in `server.js` (lazy, version-agnostic; `SENTRY_DSN` + `npm i @sentry/node`); captures in crash guards + 500s.
- New `scripts/health-watchdog.mjs` — pollable prod health check for any scheduler (exit non-zero on failure).
- Verified: legal pages 200, age gate renders, moderation wired, server boots clean, watchdog runs.

### 2026-06-30 — Self-running deployment (Docker, adaptive tokens, CI/CD)
- Hardened `backend/Dockerfile` (non-root, tini PID1, HEALTHCHECK, npm ci, /data volume) — **image builds clean**, portable to any host.
- `cost-guard.js` now plan-aware & self-adapting: free 40/day, premium 600/day, global ceiling grows per premium subscriber.
- `.github/workflows/ci.yml` gains health-gated **auto-deploy to Render** on `main` (`RENDER_DEPLOY_HOOK_URL`).
- `DEPLOYMENT.md` ops runbook (hosting, scaling, self-healing, rollback, Play Store path).

### 2026-06-30 — Revenue system (Razorpay subscriptions) + production roadmap
**The money loop: ₹299/mo Premium, free-tier paywall, production-readiness audit.**
- Added [`PRODUCTION_READINESS.md`](PRODUCTION_READINESS.md) — full launch audit + P0/P1/P2 roadmap (payments, legal/age-verification, monitoring, Postgres, scaling, CI) grounded in 2026 best-practice research.
- New `backend/entitlements.js` — provider-agnostic plans/feature-gating (Free = 1 date/day; Premium = unlimited + auto-match + see-who-liked-you + priority). Single source of truth for access.
- New `backend/billing.js` — Razorpay subscriptions: create subscription, signature-verified webhook → entitlement, cancel. Env-gated (never crashes boot without keys); access granted only on webhook-confirmed state.
- `server.js`: `/api/billing/{status,subscribe,cancel,webhook}`; date endpoint now returns **402 UPGRADE_REQUIRED** past the free cap; auto-match restricted to Premium; raw-body capture for webhook HMAC; billing block in `/api/health`.
- New `webapp/billing.js` + wired into `live.html` + `date.js` — on-brand glass paywall modal that opens Razorpay Checkout and polls activation. 402 now shows the paywall instead of a silent free mock date.
- Added `.github/workflows/ci.yml` — syntax + boot smoke test + `npm audit` gate before Render auto-deploy.
- Env/deploy: `razorpay` dep, `RAZORPAY_*` vars in `.env.example` + `render.yaml`.
- Verified end-to-end locally: free date → 402 paywall, webhook bad-signature → 400, subscribe-no-auth → 401, modal renders ₹299/mo.

---

## [2026-06-24] — Agent SOUL, autonomous-launch hardening, Postgres store

### 2026-06-24 13:40 IST — `2f03fe7`
**Postgres backend for the store (env-gated, scale-ready)**
- Store can run on Postgres via `DATABASE_URL`; falls back to `db.json` when unset

### 2026-06-24 13:26 IST — `367b681`
**Autonomous-launch hardening**
- Cost caps, login binding, background matchmaking

### 2026-06-24 13:04 IST — `369e1df`
**Seed agent SOUL from calibration chat**
- Agents grounded in the user's calibration transcript before their first date

### 2026-06-24 12:36 IST — `0e5226c`
**Log apk-hosted build `a80d11b`** (device-id + SOUL shipped)

### 2026-06-22 22:26 IST — `a80d11b`
**Key agent memory by stable device id, not IP**
- Fixes lost/clobbered SOUL when the phone's IP changed

### 2026-06-22 22:17 IST — `baf1503`
**Agent SOUL**
- Memory-grounded, non-repetitive, self-improving date agents

### 2026-06-22 21:52 IST — `42ee8b8`
**build-android: invoke gradlew via absolute path**

### 2026-06-22 21:24 IST — `bbb33d2`
**Harden backend**
- Stop one-request crash DoS; always return JSON errors

---

## [2026-06-17] — Polish, Sims agents, elite matching

### 2026-06-17 20:48 IST — `e6541b8`
**Fix café 2D overlay bug, upgrade Sims agents, hard-block chat clichés**
- Fixed 2D CSS agents drawing on top of 3D café canvas
- Upgraded `sims-agent.js` (faces: eyes, brows, nose, lips, blush, hair)
- Client `sanitizeRobinReply()` + server `scrubChatReply()` for banned openers
- Global brain purges cliché openers on load
- APK build stamp: `DATEIFY_BUILD` in `mobile-env.js`
- Café agents scaled up; `mode-3d` CSS hides legacy scene

### 2026-06-17 20:42 IST — `cb63217`
**Polish Sims agents, elite matching, stop repetitive chat openers**
- Added `webapp/sims-agent.js` (MeshToonMaterial humanoids)
- Screen 5.5: Sims lying agent, orbit camera, filter HUD messaging
- Elite match pipeline: compat ≥76, max 3 queue
- Café: Sims seated agents, improved lighting
- Opener endpoint always tries Claude first; banned phrase list

### 2026-06-17 20:08 IST — `715ed20`
**Global calibration brain**
- `backend/global-chatbot.js` — shared learning from all Screen 4 sessions
- Distill every 3 sessions into voice rules, golden exchanges, openers
- `GET /api/chatbot/stats`, `GET /api/chatbot/opener`

### 2026-06-17 20:00 IST — `795eb8d`
**Chat training for natural voice**
- `backend/chat-training.js` + `webapp/chat-training.js`
- Few-shot real texting patterns, intent classification, stub replies

### 2026-06-17 19:39 IST — `75fed3a`
**Fix photo extraction on large phone uploads**
- `sharp` server-side resize; client compression in `screen3.js`
- Batch 4 images per Claude vision call
- Resolves `EXTRACTION_FAILED` on full-res phone photos

### 2026-06-17 19:21 IST — `f441597`
**Stress-test fixes**
- Chatbot answers direct questions (no deflecting)
- Photo authenticity in vision extraction
- 3D café scale/camera/lighting; brighter bedroom with visible agent

### 2026-06-17 18:36 IST — `d26f1c6`
**3D café (Screen 6)**
- `cafe3d.js` + `cafe.glb` isometric backdrop
- Seated ragdoll agents driven by `date.js`

### 2026-06-17 18:25 IST — `4af84a3`
**Rebuild 3D match bundle**

### 2026-06-17 18:24 IST — `2d2620f`
**Deeper café dates; Screen 5.5 bedroom agent**
- Longer Screen 5.5; agent visible on bed
- Claude-ranked matches from photo data

### 2026-06-17 17:57 IST — `1e48cf6`
**Photo picker + vision depth**
- Fix double-trigger upload bug
- Deeper Claude vision extraction prompts

### 2026-06-17 17:33 IST — `a8646c4`
**Render blueprint fix**
- Quoted `buildCommand`/`startCommand` for folder path with spaces

### 2026-06-17 17:28 IST — `9f26437`
**Git hygiene**
- Stop tracking scratch files; ignore secret txt files

### 2026-06-17 17:27 IST — `400749c`
**Initial Dateify app + backend**

### 2026-06-17 17:13 IST — `9b6fd44`
**Initial commit**
- 3D match screen, real AI + OTP wiring, deploy config

---

## Document index

| File | Purpose |
|------|---------|
| [CHECKPOINT.md](CHECKPOINT.md) | Full project context for Claude Code |
| [RECORDS.md](RECORDS.md) | Master index of all logs |
| [logs/DEVELOPMENT_LOG.md](logs/DEVELOPMENT_LOG.md) | Session-by-session narrative |
| [logs/BUILD_LOG.md](logs/BUILD_LOG.md) | APK and deploy build log |
| [V2/docs/PROGRESS.md](V2/docs/PROGRESS.md) | V2 phase progress |
| [V2/pending.md](V2/pending.md) | Open items & feedback |
