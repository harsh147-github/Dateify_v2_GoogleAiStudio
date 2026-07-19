# Dateify — Production Readiness & Revenue Roadmap

**Created:** 2026-06-29 · **Owner:** Harsh · **Goal:** Take Dateify from "working demo" to a paid, public, revenue-generating product that runs continuously and safely for real users worldwide.

> This is a production engineer's launch plan. It is grounded in (a) a direct audit of this codebase and (b) 2026 best-practice research (sources at bottom). Items are tagged **P0** (launch-blocker — cannot charge money / accept the public without it), **P1** (needed within weeks of launch), **P2** (scale / polish).

---

## 0. TL;DR — Can we launch and charge money today?

**No — not yet, and three blockers are legal/financial, not just technical:**

1. **There is no payment system at all.** No Stripe/Razorpay, no checkout, no subscriptions, no entitlement gating. → **Zero revenue is possible until this is built.** (P0)
2. **No age verification or legal pages.** A dating app is an 18+, regulated category. Without age assurance + Privacy Policy + Terms + a data-deletion path you cannot legally operate in the EU/UK/Australia and you'll be rejected/removed from the App Store & Play Store. (P0)
3. **No error tracking, monitoring, or alerting, and state lives in one process.** If it crashes at 2am you won't know, and rate-limit/session state is in-memory (breaks the moment you run 2 instances). (P0/P1)

**The good news:** the core product *works*, and the foundations are more mature than a typical prototype — OTP auth with persisted sessions, a cost guard on the AI bill, a drop-in Postgres store, a health check, a Render blueprint, and a real per-user AI-agent memory model. The gap is the commercial + operational shell around a working core.

---

## 1. What already works (audited, 2026-06-29)

| Area | Status | Evidence |
|------|--------|----------|
| Core product flow | ✅ Working | onboard → photos → calibrate → match → café date renders end-to-end; live backend healthy |
| AI integration | ✅ Working | Claude `claude-sonnet-4-5`, `/api/health` reports `claude:true` in prod |
| **Per-user AI agent** | ✅ Working | `agent-soul.js` — SOUL (identity) + MEMORY (learned) + EPISODES (anti-repetition), keyed per user |
| Auth | ✅ Basic | OTP via email (Resend) / SMS (Twilio); bearer-token sessions persisted in store |
| Cost guard | ✅ Working | `cost-guard.js` — per-user (150) + global (8000) daily LLM caps, graceful stub fallback |
| Persistence | ✅ Dual | `store.js` — atomic JSON file **or** Postgres (`DATABASE_URL`), same interface |
| Rate limiting | ⚠️ In-memory | custom per-IP limiter — works on 1 instance only |
| CORS / headers | ✅ Basic | origin allowlist, Referrer-Policy |
| Deploy | ✅ Render | blueprint + `/api/health` healthcheck + 1GB disk + autoDeploy |

---

## 2. Gap analysis & prioritized roadmap

### 2.1 💰 Revenue system — **P0, the headline blocker**

Nothing exists today. To charge money you need the full loop: *plans → checkout → webhook-confirmed entitlement → feature gating → billing portal → dunning*.

- [ ] **Pick a provider & region** (decision needed — see §4). Stripe (global) or Razorpay (India-first, supports UPI).
- [ ] Define plan tiers + a **freemium boundary** (e.g. Free = 1 agent date/day; Premium = unlimited dates, priority matching, "works while you sleep" auto-match, see-who-liked-you).
- [ ] Server: `/api/billing/checkout` (create Checkout Session) + `/api/billing/portal` (manage/cancel).
- [ ] Server: **webhook endpoint with signature verification.** Grant access on webhook-confirmed `subscription.active`, **never** on "checkout succeeded" alone. Store `customerId`, `subscriptionId`, `status`, `currentPeriodEnd` on the user.
- [ ] `entitlements.js` middleware: `requirePlan('premium')` gates premium routes; free users get the free-tier experience, not an error.
- [ ] Handle the full lifecycle: upgrade, downgrade, cancel, **failed payment / dunning**, refund.
- [ ] Frontend: pricing screen, paywall component, "manage subscription" link, upgrade nudges at the free-tier limit.
- [ ] Tax/invoicing: enable Stripe Tax or Razorpay GST; keep records for accounting.

> Best practice (Stripe): *"grant access based on webhook-confirmed subscription state, not on successful Checkout alone."* Store customer/subscription IDs so app + billing stay consistent.

### 2.2 ⚖️ Legal & Trust-&-Safety (dating app = regulated) — **P0**

This is not optional for a dating app and gates store approval.

