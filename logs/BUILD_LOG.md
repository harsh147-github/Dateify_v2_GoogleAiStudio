# Build Log

APK, bundle, and deployment builds. Auto-appended by `scripts/build-android.mjs` on each run.

| Column | Meaning |
|--------|---------|
| **Timestamp** | Local machine time when build finished |
| **Type** | `apk-hosted`, `apk-debug`, `apk-phone`, `bundle-only` |
| **Git** | `HEAD` short hash at build time |
| **API** | `DATEIFY_API_URL` injected into APK |
| **Build stamp** | `DATEIFY_BUILD` in `mobile-env.js` |
| **APK size** | `dist/android/Dateify.apk` if packaged |

---

## Manual entries (pre-auto-log)

### 2026-06-17 20:48:38 IST — `e6541b8` — apk-hosted
| Field | Value |
|-------|-------|
| Command | `npm run android:apk:hosted` |
| API base | `https://dateify-backend.onrender.com` |
| Build stamp | `2026-06-17 15:18` (UTC at inject) |
| Bundles | `match.bundle.js` 593 KB, `cafe3d.bundle.js` 582 KB |
| APK path | `F:\Project-WhatIf\Dateify\dist\android\Dateify.apk` |
| APK size | ~21.4 MB |
| Notes | Post café-overlay fix + Sims face upgrade |

### 2026-06-17 20:42:33 IST — `cb63217` — apk-hosted
| Field | Value |
|-------|-------|
| Command | `npm run android:apk:hosted` |
| API base | `https://dateify-backend.onrender.com` |
| APK size | ~21.4 MB |
| Notes | First Sims + elite matching push |

---

## Render deploys (backend)

| Timestamp (IST) | Git | Trigger | URL |
|-----------------|-----|---------|-----|
| 2026-07-02 | `4a5cb59` | PR #1 merge → CI health-gated auto-deploy | https://dateify-backend.onrender.com |
| 2026-06-17 20:48+ | `e6541b8` | `git push origin main` | https://dateify-backend.onrender.com |
| 2026-06-17 20:42+ | `cb63217` | auto-deploy | same |
| 2026-06-17 20:08+ | `715ed20` | auto-deploy | same |
| 2026-06-17 19:39+ | `75fed3a` | auto-deploy | same |

Check live: `GET https://dateify-backend.onrender.com/api/health`

---

<!-- AUTO_BUILD_LOG_BELOW -->

### 22/6/2026, 22:51:35 IST — `a80d11b` — apk-hosted
| API | `https://dateify-backend.onrender.com` |
| Build stamp | `2026-06-22 17:21` |
| Variant | debug |
| Dist APK size | 21.36 MB |

### 1/7/2026, 20:25:08 IST — `f169392` — apk-hosted
| API | `https://dateify-backend.onrender.com` |
| Build stamp | `2026-07-01 14:54` |
| Variant | debug |
| Dist APK size | n/a |

### 1/7/2026, 23:53:39 IST — `2e29d6b` — release
| API | `https://dateify-backend.onrender.com` |
| Build stamp | `2026-07-01 18:22` |
| Variant | release |
| Dist APK size | 20.69 MB |
