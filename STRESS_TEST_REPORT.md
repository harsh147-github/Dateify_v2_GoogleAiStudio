# Dateify — End-to-End Simulation & Stress-Test Report

**Date:** 2026-07-02 · **Build:** `main` @ `2bad8d4` (PR #1 merged) · **Tested by:** driving the real backend + reading the code paths
**Audience lens:** India-first, teen/20s, viral scale, "must work flawlessly"

Backend booted locally in stub mode (no `ANTHROPIC_API_KEY`/Twilio — the default when keys aren't set). Ran the 19-test suite, the 30-user simulation harness, then drove the real API end-to-end (OTP → ingest → calibration → compile → match → date → paywall → account delete) and a stress/abuse battery.

## What works well
- **19/19 unit tests pass**; **30-user / 180-date simulation** shows 0 self-matches, 0 same-gender matches, **0 PII leaks in candidate payloads**, and SOUL memory caps hold. The core matching engine is sound.
- Backend is **crash-resistant**: malformed JSON → 400, oversized body → 413, global IP rate-limit → 429, non-string inputs coerced. No unhandled exceptions across the whole abuse run; server stayed up.
- Paywall enforces correctly: free user gets exactly 1 date/day, 2nd date → **402 UPGRADE_REQUIRED** with upgrade info. No double-spend observed under 10 parallel requests (stub latency).
- Security headers present (HSTS, nosniff, X-Frame SAMEORIGIN). Age verification correctly **fails closed**.

---

## 🔴 Launch blockers (fix before any public traffic)

### B1. Entire app source + all users' PII served publicly over HTTP
`server.js:1406` — `app.use(express.static(path.join(__dirname, '..')))` serves the whole app parent folder. Confirmed reachable with HTTP 200:
- `/backend/server.js`, `/backend/store.js`, `/backend/package.json` — **full source code**
- `/agent-memory/memory.md` — **a real user's compiled profile: phone number, gender, appearance, personality**

Any `.env` placed in that tree (the documented local-run location) would be served too — leaking `ANTHROPIC_API_KEY`, Twilio, and Razorpay secrets. This is the single most severe issue.
**Fix:** remove line 1406; serve only `webapp/`. If specific shared assets are needed, mount them explicitly (`/assets`). Never serve `backend/` or `agent-memory/`.

### B2. Photo moderation silently turns OFF exactly when the app goes viral
`extractFromScreenshots` (`server.js:581-582`) returns a deterministic stub — **before** `moderation.moderateImages` (line 599) is ever called — whenever `!anthropic || allowPaid === false`. `allowPaid` is `costGuard.take()`, which returns false once the **per-user (40/day free) or global (8000/day) LLM budget** is exhausted. Consequences:
- When the global daily budget runs out during a traffic spike, **every** subsequent photo upload is stored with zero screening.
- An attacker can cheaply exhaust the global budget, then upload illegal/explicit content that bypasses the classifier.
- Deploying without a valid `ANTHROPIC_API_KEY` = no moderation at all, silently.

For an app targeting minors-adjacent young users at scale, this is a CSAM/illegal-content exposure. **Fix:** when a photo can't be moderated (no budget / model down), **fail closed** — hold the upload in a "pending review" state instead of accepting it. Never let cost-guard or a missing key skip the safety check.

### B3. Moderation also fails OPEN on any Claude error
`moderation.js:60-63` — on a thrown error (timeout, 429, 5xx from Anthropic) it returns `allowed: true`. Anthropic rate-limits/outages are routine at scale, so this is the same exposure as B2 via a second path. **Fix:** fail closed to the same pending-review queue.

### B4. No phone-number normalization → duplicate accounts, lost agents & subscriptions
Confirmed: the same Indian number in 4 forms creates **4 different accounts**:
```
+919876543210  -> usr_yu68awfvr
919876543210   -> usr_qplkjcie9   (new)
9876543210     -> usr_8rkkzfsbm   (new)
+91 98765 43210-> usr_kwqpd95nq   (new)
```
Indians routinely type their number with/without `+91` and spaces. A user who signs up one way and logs in another gets a **brand-new empty account** — losing their agent, matches, SOUL memory, and (worst) their **paid Premium subscription**. This will generate refund disputes and churn on day one. **Fix:** normalize to E.164 (`+91XXXXXXXXXX`) before keying users/challenges (libphonenumber, default region IN).

### B5. OTP request has no per-number throttle (SMS-bomb + Twilio cost abuse)
Confirmed: 8 rapid `request-code` calls to the same number all returned 200; only the global 120/min IP limit applies. `RESEND_MS = 30s` is defined and returned to the client as `resendIn` but **never enforced server-side**. An attacker can blast a victim with SMS and burn your Twilio balance. **Fix:** enforce a per-identifier cooldown (reuse the existing 30s `RESEND_MS`) and a daily cap per number, server-side.

---

## 🟠 High (fix in the first patch week)

### H1. Account deletion doesn't revoke the session
After `POST /api/account/delete` → `{deleted:true}`, the **same token still authenticates** (billing/status 200, can still start dates). The "deleted" user is effectively resurrected as a fresh free/trial user on the same token. Google Play's data-deletion requirement expects the session to die. **Fix:** delete all `sessions` rows for the user in the delete handler; return 401 thereafter.

### H2. Trial clock starts on a passive status read, not on active use
`entitlements.status()` → `canStartDate()` → `ensureTrial()`. Since `/api/billing/status` is a read the frontend hits on load, a brand-new user's **first status check already shows `plan: trial, daysLeft: 3`** — proving the 3-day countdown starts before they do anything. A user who signs up, browses, and returns in 4 days has silently burned the whole trial without a single date, hurting trial→paid conversion. The code's own comment says trials should begin "only on active use, never from hot read paths." **Fix:** call `ensureTrial()` only from the date gate, not from `status()`.

### H3. Real OTP delivery is unproven for the India launch
SMS/email are stubbed by default (codes only logged/`devCode`). With Twilio unconfigured in prod and `DATEIFY_NEVER_EXPOSE_CODE` unset, `devCode` could even be returned to clients. No phone-OTP path has been verified with a real provider, and Twilio A2P/DLT registration in India is non-trivial and slow to provision. **Fix:** provision + smoke-test Twilio (with Indian DLT sender registration) before launch; ensure `DATEIFY_NEVER_EXPOSE_CODE=1` in prod.

---

## 🟡 Medium (quality / trust / scale)

- **M1. Google Fonts loaded from CDN on every screen.** `fonts.googleapis.com` is fetched on all pages. In the packaged APK on a weak/no Indian network the branded "Pixelify Sans" pixel-art font won't load → the whole aesthetic degrades to fallback monospace, and it leaks user IPs to Google (DPDP concern). **Fix:** self-host/bundle the fonts in the APK.
- **M2. Free-tier double-spend race is latent.** No double-spend under stub latency, but the gate is check-then-act with an `await generateDate()` (multi-second with real Claude) between `canStartDate` and `recordDate`. Under real latency, parallel requests can each pass the gate. **Fix:** reserve the quota slot before the await (increment then refund on failure).
- **M3. No CSP.** Helmet runs with `contentSecurityPolicy: false`. With user-generated content flowing through the UI, there's no XSS containment. **Fix:** add a CSP allowing only self + `checkout.razorpay.com`.
- **M4. `Access-Control-Allow-Origin: *` alongside `Authorization`.** Auth is Bearer-token (not cookies) so it's not catastrophic, but any origin can call the API. **Fix:** set `DATEIFY_CORS_ORIGINS` to your real web origin in prod.
- **M5. 18+ gate is client-side localStorage self-attestation** and `DATEIFY_AGE_REQUIRED` (the real Claude selfie check) is OFF by default. Standard for the industry, but given the young target audience, turn on real age verification for launch.

---

## ⚠️ Product / positioning note
The stated goal is "every **teenager** and 20–30 year old." Dateify is an **18+ dating app** (Terms, age gate, moderation all assume adults). Marketing a dating product to under-18s is a legal and PR minefield in India and will fail Play Store review. Recommend framing the audience as **18–30** and keeping the under-18 block firm — a dating app that becomes popular with minors is the fastest way to get pulled from the store.

---

## Suggested fix order
1. **B1** (remove the static-serve of `..`) — one line, stops a full source+PII leak.
2. **B2 + B3** (moderation fails closed) — the safety guarantee the whole brand rests on.
3. **B4** (phone normalization) — prevents day-one account/subscription loss.
4. **B5 + H1** (OTP throttle, kill sessions on delete).
5. **H2, H3, then the Medium list.**

Nothing here is in the matching/agent core — that engine tested clean. The blockers are all in the edges: static file serving, the moderation/cost-guard interaction, identity (phone), and billing lifecycle. All are fixable without touching the parts that make the product special.
