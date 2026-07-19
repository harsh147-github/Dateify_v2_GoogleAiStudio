# Dateify — Deployment & Operations Runbook

**Goal:** a self-running, always-on production deployment you don't have to babysit — it survives crashes, scales with traffic, adapts AI spend to revenue, and ships tested code automatically. This doc is the single source of truth for *how Dateify runs in the real world*.

---

## 1. Where it lives (you are NOT on localhost)

| Environment | URL / location | Notes |
|---|---|---|
| **Production** | `https://dateify-jg2h.onrender.com` | Always-on. Render web service, auto-restarts on crash, health-checked. Serves the webapp + `/api`. |
| Local dev | `http://localhost:3000` | Only for development/testing. Not user-facing. |
| Mobile (APK) | `dist/android/Dateify.apk` | Capacitor wrapper pointing at the production API. |

> `localhost:3000` is a *dev sandbox*. Real users hit Render. The app is already hosted and always-on — this runbook is about making that deployment bulletproof and hands-off.

---

## 2. Hosting model

**Primary: Render** (`render.yaml` blueprint). Why it already satisfies "keep it somewhere safe, running smoothly":
- **Always-on** managed web service; **auto-restarts** the process if it crashes.
- **Health checks** at `/api/health` — Render pulls an unhealthy instance out of rotation.
- **Persistent disk** (`/var/data`, 1GB) for the file store + agent memory.
- **Zero-downtime deploys** + one-click rollback to any prior deploy.
- **TLS/HTTPS** terminated for you.

**Portable anywhere via Docker** (`backend/Dockerfile`) — the same image runs on Railway, Fly.io, a bare VPS, or Kubernetes:
- `node:20-slim`, **non-root** user, **tini** as PID 1 (clean SIGTERM → the store flushes on shutdown).
- Built-in container **HEALTHCHECK** hitting `/api/health` (the orchestrator restarts a wedged container).
- `/data` volume for persistence.

```bash
# Run the production image anywhere:
cd "V2/Whatif_AutoDates (1)/backend"
docker build -t dateify-backend .
docker run -d --restart=always -p 3000:3000 \
  -e ANTHROPIC_API_KEY=... -e RAZORPAY_KEY_ID=... -e DATABASE_URL=... \
  -v dateify-data:/data --name dateify dateify-backend
```
`--restart=always` makes Docker itself self-heal the container across reboots/crashes.

---

## 3. Data & persistence

- **Default:** atomic JSON file store on the mounted disk (`store.js`). Fine for a single instance.
- **Scale / multi-instance:** set `DATABASE_URL` → the same code transparently uses **Postgres** (Neon/Supabase/Render PG). Required before running more than one instance.
- **Backups (do before real revenue):** enable managed Postgres PITR/automated backups, store them off the primary, and run one restore drill. The file store has no backup — Postgres is the durable path.

---

## 4. Traffic & scaling

The app is **stateless-ready except two in-memory maps** (rate-limit + the session cache layer). To scale horizontally:
1. Move to **Postgres** (`DATABASE_URL`) — sessions already persist there.
2. Move rate-limiting to **Redis** (Upstash) so limits are shared across instances *(P1, see `PRODUCTION_READINESS.md`)*.
3. Increase Render instance count / size, or put instances behind a load balancer.
4. Serve the heavy 3D assets (`*.glb`, ~15MB + ~5.6MB) from a **CDN** (Cloudflare/Bunny) instead of Node — biggest latency + cost win.

Until then a single Render Starter instance comfortably handles early traffic; `/api/health` reports `poolSize` so you can watch load.

---

## 5. Self-healing & automated health

| Layer | Mechanism | State |
|---|---|---|
| Process crash | Render / `--restart=always` auto-restart | ✅ active |
| Wedged process | Docker `HEALTHCHECK` + Render health probe | ✅ active |
| Unhandled errors | `process.on('uncaughtException'/'unhandledRejection')` keep the server up; per-request errors return clean JSON | ✅ in `server.js` |
| AI / provider outage | Graceful fallback to deterministic stubs (cost guard) — users still get a response | ✅ active |
| Bad deploy | CI gate (`.github/workflows/ci.yml`) blocks broken code; one-click Render rollback | ✅ active |
| External watchdog | Uptime monitor (UptimeRobot/Better Stack) pinging `/api/health` → alerts you on downtime | ⏳ set up (free) |
| Scheduled auto-check + auto-PR fixes | A scheduled cloud agent that probes health and opens a PR if something regresses (review before merge) | ⏳ optional, see §8 |