- [ ] **Age assurance (18+).** Self-declaration is no longer defensible under UK Online Safety Act (Ofcom, deadline July 2025), EU DSA, and Australia. Use a vendor (Veriff / Shufti / iDenfy / Stripe Identity) for facial age estimation or ID check. Fines up to **10% of global revenue or £18M** for UK non-compliance.
- [ ] **Privacy Policy + Terms of Service + Community Guidelines** (publish before launch).
- [ ] **GDPR/DPDP rights**: data export + **account & data deletion** endpoint. Photos & face data are GDPR Article 9 "special category" — collect minimum, store encrypted, define retention.
- [ ] **Content & photo moderation**: screen uploaded photos (nudity/CSAM/illegal) — use a moderation API; CSAM scanning is legally mandatory.
- [ ] **Safety features**: report/block users, harassment handling, abuse escalation path.
- [ ] Cookie/consent banner for the web build (EU).

### 2.3 🔭 Observability & Maintenance — **P0/P1**

- [ ] **Error tracking** (Sentry) on backend + frontend — capture exceptions with stack traces. (P0)
- [ ] **Uptime monitoring + alerting** (UptimeRobot/Better Stack hitting `/api/health`; page/email/SMS you on downtime). (P0)
- [ ] **Centralized structured logs** with request IDs (pino → Better Stack/Datadog/Logtail). (P1)
- [ ] **Metrics dashboard**: request rate, latency, error rate, Claude spend/day, signups, conversions. (P1)
- [ ] **Status page** for users. (P2)
- [ ] **Runbooks**: "backend down", "Claude API down", "DB full", "bill spiking" — what to do. (P1)

### 2.4 🗄️ Data, Backups & Durability — **P0/P1**

- [ ] **Switch prod to Postgres** (`DATABASE_URL`) — the adapter exists; flip it on. The file+disk store is a single-instance SPOF and loses data on disk failure. (P0 before real users)
- [ ] **Automated DB backups + tested restore** (Neon/Supabase/Render PITR). Store backups *off* the primary. Do a real restore drill once. (P0)
- [ ] Move the KV-on-Postgres toward real tables for `users`/`subscriptions`/`agents` as you scale (indexes, queries, reporting). (P2)
- [ ] Define data retention & purge for stale anon buckets. (P1)

### 2.5 🔐 Security hardening — **P0/P1**

- [ ] **`helmet`** for security headers (CSP, HSTS, etc.). (P1)
- [ ] **Signed/rotated session tokens** — current tokens are random opaque strings; move to signed JWT + refresh, or keep opaque but add rotation + server-side revoke list. The code itself flags this as a prod TODO. (P1)
- [ ] **Secrets management** — keys are env vars in Render today (ok to start); ensure no secret is ever in client bundles or git. Add secret scanning. (P0 verify)
- [ ] **Upgrade vulnerable deps**: `multer@1.x` → `2.x` (npm flags 1.x CVEs); bump `@anthropic-ai/sdk@0.27` (very old). Add `npm audit` to CI. (P1)
- [ ] Enforce HTTPS-only + HSTS (Render gives TLS; add the redirect/headers). (P1)
- [ ] **MFA** on your Render/GitHub/Anthropic/Stripe accounts. (P0 — operational)
- [ ] Per-route input validation (zod) + body-size limits (1mb limit already present). (P1)

### 2.6 🚦 Traffic, scaling & cost-at-scale — **P1/P2**

- [ ] **Make the app stateless** so you can run >1 instance: move rate-limit + session cache to **Redis** (Upstash). Today both are in-process. (P1 — required before horizontal scaling)
- [ ] **Serve heavy static assets off a CDN** (Cloudflare/Bunny). The bedroom GLB is ~15MB and café ~5.6MB — serving those through Node is slow and expensive. This is also your biggest perceived-load win. (P1)
- [ ] **Autoscaling / multiple instances** behind Render's LB once stateless. (P2)
- [ ] **AI cost controls beyond the guard:**
  - [ ] Turn on **prompt caching** for the big system prompts / SOUL context — up to 90% off cached input tokens. (P1 — direct margin)
  - [ ] Use **Haiku** for cheap steps (stub-like replies, classification) and Sonnet only where quality matters; consider **Batch API** (50% off) for background auto-match dates. (P1)
  - [ ] Per-plan AI budgets (free users get tighter caps than premium) — ties cost to revenue. (P1)
  - [ ] Upgrade model: current `claude-sonnet-4-5` → evaluate `claude-sonnet-4-6` / `claude-haiku-4-5` for price/quality. (P2)
- [ ] Load test the date/match endpoints (k6) to find the breaking point before users do. (P2)

### 2.7 🚀 Delivery: CI/CD, tests, environments — **P1**

- [ ] **CI pipeline** (GitHub Actions): `node --check`, `npm audit`, lint, tests, build on every PR. Today `autoDeploy:true` ships straight to prod with **no gate**. (P1 — risky)
- [ ] **Automated tests** — there are none. Start with the money paths: auth, webhook → entitlement, cost guard, store. (P1)
- [ ] **Staging environment** mirroring prod (separate DB + Stripe test mode) to test before prod. (P1)
- [ ] Health/readiness already exists (`/api/health`) — good. Add a deploy smoke test. (P2)

