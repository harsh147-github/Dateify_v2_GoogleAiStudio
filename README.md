# Dateify 💘

**An AI-agent dating app.** You onboard, upload photos, and calibrate your personality in a chat. Your **AI agent** then swipes, matches, and goes on **virtual café dates** on your behalf — learning your voice and getting better over time.

- **Live backend:** https://dateify-jg2h.onrender.com (always-on, Render; also serves the app at `/` and the marketing site at `/site`)
- **Status:** code-complete for launch · revenue + production hardening on [PR #1](https://github.com/harsh147-github/dateify/pull/1)
- **Stack:** Node + Express + Claude (Anthropic) · vanilla JS webapp · Capacitor (Android) · file/Postgres store

> New here? Read [checkpoint.md](checkpoint.md) for full project state, then this file for production/deploy.

---

## Architecture

| Layer | Path | Role |
|---|---|---|
| Webapp (canonical) | `V2/Whatif_AutoDates (1)/webapp/` | All user screens (HTML + JS), served by the backend |
| Backend | `V2/Whatif_AutoDates (1)/backend/` | Express + Claude: auth, vision ingest, calibration, matchmaking, dates, **billing** |
| Android | `android/` + Capacitor | Packages the webapp into a signed APK/AAB |
| Agent memory | `agent-memory/` + `agent-soul.js` | Per-user "SOUL" (identity + learned facts + episodes) |

**Edit only** `V2/Whatif_AutoDates (1)/{webapp,backend}/`. Root `src/` + `base44/` are deprecated V1.

---

## Quick start (local dev)

```bash
cd "V2/Whatif_AutoDates (1)/backend"
npm install
cp .env.example .env      # add ANTHROPIC_API_KEY etc. (optional — runs in degraded mode without)
npm start                 # http://localhost:3000  (serves webapp + /api)
```
`localhost:3000` is **dev only**. Production is the Render URL above.

---

## Production features (built & verified)

### 💰 Revenue — Razorpay subscriptions
- **Free** = 1 agent date/day. **Premium ₹299/mo** = unlimited dates + "works while you sleep" auto-match + see-who-liked-you + priority.
- `entitlements.js` (provider-agnostic gating) + `billing.js` (Razorpay subs, **signature-verified webhook**, cancel). Premium is granted **only** by the webhook, never the client.
- Paywall: free users hitting the cap get a **402 → in-app Razorpay Checkout modal** (`webapp/billing.js`).
- Endpoints: `GET /api/billing/status` · `POST /api/billing/{subscribe,cancel,webhook}`.

### ⚙️ Self-running & self-adapting
- **Always-on** on Render: auto-restart on crash, `/api/health` probe, persistent disk, zero-downtime deploys + 1-click rollback.
- **Portable Docker image** (`backend/Dockerfile`): non-root, tini PID1, `HEALTHCHECK`, `/data` volume — runs on Render/Fly/VPS/K8s.
- **Self-adapting AI tokens** (`cost-guard.js`): free agents 40 calls/day, **premium 600**, and the global ceiling **auto-grows per paying subscriber** — capacity scales with revenue, a free user can never blow your bill.
- **Scale-ready:** Postgres store via `DATABASE_URL`; **Redis-shared rate limiting** via `REDIS_URL` (`ratelimit.js`); `helmet` security headers.

### 🛡️ Trust, safety & legal
- **AI photo moderation** (`moderation.js`): Claude-vision screens every upload; rejects explicit/minor/violent/illegal **before** storage (422).
- **18+ enforcement:** in-app age gate (`index.html`) **+ functional age verification** (`age-verify.js`, Claude-vision facial age estimation, `POST /api/age/selfie`) with a vendor hook for stronger assurance.
- **Legal pages:** `webapp/{privacy,terms,guidelines}.html` (GDPR/DPDP, AI/payment disclosures) — *templates; fill the placeholders + lawyer review before publishing*.
- **GDPR/DPDP erasure:** `POST /api/account/delete` wipes all user data + cancels billing.

### 🔭 Observability
- **Error tracking:** env-gated Sentry (`SENTRY_DSN` + `npm i @sentry/node`).
- **Health watchdog:** `npm run watchdog` (`scripts/health-watchdog.mjs`) — pollable by any scheduler/uptime monitor.
- **CI/CD:** `.github/workflows/ci.yml` — syntax + boot smoke test + audit, then **health-gated auto-deploy to Render** on `main`.

---

## Key commands

| Command | What |
|---|---|
| `npm start` (in backend) | Run the server locally |
| `npm run watchdog` | Health-check production (exit non-zero on failure) |
| `npm run android:keystore` | Generate the Play Store upload keystore (see below) |
| `npm run android:build:release` | Build the signed Android **AAB** |
| `docker build -t dateify backend/ && docker run -p 3000:3000 dateify` | Run the container anywhere |

Full ops detail: **[DEPLOYMENT.md](DEPLOYMENT.md)** · launch roadmap & priorities: **[PRODUCTION_READINESS.md](PRODUCTION_READINESS.md)**.

---

## 🚀 Go-live checklist (the human steps only you can do)

The code is done; these require **your** accounts/keys/legal identity. Tracked as a GitHub issue (your reminder).

1. **Merge [PR #1](https://github.com/harsh147-github/dateify/pull/1)** → Render auto-deploys (health-gated).
2. **Render env vars:** `ANTHROPIC_API_KEY`, `RAZORPAY_KEY_ID/SECRET/WEBHOOK_SECRET/PLAN_ID`. (Optional scale: `DATABASE_URL`, `REDIS_URL`, `SENTRY_DSN`.)
3. **Razorpay:** business account → create ₹299/mo plan → webhook → `…/api/billing/webhook` (subscription.* events).
4. **Legal:** fill placeholders in the legal pages, lawyer review, host on your domain.
5. **Keystore:** `KEYSTORE_PASSWORD=… npm run android:keystore` → **back up the `.jks` + passwords** → `npm run android:build:release`.
6. **Play Console:** $25 dev account → upload AAB → Data-safety + content rating + 18+ dating declaration → link Privacy URL → submit for review.

---

## Records
[checkpoint.md](checkpoint.md) · [CHANGELOG.md](CHANGELOG.md) · [RECORDS.md](RECORDS.md) · [DEPLOYMENT.md](DEPLOYMENT.md) · [PRODUCTION_READINESS.md](PRODUCTION_READINESS.md)
