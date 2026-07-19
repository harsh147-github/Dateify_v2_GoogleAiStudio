# Claude Code — read this first

**Open the repo root:** `F:\Project-WhatIf\Dateify` (not only `V2/`).

## Required reading (in order)

1. **[checkpoint.md](checkpoint.md)** — full project state, latest version, all fixes (Screen 5.5 + 6, chat, matching)
2. **[RECORDS.md](RECORDS.md)** — index of all logs
3. **[CHANGELOG.md](CHANGELOG.md)** — every commit with IST timestamps

## Architecture at a glance

Dateify is a **vanilla HTML + JavaScript** web app (no React, no framework) served
by an Express backend, and packaged into native Android/iOS via **Capacitor** — a
WebView shell that loads the live site for over-the-air updates. The old V1 React
tree (root `src/`, `base44/`) has been **deleted**; do not reintroduce React.

| Edit here | Do NOT edit |
|-----------|-------------|
| `V2/Whatif_AutoDates (1)/webapp/` (canonical frontend, vanilla JS) | Parent `V2/Whatif_AutoDates (1)/chat.js`, `date.js` (legacy) |
| `V2/Whatif_AutoDates (1)/backend/` (Express + Claude API) | |

## Current version

- **Android:** `versionCode 2` / `versionName 1.0.1` (see `android/app/build.gradle`)
- **Git HEAD:** `120ccf7` (merge of PR #4) · consolidates PR #3 (beta hardening + agent power) + PR #4 (website/forum + wiring)
- **Beta hardening (PR #3):** 5 safety blockers fixed (public source/PII leak, moderation now fails-closed, phone E.164 normalization, OTP throttle, session revoke on delete), combinatorial conversation "rizz" engine (`conversation.js`), vision attribute normalization (`vision-schema.js`), hardened 24/7 auto-matchmaking, in-app feedback + funnel analytics
- **Website + forum (PR #4):** `website/` Hinge-style landing + `forum.html` (backed by `backend/forum.js` + `/api/forum/*`); feedback widget wired app-wide via `flow.js`
- **Go-live:** see [GO_LIVE.md](GO_LIVE.md) (backend + Android + site) and [BETA.md](BETA.md). Needs owner accounts (Google Play, Render/Vercel, Anthropic/Razorpay/Twilio keys) + an Android SDK build machine for the AAB
- **Backend:** https://dateify-jg2h.onrender.com (auto-deploys from `main`; serves app at `/`, site at `/site`)
- **Payments dormant** until `RAZORPAY_*` env vars + ₹299/mo plan are set in Render/Razorpay
- **Open item:** U7 (local-embedding semantic matching) intentionally deferred — `vision-schema.js` canonical matching covers the gap; see STRESS_TEST_REPORT.md

## Stale docs warning

`V2/docs/PROGRESS.md` and parts of `V2/pending.md` may lag behind **checkpoint.md** and **CHANGELOG.md**. Trust checkpoint + git log for latest state.