> **Honest note on "auto-repair bugs":** nothing safely rewrites production code with zero review. What *is* real and set up here: crash→auto-restart, graceful degradation, a deploy gate, and (optionally) a scheduled agent that detects regressions and opens a **PR for your approval**. Auto-merging AI code straight to a live dating app is a foot-gun we deliberately avoid.

---

## 6. Self-adapting AI tokens (capacity scales with revenue)

`cost-guard.js` is now **plan-aware** so token budgets grow with paying users — exactly "accommodate more AI tokens for each agent as it gets popular":
- **Free** user agent: `DATEIFY_FREE_DAILY_LLM` (default 40 calls/day).
- **Premium** user agent: `DATEIFY_PREMIUM_DAILY_LLM` (default 600 calls/day) — paying users automatically get far more.
- **Global ceiling auto-grows:** `DATEIFY_GLOBAL_DAILY_LLM` base **+** `DATEIFY_GLOBAL_PER_PREMIUM` × (active premium subscribers). More paying users → higher global budget, automatically.
- A free user can never blow your bill; over-cap calls fall back to stubs instead of paying.
- **Stretch every token (P1):** enable Anthropic **prompt caching** on the big SOUL/system prompts (up to 90% off cached input) and route cheap steps to **Haiku** — see `PRODUCTION_READINESS.md` §2.6.

---

## 7. CI/CD pipeline (tested → live, hands-off)

