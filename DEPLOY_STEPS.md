# Dateify — Deploy it, step by step

Follow these in order. **Phase 1 alone puts a working app on real phones** (via the
web/PWA). Phases 2–4 add revenue, a public website URL, and the Play Store.

Time: Phase 1 ≈ 20–30 min. You need a laptop + your phone.

---

## PHASE 1 — Get the app LIVE (real people can use it on their phones)

### Step 1 — Get your Anthropic (Claude) API key  → powers the AI
1. Go to **console.anthropic.com** → sign up / log in.
2. Left menu → **Plans & Billing** → add a payment method and a little credit (e.g. $10 to start).
3. Left menu → **API Keys** → **Create Key** → name it "dateify" → **Copy** the key (starts `sk-ant-...`).
4. Paste it into a notes file for a minute. You'll use it in Step 4.

### Step 2 — Get an email-login key (Resend)  → so strangers can receive their login code
*(Email is far easier than SMS. You can add Twilio SMS later.)*
1. Go to **resend.com** → sign up.
2. Left menu → **API Keys** → **Create API Key** → copy it (starts `re_...`).
3. For now you can send from Resend's test address. Later, to send from your own
   domain, add it under **Domains** and verify the DNS records.
4. Note two values for Step 4:
   - `RESEND_API_KEY` = the `re_...` key
   - `RESEND_FROM` = `Dateify <onboarding@resend.dev>` (change to your domain later)

### Step 3 — Make an admin secret (for reading feedback)
- Make up any long random string, e.g. `dateify_admin_9f3k2p...`. Note it as
  `DATEIFY_ADMIN_TOKEN`. (Used to read `/api/admin/feedback`.)

### Step 4 — Deploy the backend on Render
1. Go to **render.com** → **Sign up with GitHub** (easiest — it can see your repo).
2. Top right → **New +** → **Blueprint**.
3. Connect / pick the **`harsh147-github/dateify`** repo → Render reads `render.yaml`
   and shows one service called **`dateify`**. Click **Apply**.
4. It will start building. Before/after the first build, open the service →
   **Environment** → add these (the ones marked "sync:false" in the blueprint):
   - `ANTHROPIC_API_KEY` = your `sk-ant-...` (Step 1)
   - `RESEND_API_KEY` = your `re_...` (Step 2)
   - `RESEND_FROM` = `Dateify <onboarding@resend.dev>` (Step 2)
   - `DATEIFY_ADMIN_TOKEN` = your admin secret (Step 3)
   *(Leave Twilio/Razorpay blank for now — the app runs fine without them.)*
5. Save → Render redeploys. Wait for **"Live"** (green).
6. Note your URL — it looks like **`https://dateify.onrender.com`** (or `dateify-xxxx.onrender.com`).

### Step 5 — Confirm it's alive
- In a browser open **`https://<your-url>/api/health`** → you should see
  `{"ok":true, ... "claude":true, "email":true ...}`. `claude:true` and
  `email:true` mean the AI and login are wired.
- Open **`https://<your-url>/`** → the app's welcome screen.
- Open **`https://<your-url>/site`** → your marketing website. **This is your
  professionally-hosted website — already live, no extra step.**

### Step 6 — Use it on your phone 🎉
1. On your phone, open **`https://<your-url>/`** in Chrome (Android) or Safari (iPhone).
2. Menu → **Add to Home Screen**. A Dateify icon appears — open it; it runs full-screen like a real app.
3. Sign up with your **email** → you'll receive the 6-digit code by email → enter it → you're in.
4. Walk the flow: upload photos → 2-min calibration chat → your agent compiles → matches → a café date.

**At this point real people can use Dateify on their phones.** Send the link to friends.

> **➡️ Send me `https://<your-url>` and I'll run a full external test and tell you truthfully whether everything works before you share it widely.**

---

## PHASE 2 — Turn on revenue (Razorpay ₹299/mo)
1. **razorpay.com** → sign up → complete **KYC** (business/PAN details; takes a bit to approve).
2. **Settings → API Keys → Generate Live Key** → copy **Key Id** + **Key Secret**.
3. **Subscriptions → Plans → Create Plan**: amount **₹299**, period **monthly** → copy the **Plan Id** (`plan_...`).
4. **Settings → Webhooks → Add New Webhook**:
   - URL: `https://<your-url>/api/billing/webhook`
   - Secret: make one up (note it)
   - Events: select the **subscription.*** events → Save.
5. In Render → Environment, add: `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`,
   `RAZORPAY_WEBHOOK_SECRET`, `RAZORPAY_PLAN_ID` → Save (redeploys).
6. Now the ₹299/mo upgrade button charges for real.

---

## PHASE 2.5 — (Optional) Put it on your own domain (looks professional)
You do **not** own a domain yet — it's a cheap yearly purchase, and you can add it
to Render **without any code change or redeploy**. Launch on `onrender.com` first if you like.
1. **Buy a domain** at a registrar — **Cloudflare** (at-cost, ~$10/yr) or **Namecheap**.
   Good names to check: `dateify.app`, `dateify.in`, `getdateify.com`, `trydateify.com`.
