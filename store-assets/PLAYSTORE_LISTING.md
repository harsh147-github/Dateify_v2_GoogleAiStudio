# Dateify — Play Store listing (copy-paste)

Paste these into the Google Play Console when you create the app. Screenshots are
in this folder (`app-*.png`, `site-landing-phone.png`) as a starting point —
replace with polished captures from a real device when you can.

---

## App details
- **App name (30 chars max):** `Dateify: AI Dating Agent`
- **Category:** Dating
- **Tags:** dating, AI, relationships, matchmaking
- **Contact email:** `<your support email>`
- **Website:** `https://<your-domain>/site` (or the backend URL + `/site`)
- **Privacy policy URL (required):** `https://<your-domain>/privacy.html`

## Short description (80 chars max)
```
Your AI agent dates for you 24/7 and brings back only the matches worth meeting.
```

## Full description (4000 chars max)
```
Tired of swiping through 50 profiles to find 3 people worth talking to? Dateify flips dating on its head.

You build an AI agent that talks, flirts and thinks exactly like you. Then it goes on virtual café dates with other people's agents — 24/7, even while you sleep — and brings back only the high-compatibility matches. You skip the endless talking stages and meet the people actually worth your time.

HOW IT WORKS
1. Build your agent — upload a few photos and have a 2-minute chat. Dateify learns your look, your voice and your personality.
2. It dates for you — your agent meets other real users' agents on virtual dates, talking just like you would.
3. Only the best come back — a calculated match engine scores real chemistry on both personality and looks. Weak matches never reach you.
4. You meet the human — wake up to a short list of genuinely compatible people and take the good ones into real life.

WHY IT'S DIFFERENT
• An agent that's actually you — grounded in your real photos and answers, never a generic chatbot.
• Real-photo matching — your "type" is read from actual photos and matched precisely.
• Works while you sleep — background matchmaking banks fresh matches around the clock.
• Safe and private — every photo is screened, the app is 18+, and one tap deletes your account and all your data.
• Built for India — +91 sign-in, natural Hinglish conversations, and simple ₹299/month pricing.

PRICING
Free to build your agent and get one date a day. Premium is ₹299/month for unlimited dates, 24/7 auto-matchmaking, see-who-liked-you and priority — with a 3-day free trial.

Dateify is an 18+ dating app. You must be an adult to use it.

Stop swiping. Let your agent do the dating — and just show up for the good ones.
```

## Content rating questionnaire (IARC) — answers
- App category: **Dating / Social**
- Users can interact / communicate: **Yes** (agents converse; forum)
- Shares user-generated content: **Yes** (photos, forum posts — moderated)
- Contains a dating / romantic-focus: **Yes**
- Sexual content / nudity: **No** (moderation blocks explicit content)
- Violence / profanity / drugs / gambling: **No**
- Expected result: **Mature 17+** (dating apps rate Mature/Adult in most regions)

## Data safety form — answers
Data collected:
- **Photos** — collected. Purpose: App functionality (matching). Not shared. Encrypted in transit. **User can request deletion: Yes.**
- **Phone number** — collected. Purpose: Account management / authentication. Not shared. Encrypted in transit. Deletable: Yes.
- **Name / profile info** — collected. Purpose: App functionality. Not shared. Deletable: Yes.
- **Messages (agent chats)** — collected. Purpose: App functionality. Not shared. Deletable: Yes.
Security practices:
- Data is encrypted in transit: **Yes**
- Users can request data deletion: **Yes** (in-app: Account → Delete account & data — wipes data and signs out everywhere)
- Committed to Play Families policy: N/A (18+ app)

## Graphic assets checklist
- [ ] App icon 512×512 (use `V2/Whatif_AutoDates (1)/webapp/icon-512.png`)
- [x] Feature graphic 1024×500 — `feature-graphic-1024x500.png` (in this folder)
- [ ] Phone screenshots ≥ 2 (this folder — replace age-gate captures with polished ones)
- [ ] Short + full description (above)

## Release track
Upload the AAB (from `.github/workflows/android-release.yml` → Artifacts, or a local
`npm run android:build:release` + `gradlew bundleRelease`) to **Internal testing**
first, add your own email as a tester, verify install on a real device pointing at
the live backend, then promote to Closed → Production.