### 2.8 📈 Growth & analytics — **P1/P2**

- [ ] Product analytics (PostHog) — funnel: signup → calibrate → first match → paywall → subscribe; track activation & churn. (P1)
- [ ] Conversion instrumentation around the paywall (where do free users drop?). (P1)
- [ ] Transactional emails: welcome, "you have a new match", receipt, renewal, win-back. (P2)
- [ ] App Store / Play Store listing assets + dating-category compliance review. (P1 if shipping mobile)

### 2.9 🧠 Dating-Agent Conversational Fidelity & Voice Alignment — **P0/P1**

Generic AI assistants destroy dating engagement by sounding overly polite, preachy, and robotic. Prioritize calibrating and verifying the voice engine.

- [ ] **Strict Banter Enforcement:** Ensure model prompt injection includes negative rules (no "That's a great question!", no "I appreciate your response", no ending every sentence with a question). (P0)
- [ ] **Brevity Filters:** Force sentences to be extremely short (1 sentence max, 3-8 words), low-caps, with minimal formal punctuation to mirror real Hinge chat stages. (P0)
- [ ] **Safety & Interception Guard:** Fully test the toxic/unsafe chat classifiers to instantly intercept bad actors before sending payloads to LLMs, conserving costs and preventing offensive output. (P0)
- [ ] **Prompt Caching on Voice Rules:** Cache the heavy dating-style system instructions and Hinge transcripts using Anthropic or Gemini prompt caching to keep latency and bills low. (P1)
- [ ] **Fine-Tuning/Specialized Weights:** Explore plugging in fine-tuned models trained explicitly on Hinge/Tinder chat screenshots (e.g. customized OpenHermes/OpenClaude variants) to run native dating banter. (P2)

---

## 3. Suggested execution order (the critical path to first paid user)

**Milestone A — "Legal to operate"** (P0): age verification + Privacy/Terms + data-deletion + photo moderation.
**Milestone B — "Can take money"** (P0): provider decision → checkout → webhook → entitlements → paywall → billing portal.
**Milestone C — "Safe to leave running"** (P0/P1): Sentry + uptime alerting + Postgres + backups + restore drill.
**Milestone D — "Won't fall over under load"** (P1): Redis for sessions/rate-limit + CDN for assets + prompt caching + CI/tests + staging.
**Milestone E — "Grows"** (P1/P2): analytics, lifecycle emails, autoscaling, model/cost tuning.

A and B can proceed in parallel. C should land before any paid marketing push.

---

## 4. Decisions needed from you (gate the revenue build)

1. **Payment provider & primary market** — Stripe (best global coverage, cards) vs **Razorpay** (India-first, UPI/netbanking, GST). Who/where are the first paying users?
2. **Pricing & tiers** — what's free vs premium, and the price point (e.g. ₹299/mo or $7.99/mo)?
3. **Mobile vs web first** — App Store/Play Store add dating-category review + their own billing rules (stores often require *their* in-app purchase for digital goods, 15–30% cut); web/Stripe avoids that cut. This changes the billing architecture.

---

## Sources (2026 best-practice research)
- [SaaS Launch Checklist 2026 — supastarter](https://supastarter.dev/blog/saas-launch-checklist-2026) · [SaaS Security Checklist 2026 — Peiko](https://peiko.space/blog/article/saas-security-checklist-before-launch) · [Production Readiness — OpsLevel](https://www.opslevel.com/resources/production-readiness-in-depth)
- [Build a subscriptions integration — Stripe](https://docs.stripe.com/billing/subscriptions/build-subscriptions) · [Integrate SaaS on Stripe](https://docs.stripe.com/saas) · [Freemium pricing — Stripe](https://stripe.com/resources/more/freemium-pricing-explained)
- [Age verification for dating apps — Shufti](https://shuftipro.com/blog/age-verification-for-dating-apps/) · [Age assurance for online dating — Veriff](https://www.veriff.com/identity-verification/age-assurance-online-dating) · [Privacy on dating sites — GDPR Local](https://gdprlocal.com/privacy-dating-sites-and-apps/)
- [Anthropic API pricing & caching 2026 — Finout](https://www.finout.io/blog/anthropic-api-pricing) · [Cut LLM costs with prompt caching — ProjectDiscovery](https://projectdiscovery.io/blog/how-we-cut-llm-cost-with-prompt-caching)
- [Scaling Node.js to millions — DEV](https://dev.to/m-a-h-b-u-b/scaling-nodejs-applications-to-millions-of-users-a-practical-guide-3mpm) · [Node.js scalability — Netguru](https://www.netguru.com/blog/node-js-scalability)