`.github/workflows/ci.yml`:
1. On every push/PR: install, **syntax-check** all modules, **boot smoke test** (`/api/health` + `/api/billing/status` must respond), `npm audit`.
2. On push to **`main`** after the gate passes: trigger the **Render deploy hook**, then poll production `/api/health` until it reports `"ok":true` (fails the run if it doesn't go green).

**One-time setup:** add repo secret `RENDER_DEPLOY_HOOK_URL` (Render → service → Settings → Deploy Hook). Without it, Render's own `autoDeploy` still ships `main`.

**To ship the current revenue code to production:** merge this branch's PR into `main` → CI runs → Render deploys → health-gated. Set the `RAZORPAY_*` and `ANTHROPIC_API_KEY` env vars in the Render dashboard first (see `backend/.env.example`).

---

## 8. Optional: scheduled health-watchdog agent

For "automated checkup once in a while": a scheduled cloud agent (via the `/schedule` routine) can, e.g. every 6h, hit `/api/health`, sanity-check key endpoints, and if it finds a regression, open a **PR** with a proposed fix + ping you — so you review, not firefight. Set this up with `/schedule` when you want it (it bills per run).

---

## 9. Secrets (set in Render dashboard, never in git)

`ANTHROPIC_API_KEY` · `RAZORPAY_KEY_ID` / `_KEY_SECRET` / `_WEBHOOK_SECRET` / `_PLAN_ID` · `RESEND_API_KEY` · `TWILIO_*` · (optional) `DATABASE_URL`. Full list + descriptions in `backend/.env.example`. Enable MFA on Render, GitHub, Anthropic, and Razorpay.

---

## 10. Rollback

- **Render:** Dashboard → Deploys → pick a previous green deploy → "Redeploy". Instant.
- **Code:** `git revert <sha>` → push to `main` → CI redeploys.

---

## 11. Mobile (APK / Play Store)

### What's in the APK vs. what's on the server
The APK is a Capacitor shell that **bundles the web UI** (`www/`, synced from `webapp/`) and **calls the backend over HTTP**. So:
- **Backend changes** (payments, matching, entitlements, tokens) are **NOT in the APK** — they live on Render and reach every device automatically once deployed. No rebuild needed.
- **Frontend changes** (the paywall UI, `billing.js`, screens) **ARE in the APK** — every frontend change needs an APK rebuild + redistribution.

### Verified build recipe (Windows, 2026-07-01)
Prereqs on this machine: Android SDK at `%LOCALAPPDATA%\Android\Sdk`, **JDK 22** (Capacitor 8 needs source-release 21; Gradle 8.14.3 runs on JDK 22), root deps installed (`npm install`).

```bash
# local.properties MUST use forward slashes (backslashes are escape chars in .properties):
echo 'sdk.dir=C:/Users/<you>/AppData/Local/Android/Sdk' > android/local.properties

export JAVA_HOME="C:\\Program Files\\Java\\jdk-22"
export ANDROID_HOME="C:/Users/<you>/AppData/Local/Android/Sdk"

# Debug APK pointed at PRODUCTION (installable/sideloadable on any device):
node scripts/build-android.mjs --debug --sideload --api-base https://dateify-jg2h.onrender.com
cp android/app/build/outputs/apk/debug/app-debug.apk dist/android/Dateify.apk
```
**Base-URL rules:** a **release** build (no `--sideload`) now defaults to the production backend `https://dateify-jg2h.onrender.com` even with no flags, so a release APK/AAB can never ship pointing at nothing; `--api-base` / `DATEIFY_API_URL` still override it. A `--sideload` debug build defaults to an **empty API → offline mock mode**, so for a sideloadable *real-backend* test APK you must pass `--api-base`. Either way, verify the bundle after building: `assets/public/mobile-env.js` inside the APK must show `DATEIFY_API_BASE = 'https://dateify-jg2h.onrender.com'`, and `assets/public/billing.js` must be present. The build also prints a loud warning if a release ends up with a non-HTTPS base.

Current build: `dist/android/Dateify.apk` (~21.7 MB, stamp `2026-07-01`), production-pointed, paywall bundled — installable on any Android device today (Settings → allow install from this source).

### Signed release build (Play Store artifacts) — DONE
The release signing config reads `android/keystore.properties` (gitignored) → a release keystore `android/app/dateify-release.jks` (gitignored, RSA-2048, 10000-day validity).

```bash
export JAVA_HOME="C:\\Program Files\\Java\\jdk-22"
node scripts/build-android.mjs --api-base https://dateify-jg2h.onrender.com   # release variant, signed
```
Produces (staged into `dist/android/`):
- **`Dateify.aab`** (~19.8 MB) — upload THIS to Play Console.
- **`Dateify-release.apk`** (~20 MB) — signed, for direct distribution/testing.

Upload key cert (this is your **upload key** — enroll in Play App Signing so Google manages the app signing key and a lost upload key is recoverable):
`SHA-256: 9B:47:AD:7E:E4:7F:6D:CF:7C:4C:F7:94:4A:25:F5:39:9C:58:87:F6:50:C2:C8:5B:D6:2C:11:A3:8A:6C:76:07`

⚠️ **The keystore + its password are the ONE thing that cannot be regenerated.** Back up `android/app/dateify-release.jks` and the password (in `android/keystore.properties`, gitignored) somewhere safe (password manager). Losing them means you can't ship app updates without Play App Signing key reset.

### Play Store path

1. Build the signed release: `npm run android:build:release` (Capacitor → AAB). Windows can build Android (not iOS).
2. Generate an upload keystore; keep it + passwords safe (loss = can't update the app).
3. Play Console: create the app, complete the **Data safety** form, **content rating** (dating = mature), **target audience 18+**, and the **dating-app declaration** Google requires.
4. Billing: Play requires **Google Play Billing** for digital goods sold in-app. Plan = web subscriptions via Razorpay now; for the Android build either gate purchases to the web flow or integrate Play Billing to avoid policy rejection (see `PRODUCTION_READINESS.md` §4).
5. Legal pages (Privacy/Terms) must be live URLs before submission.

---

## Quick reference
- Health: `GET /api/health` → `{ ok, claude, store, billing, cost{ freeMax, premiumMax, globalMax }, … }`
- Plan/paywall: `GET /api/billing/status`, `POST /api/billing/subscribe`, `POST /api/billing/webhook`
- Data erasure: `POST /api/account/delete`
- Full launch gaps & priorities: **`PRODUCTION_READINESS.md`**
