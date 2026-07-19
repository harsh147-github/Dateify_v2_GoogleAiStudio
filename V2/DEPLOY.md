# Dateify — Going Live (real backend + real AI + real OTP)

This turns the app from "offline mocks on the phone" into a real product:
- **Real Claude AI** for the calibration chat AND photo/type vision → `memory.md`
- **Real SMS/email OTP** delivery (Twilio + Resend)
- **Hosted backend** the APK talks to from any network

You only have to do this once. After it's live, rebuilding the APK is one command.

---

## 0. What you need (create these accounts)

| Service | Why | Where | Cost |
|--------|-----|-------|------|
| **Anthropic** | Real chat + photo vision | https://console.anthropic.com → API Keys | pay-as-you-go |
| **Twilio** | Real SMS codes | https://console.twilio.com | pay-as-you-go (+ a number) |
| **Resend** | Real email codes | https://resend.com | free tier ok |
| **Render** | Host the backend | https://render.com | free (ephemeral) or Starter $7/mo (persistent) |
| **GitHub** | Render deploys from a repo | https://github.com | free |

Grab these values as you go:
- `ANTHROPIC_API_KEY` (starts `sk-ant-…`)
- `TWILIO_ACCOUNT_SID` (`AC…`), `TWILIO_AUTH_TOKEN`, and a `TWILIO_FROM_NUMBER` (`+1…`) you buy in Twilio
- `RESEND_API_KEY` (`re_…`)

---

## 1. Push the project to GitHub

If it isn't already a git repo:

```powershell
cd F:\Project-WhatIf\Dateify
git init
git add .
git commit -m "Dateify app + backend"
```

Create an empty repo on GitHub, then:

```powershell
git remote add origin https://github.com/<you>/dateify.git
git push -u origin main
```

---

## 2. Deploy the backend on Render

1. Render → **New → Blueprint** → connect your GitHub repo.
2. Render reads `render.yaml` and creates the **dateify-backend** web service.
   - On the **free** tier: open `render.yaml` and delete the `disk:` block first (free has no disk; data resets on redeploy — fine for testing).
3. After it creates, open the service → **Environment** → add the secret values:
   - `ANTHROPIC_API_KEY`
   - `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`
   - `RESEND_API_KEY`, `RESEND_FROM` (use `Dateify <onboarding@resend.dev>` until you verify a domain)
4. Click **Deploy**. When it's live you get a URL like `https://dateify-backend.onrender.com`.

**Verify it:** open `https://dateify-backend.onrender.com/api/health` — you should see:

```json
{ "ok": true, "claude": true, "sms": true, "email": true, ... }
```

If `claude/sms/email` are `false`, that env var isn't set correctly.

> Prefer Railway or Fly? The backend also ships a `Dockerfile` — point any container host at `V2/Whatif_AutoDates (1)/backend`, set the same env vars, mount a volume at `/data`.

---

## 3. Build the APK pointed at your live backend

```powershell
cd F:\Project-WhatIf\Dateify
$env:DATEIFY_API_URL = "https://dateify-backend.onrender.com"
npm run android:apk:hosted
```

Output: `dist\android\Dateify.apk`. Send it to your phone and install. Now:
- Login sends a **real** OTP by SMS/email.
- Photo upload runs **real Claude vision** → structured features in `memory.md`.
- The calibration chat is **real Claude** — natural, human replies.
- Screen 5.5 matching uses the live engine, and café dates read your real matches.

To go back to an offline build, just run `npm run android:apk` (no `DATEIFY_API_URL`).

---

## 4. (Optional) Test the real backend locally first

```powershell
cd "F:\Project-WhatIf\Dateify\V2\Whatif_AutoDates (1)\backend"
copy .env.example .env       # then edit .env and paste your keys
npm install                  # installs twilio + resend + anthropic
npm start
```

Visit http://localhost:3000/api/health to confirm what's wired.
For the phone over Wi-Fi instead of hosting: `npm run android:deploy` (uses your PC's LAN IP).

---

## Notes / gotchas

- **Twilio trial accounts** can only send to *verified* numbers and prefix messages with "Sent from a trial account". Upgrade to send to anyone.
- **Resend** without a verified domain can only send from `onboarding@resend.dev` and to your own address. Verify a domain to email real users.
- **Anthropic model**: defaults to `claude-sonnet-4-5`. If the API rejects it, set `DATEIFY_MODEL` to the exact model id from your Anthropic dashboard.
- **Render free tier sleeps** after inactivity — the first request after idle takes ~30s to wake. Starter tier stays warm.
- Codes are only ever returned in the API response when a channel has **no** provider configured (so testing works); once Twilio/Resend are set, codes are delivered for real and never leaked. Force this with `DATEIFY_NEVER_EXPOSE_CODE=1`.
