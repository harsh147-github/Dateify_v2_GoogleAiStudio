# Dateify — Closed Beta (single always-on web instance)

Fastest way to get a **shareable link** in front of a small group. For the full
production/Play-Store path see [GO_LIVE.md](GO_LIVE.md).

## Deploy (Render, ~5 min)
1. Push to `main` (CI runs), then on Render create a **Web Service** from this repo
   — `render.yaml` defines a `dateify-beta` service that serves the API **and** the
   app UI same-origin (one instance, one URL).
2. Set env vars (Render dashboard):
   - `ANTHROPIC_API_KEY` — required (without it the agent is stubbed and photo
     uploads are held for review).
   - `DATEIFY_NEVER_EXPOSE_CODE=1`, `DATEIFY_ADMIN_TOKEN=<secret>`, `DATEIFY_MODERATION=1`.
   - Mount a disk; set `DATEIFY_DATA_DIR=/data` and `DATEIFY_MEMORY_DIR=/data/agent-memory`.
3. Validate locally first: `node scripts/deploy-beta.mjs --dry-run`.
4. After deploy: `GET https://<service>/api/health` → `{"ok":true}`; open
   `https://<service>/index.html` for the app.

## Share it
Send testers the URL. On Android they can "Add to Home Screen" for an app-like
shortcut while the Play Store build is in review.

## Read the feedback
Every screen has a floating **Feedback** button. Read submissions + the funnel:
```
curl https://<service>/api/admin/feedback -H "X-Dateify-Admin: <secret>"
curl https://<service>/api/admin/events   -H "X-Dateify-Admin: <secret>"
```

## Safety defaults for a public beta
Keep `DATEIFY_MODERATION=1`; consider `DATEIFY_AGE_REQUIRED=1`. Moderation
**fails closed** — if the classifier can't run, uploads are held as
`pending_review` rather than shown.