2. In Render → your `dateify` service → **Settings → Custom Domains → Add Custom Domain**
   → type e.g. `dateify.app` (and `www.dateify.app`).
3. Render shows a DNS record (a CNAME/ALIAS, or an A record for a root domain). Go to
   your registrar's **DNS** settings and add exactly that record.
4. Wait a few minutes → Render auto-issues a **free HTTPS certificate**. Your app is now
   at `https://dateify.app`, the site at `https://dateify.app/site`.
5. Point the app + emails at the domain: in Render set `DATEIFY_CORS_ORIGINS=https://dateify.app`
   (only if you later host the UI elsewhere), and use the domain as `DATEIFY_API_URL` when you
   build the Android app (Phase 4). To send login emails *from* your domain, verify it in Resend
   and set `RESEND_FROM=Dateify <hi@dateify.app>`.

---

## PHASE 3 — (Optional) A separate website URL on GitHub Pages
Your site is already live at `https://<your-url>/site`. Only do this if you also
want a `github.io` address:
1. Repo → **Settings → Pages → Build and deployment → Source → "GitHub Actions"**.
2. Repo → **Actions → "Deploy marketing website" → Run workflow**.
3. It publishes to `https://harsh147-github.github.io/dateify/`.
4. In `website/config.js`, set `window.DATEIFY_API_BASE = "https://<your-url>"` so
   the forum on that page reaches your backend (and add that Pages origin to
   `DATEIFY_CORS_ORIGINS` in Render).

---

## PHASE 4 — Publish to the Google Play Store
### 4a — Build the signed app (in the cloud, no Android tools needed)
1. **Make a signing key once** (on any machine with Java): run
   `npm run android:keystore` in the repo — it creates `android/dateify-release.jks`
   + `android/keystore.properties`. **Back these up; never lose them.**
2. Base64-encode both and add them as **GitHub repo secrets**
   (repo → Settings → Secrets and variables → Actions → New secret):
   - `ANDROID_KEYSTORE_BASE64` = `base64 -w0 android/dateify-release.jks`
   - `ANDROID_KEYSTORE_PROPERTIES_BASE64` = `base64 -w0 android/keystore.properties`
3. Add a repo **variable** `DATEIFY_API_URL` = `https://<your-url>`.
4. Repo → **Actions → "Build Android release" → Run**. When done, download the
   **`dateify-release-aab`** artifact — that's your uploadable `.aab`.

### 4b — Upload to Play Console
1. **play.google.com/console** → pay the **$25** one-time fee → **Create app**
   (name "Dateify", category Dating, 18+).
2. **Testing → Internal testing → Create release** → upload the `.aab` → add your
   own email as a tester → you can install from the store on your phone.
3. Fill the required forms — all answers are pre-written in
   **`store-assets/PLAYSTORE_LISTING.md`**:
   - **Store listing:** name, short + full description; upload screenshots +
     `store-assets/feature-graphic-1024x500.png` + `webapp/icon-512.png`.
   - **Privacy policy URL:** `https://<your-url>/privacy.html`
   - **Data safety** form: use the answers in the listing doc.
   - **Content rating** questionnaire: use the answers in the listing doc → Mature 17+.
4. Promote Internal → **Closed testing** → **Production**. Google review takes a few days.
5. For each future update, bump `versionCode` in `android/app/build.gradle` and re-run 4a.

---

## PHASE 5 — iPhone / Apple App Store
The iOS project is now set up in the repo (`ios/` folder). **But building for iPhone
requires a Mac** — Apple's Xcode only runs on macOS. You also need an **Apple Developer
account ($99/year)**. Until then, iPhone users use the **PWA** (open the site in Safari →
Share → Add to Home Screen) — it works today, no Mac needed.

When you have a Mac:
1. Install **Xcode** (Mac App Store) and **CocoaPods** (`sudo gem install cocoapods`).
2. Clone the repo → in the project run:
   ```
   npm install
   npm run sync:webapp        # copies the app UI into www/
   npx cap sync ios           # installs iOS pods + syncs
   ```
   To point the app at your live backend, set the API base first — easiest: in
   `www/mobile-env.js` replace `__DATEIFY_API_BASE__` with `https://<your-render-url>`
   before `npx cap sync ios` (same value the Android build injects).
3. `npx cap open ios` → Xcode opens the project.
4. In Xcode: set your **Team** (your Apple Developer account) under Signing & Capabilities,
   pick your bundle id (e.g. `com.dateify.app`), then **Product → Archive**.
5. **Distribute App → App Store Connect** → upload. Then in **appstoreconnect.apple.com**
   create the listing (same copy/screenshots as Play Store) and submit for review.
   Apple reviews dating apps carefully — be thorough with the privacy + safety answers.

---

## Order of priority
1. **Phase 1** — do this first; it makes the app real and usable on phones today.
2. **Phase 2** — when you want money coming in.
3. **Phase 4** — the Play Store (Phase 1's PWA already gets it on phones meanwhile).
4. **Phase 3** — only if you want a second website address.

## If anything errors
Send me: the Render **deploy log** (or the `/api/health` output), or the failing
GitHub Actions log. I'll read it and tell you the exact fix.
