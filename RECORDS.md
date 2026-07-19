# Dateify — Records Index

**Last updated:** 2026-07-02 (IST)  
**Current git HEAD:** `4a5cb595842d106f83cc30b53335fac2901c00c2` (`4a5cb59` — merge of PR #1: revenue + production launch readiness)

Master index of all project documentation, logs, and checkpoints.

---

## Start here (Claude Code / new session)

| Priority | File | Description |
|----------|------|-------------|
| 1 | [checkpoint.md](checkpoint.md) | Full context: architecture, APIs, paths, verify checklist |
| 2 | [CHANGELOG.md](CHANGELOG.md) | Dated list of every git change |
| 3 | [logs/DEVELOPMENT_LOG.md](logs/DEVELOPMENT_LOG.md) | Session narrative with timestamps |
| 4 | [logs/BUILD_LOG.md](logs/BUILD_LOG.md) | APK + Render deploy builds |

---

## Status & planning

| File | Description |
|------|-------------|
| [pending.md](pending.md) | Root pointer to V2 pending work |
| [V2/pending.md](V2/pending.md) | P0/P1 checklist, feedback log, test commands |
| [V2/docs/PROGRESS.md](V2/docs/PROGRESS.md) | V2 phase chronological progress |
| [V2/docs/TESTING.md](V2/docs/TESTING.md) | Web + emulator test procedures |

---

## Setup & deploy

| File | Description |
|------|-------------|
| [SETUP.md](SETUP.md) | Project setup |
| [MOBILE.md](MOBILE.md) | Mobile/Capacitor notes |
| [PLAYSTORE_BUILD.md](PLAYSTORE_BUILD.md) | Release signing |
| [render.yaml](render.yaml) | Render.com blueprint |
| [V2/DEPLOY.md](V2/DEPLOY.md) | Deploy notes |

---

## App-specific docs

| File | Description |
|------|-------------|
| [V2/Whatif_AutoDates (1)/README.md](V2/Whatif%20AutoDates%20(1)/README.md) | App architecture |
| [V2/Whatif_AutoDates (1)/backend/README.md](V2/Whatif%20AutoDates%20(1)/backend/README.md) | API reference |
| [V2/Whatif_AutoDates (1)/RECORDS.md](V2/Whatif%20AutoDates%20(1)/RECORDS.md) | Copy of this index (in app folder) |

---

## Runtime logs (server)

| Location | Description |
|----------|-------------|
| Render dashboard | `dateify-backend` service logs |
| `GET /api/health` | `claude`, `sms`, `email` flags |
| `GET /api/chatbot/stats` | Global brain session counts |
| `backend/.data/db.json` | Local dev persistence |
| `/var/data/` on Render | Production persistence + agent-memory |

---

## Key artifacts (with dates)

| Artifact | Path | Last known build |
|----------|------|------------------|
| Phone APK | `dist/android/Dateify.apk` | 2026-07-01 23:53 IST (release, stamp `2026-07-01 18:22`) + signed AAB |
| Webapp source | `V2/Whatif_AutoDates (1)/webapp/` | `21a0bab` |
| Backend source | `V2/Whatif_AutoDates (1)/backend/` | `21a0bab` |
| Live backend | https://dateify-jg2h.onrender.com | auto-deploy from `main` |
| GitHub | https://github.com/harsh147-github/dateify | `main` branch |

---

## Auto-logging

- **APK builds:** `scripts/build-android.mjs` appends to `logs/BUILD_LOG.md`
- **Git history:** `CHANGELOG.md` — update on significant releases
- **Sessions:** `logs/DEVELOPMENT_LOG.md` — append after major work blocks

---

*Keep this index updated when adding new doc or log files.*
