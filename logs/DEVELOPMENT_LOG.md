# Development Log

Chronological session record for Dateify. All times **IST (UTC+5:30)** unless noted.

---

## 2026-07-02 — PR #1 merged to main + records sync

| Time | Event |
|------|-------|
| — | Merged **PR #1** (`claude/gallant-sammet-d02040`, 15 commits) → `main` as `4a5cb59`; CI was green (19 tests + boot smoke); merge triggers health-gated Render auto-deploy |
| — | Synced records: `checkpoint.md`, `CHANGELOG.md`, `RECORDS.md`, `CLAUDE.md`, pending/V2 pointers updated to `4a5cb59` |

**Outcome:** Everything on `main`; app is launch-ready pending Razorpay/Sentry/Postgres env config (see checkpoint §14).

---

## 2026-06-30 → 07-02 — Revenue + launch readiness (PR #1 branch)

| Date | Event |
|------|-------|
| 06-30 | `c3629cb` Revenue system (Razorpay ₹299/mo, entitlements, 402 paywall) · `51b3b29` launch-blockers (photo moderation, legal pages, 18+ gate, Sentry, watchdog) |
| 06-30 | `3d8785f` Claude-vision age verification + release-signing tooling · `3e90377` scale hardening (helmet, Redis rate-limit) · `81ff7e6` multi-instance + multer 2.x · `390951a` India/DPDP legal defaults |
| 06-30 | `69aeba3` account/settings UI + health monitor + web API-base fix · `9b26382` critical-path tests gate CI · `f169392` engine + SOUL tests |
| 07-01 | `2e29d6b` production-pointed APK (stamp `2026-07-01 18:22`) · `5c912ac` signed AAB · `686da4f` 30-user simulation harness |
| 07-02 (early IST) | `dd02ed7` 3-day free trial · `21a0bab` ragdolls removed on Screens 5.5+6, terminal dialogue |

---

## 2026-06-22 / 06-24 — Agent SOUL + autonomous-launch hardening

| Date | Event |
|------|-------|
| 06-22 | `bbb33d2` backend DoS hardening · `42ee8b8` gradlew absolute path · `baf1503` **Agent SOUL** · `a80d11b` memory keyed by device id (APK build 22:51 IST) |
| 06-24 | `369e1df` SOUL seeded from calibration chat · `367b681` cost caps, login binding, background matchmaking · `2f03fe7` env-gated Postgres store |

---

## 2026-06-17 — Full day (major build + polish)

### Session A — 17:13–17:33 IST — Initial scaffold & deploy
| Time | Event |
|------|-------|
| 17:13 | Commit `9b6fd44` — Dateify app + backend, 3D match, OTP, deploy config |
| 17:27 | Commit `400749c` — Consolidated app + backend |
| 17:28 | Commit `9f26437` — Gitignore secrets/scratch files |
| 17:33 | Commit `a8646c4` — Render blueprint: quoted paths for `Whatif_AutoDates (1)` folder |

**Outcome:** Repo on GitHub; Render blueprint ready for `dateify-backend.onrender.com`.

---

### Session B — 17:57–18:36 IST — 3D scenes & matching
| Time | Event |
|------|-------|
| 17:57 | Commit `1e48cf6` — Photo picker fix; deeper vision extraction |
| 18:24 | Commit `2d2620f` — Deeper café dates; bedroom agent; Claude-ranked matches |
| 18:25 | Commit `4af84a3` — Rebuild `match.bundle.js` |
| 18:36 | Commit `d26f1c6` — Screen 6: `cafe3d.js`, `cafe.glb`, seated agents |

**Outcome:** Screen 5.5 and 6 have Three.js; bundles for Android WebView.

---

### Session C — 19:21–19:39 IST — Stress test & photo fix
| Time | Event |
|------|-------|
| 19:21 | Commit `f441597` — Chatbot Q&A fix; photo authenticity; café/bedroom 3D polish |
| 19:39 | Commit `75fed3a` — `EXTRACTION_FAILED` fix: `sharp` + client compression + batching |

**User issue:** 8 phone photos failed ingest.  
**Root cause:** Base64 > Claude vision limit (~5 MB/image).  
**Fix verified:** Batch processing + resize.

---

### Session D — 20:00–20:08 IST — Chat intelligence
| Time | Event |
|------|-------|
| 20:00 | Commit `795eb8d` — `chat-training.js` (natural dating-app voice) |
| 20:08 | Commit `715ed20` — `global-chatbot.js` (all users feed shared brain) |

**User issue:** Calibration chatbot sounded robotic / AI-like.  
**Approach:** Few-shot training + global distill every 3 sessions (prompt learning, not fine-tune).

---

### Session E — 20:42–20:48 IST — Sims polish & elite matching
| Time | Event |
|------|-------|
| 20:42 | Commit `cb63217` — Sims agents, elite pipeline, opener bans (first pass) |
| 20:48 | Commit `e6541b8` — Café 2D overlay bug; Sims face upgrade; hard chat scrub |

**User feedback (screenshots):**
- Chat still repeating "pickup line / profile did the job"
- Bedroom: teal blob, dark room, stuck camera, "booting match engine"
- Café: lame 2D capsules on top of 3D, "let's find my person", too many matches

**Fixes applied:**
| Issue | Resolution |
|-------|------------|
| Repetitive openers | Server + client ban list; brain purge; Claude-first opener with retry |
| Old UI on phone | User on pre-fix APK — rebuild + build stamp added |
| Café capsules | 2D `#scene` was above 3D canvas — hidden in `mode-3d`; stub DOM agents |
| Low-effort agent | `sims-agent.js` rewrite: toon faces, user look from `readUserLook()` |
| Too many matches | `matchmaking.js`: compat ≥76, max 3; café vibeTh 78, 3 rounds |

**APK build (hosted):** 2026-06-17 ~20:48 IST — stamp `build 2026-06-17 15:18` (UTC injected at build)  
**Output:** `dist/android/Dateify.apk` (~21.4 MB)

---

### Session F — 2026-06-17 (evening) — Documentation & records
| Time | Event |
|------|-------|
| — | Created `CHECKPOINT.md` — full handoff for Claude Code |
| — | Created `CHANGELOG.md`, `RECORDS.md`, `logs/*` |
| — | Updated `V2/docs/PROGRESS.md`, `pending.md` |
| — | `build-android.mjs` auto-appends to `logs/BUILD_LOG.md` |

---

## Architecture decisions (logged)

| Date | Decision | Rationale |
|------|----------|-----------|
| 2026-06-17 | Pre-bundle Three.js to IIFE | Android WebView ESM unreliable |
| 2026-06-17 | `webapp/` canonical; parent `chat.js` legacy | APK syncs webapp only |
| 2026-06-17 | Elite-only matches (max 3) | Product differentiation — not "everyone matches" |
| 2026-06-17 | Procedural Sims toon vs GLB avatars | No extra APK size; code-driven from user data |
| 2026-06-17 | Global brain in `db.json` on `/var/data` | Cross-user prompt learning on Render disk |

---

## User testing notes (cumulative)

| Date | Note |
|------|------|
| 2026-06-17 | Samsung phone — install APK via WhatsApp |
| 2026-06-17 | Must uninstall old APK before new install |
| 2026-06-17 | Verify build stamp in live café header |
| 2026-06-17 | Render backend: `https://dateify-backend.onrender.com` |
| 2026-06-17 | SMS OTP not wired; email OTP works in dev |

---

*Append new sessions at the top of the latest date section.*
