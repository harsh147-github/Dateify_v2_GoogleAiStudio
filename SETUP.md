# What-If Dates — Deploy Guide

## One-time setup (do this NOW, 5 minutes)

### Step 1 — Install & Login to Base44

Open a terminal (Windows CMD or PowerShell) and run:

```bash
cd F:\Project-WhatIf\whatif-dates
npm install
npx base44 login
```

Your browser will open. Complete the Base44 login. Come back to the terminal when done.

### Step 2 — Create the Base44 app

```bash
npx base44 create whatif-dates -p . -t backend-only
```

This registers the app on Base44's backend and creates `.app.jsonc` with your app ID.

### Step 3 — Add your OpenAI key

Go to https://platform.openai.com/api-keys and create a key.

Then in your Base44 dashboard (https://base44.com/dashboard), go to your app → Settings → Secrets and add:
```
OPENAI_API_KEY = sk-...your-key-here...
```

### Step 4 — Push entities (database)

```bash
npx base44 entities push
```

This creates all 7 tables: UserProfile, Agent, Cafe, AiDate, LoveMatch, DailyMatch, ProfileImport.

### Step 5 — Deploy backend functions

```bash
npx base44 functions deploy
```

This deploys 5 functions:
- `run-date-cycle` (runs every 15 min — drives all AI dates)
- `run-ai-date` (GPT-4o conversation engine)
- `daily-digest` (sends match cards at 8:30pm IST)
- `import-profile` (Hinge/Bumble import parser)
- `extract-photo-signals` (GPT-4o Vision for photo signals)

### Step 6 — Deploy the frontend

```bash
npx base44 deploy
```

This builds the React app and deploys it to Base44 hosting. You'll get a live URL.

---

## Seed the 4 Cafes (do this once after deploy)

In the Base44 dashboard → AiDate entity → Add records, OR run this in your browser console on the deployed app:

```javascript
// Paste this in browser console after logging in
const cafes = [
  { name: "The Midnight Grind", non_negotiable: "ambition", door_rule: "builders & dreamers only", accent_color: "#d4933a", tags: ["career", "ambition", "learning"] },
  { name: "The Hearth", non_negotiable: "family & roots", door_rule: "home-builders welcome", accent_color: "#c0714a", tags: ["family", "stability", "loyalty"] },
  { name: "Studio Open", non_negotiable: "creativity", door_rule: "makers, artists, and founders", accent_color: "#7a9acd", tags: ["creativity", "adventure", "learning"] },
  { name: "The Endorphin", non_negotiable: "discipline", door_rule: "early risers & gym rats", accent_color: "#4caf78", tags: ["fitness", "discipline", "ambition"] },
];
// Add via API call to Base44
```

---

## Mobile App (Play Store + App Store by Friday)

After the web app is live and working:

### Install Expo

```bash
npm install -g @expo/cli
npx create-expo-app whatif-mobile --template blank
```

### Wrap in WebView

In `whatif-mobile/App.js`:

```jsx
import { WebView } from 'react-native-webview';
export default function App() {
  return <WebView source={{ uri: 'https://your-base44-url.base44.app' }} style={{ flex: 1 }} />;
}
```

### Build for stores

```bash
# Install EAS CLI
npm install -g eas-cli
eas login
eas build --platform all
```

Then submit:
```bash
eas submit --platform ios    # App Store
eas submit --platform android # Play Store
```

---

## Revenue (RevenueCat)

1. Sign up at https://revenuecat.com
2. Create products in App Store Connect & Google Play Console:
   - Monthly: ₹299/month (or $3.99)
   - Annual: ₹2499/year
3. Add RevenueCat SDK to the Expo app
4. On purchase, call the Base44 function to update `is_premium = true`

---

## Architecture recap

```
User → Auth → Onboarding → Agent Created
                                ↓
                    run-date-cycle (every 15min)
                    ↓             ↓
              Attraction     Compatibility
              pre-screen      scoring
                    ↓
              run-ai-date (GPT-4o)
              8-turn natural conversation
                    ↓
              Matchmaker verdict
                    ↓
              LoveMatch created (score ≥ 55)
                    ↓
              daily-digest (8:30pm IST)
                    ↓
              User sees match card
                    ↓
              "I'm Interested" → mutual reveal
```

## Key files

| File | What it does |
|------|-------------|
| `base44/entities/` | 7 database tables |
| `base44/functions/run-date-cycle/` | Orchestrates all dating (cron) |
| `base44/functions/run-ai-date/` | GPT-4o conversation + matchmaker verdict |
| `base44/functions/daily-digest/` | 8pm match card delivery (cron) |
| `src/pages/CafeView.jsx` | Main screen + 3D café window |
| `src/pages/MatchInbox.jsx` | Evening match card list |
| `src/pages/MatchDetail.jsx` | Full match card + I'm Interested flow |
| `src/pages/LiveDate.jsx` | Live transcript viewer |
| `src/components/CafeScene.jsx` | Three.js 3D café scene |

## Support

Built for Harsh (sonawaneharsh147@gmail.com)
Target: Play Store + App Store submission by June 20, 2026
