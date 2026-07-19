# Dateify — Auth Backend

OTP (one-time-code) authentication for the Dateify login/signup screen.
Supports **phone** and **email** channels, and **login** / **signup** modes.

## Endpoints

### `POST /api/auth/request-code`
Request body:
```json
{ "identifier": "+1 555 0142", "channel": "phone", "mode": "login" }
```
- `channel`: `"phone"` | `"email"`
- `mode`: `"login"` | `"signup"`

Response `200`:
```json
{ "challengeId": "ch_abc123", "channel": "phone", "maskedTarget": "••• ••• 42", "expiresIn": 300, "resendIn": 30, "devCode": "424242" }
```
`devCode` is only returned when `NODE_ENV !== "production"` (so you can test without an SMS/email gateway). It is never returned in production.

### `POST /api/auth/verify-code`
Request body:
```json
{ "challengeId": "ch_abc123", "code": "424242" }
```
Response `200`:
```json
{ "token": "tok_…", "user": { "id": "usr_…", "identifier": "+1 555 0142", "channel": "phone", "isNew": false }, "isNew": false }
```
Error responses use HTTP status + `{ "error": "CODE_HERE" }`:
`INVALID_REQUEST` (400), `INVALID_PHONE`/`INVALID_EMAIL` (422), `CHALLENGE_NOT_FOUND` (404), `CODE_EXPIRED` (410), `INVALID_CODE` (401), `TOO_MANY_ATTEMPTS` (429), `DELIVERY_FAILED` (502).

## Run

```bash
cd backend
npm install
npm run dev     # development: prints codes to console + returns devCode
# or
npm start       # production mode
```

Server boots on `http://localhost:3000` and also serves the static frontend from the parent folder, so `/api/...` is same-origin — **no frontend changes required**. The frontend (`auth.js`) calls these endpoints and automatically falls back to an in-browser mock when the server isn't running (e.g. in a static preview).

## Productionizing (TODO markers in `server.js`)
- Replace the in-memory `challenges` / `users` Maps with Redis (codes) + Postgres (users).
- Replace `sendSms` / `sendEmail` stubs with Twilio / SendGrid.
- Issue a **signed JWT** instead of the random session token.
- Add rate-limiting per IP/identifier and hCaptCha on `request-code`.

---

## Agent data ingest (Screen 3)

### `POST /api/agent/ingest`  — `multipart/form-data`
Uploads profile/type screenshots, extracts structured data, and appends it to the
agent's `agent-memory/memory.md`.

Fields:
- `kind`: `"profile"` (import existing dating-app profile) | `"type"` (teach physical type)
- `source`: e.g. `"hinge"`, `"bumble"`, `"tinder"`, `"past_matches"`
- `screenshots[]`: image files (≤20, ≤12 MB each)

Response `200`:
```json
{
  "kind": "profile",
  "source": "hinge",
  "count": 4,
  "extracted": {
    "photos": 4,
    "prompts": [{ "question": "Two truths and a lie", "answer": "…" }],
    "physical": { "hair": "…", "build": "…", "style": "…" }
  },
  "memory": "## Self — imported from hinge (…)\n…"
}
```
Errors: `NO_FILES` (400), `EXTRACTION_FAILED` (502), `MEMORY_WRITE_FAILED` (500).

### Wiring the real extraction (for Claude Code)
`extractFromScreenshots(files, kind, source)` in `server.js` is a **stub**. Replace it
with a Claude vision call (see the inline TODO block) using `@anthropic-ai/sdk` and
`ANTHROPIC_API_KEY`. Keep the documented return schema so `toMarkdown()` and the
frontend keep working unchanged. Extracted data lands in **`agent-memory/memory.md`**,
which is the file the AI agent reads to represent the user.

---

## Personality / vibe calibration (Screen 4)

A casual chat with "Robin" (AI) teaches the agent the user's authentic personality and conversational voice.

### `POST /api/agent/personality/chat`
Body: `{ "messages": [{ "role": "user"|"assistant", "content": "..." }], "persona": { "name": "Arjun", "gender": "male", "userGender": "female", "style": "india" } }`
Response: `{ "reply": "the AI's next short message" }`

The AI persona is the **opposite gender to the user** (frontend resolves this from the profile and sends it as `persona`). `buildPersonaSystem(persona)` builds a gender-aware, India-styled system prompt (pickup-line / impression-first energy, light Hinglish). Override the user's gender in the preview with `?gender=female` or `?gender=male` on the URL.

### `POST /api/agent/personality/finalize`
Body: `{ "messages": [...] }`
Response:
```json
{
  "profile": { "summary": "You ...", "traits": ["playful","warm",...], "voice": "casual, playful...", "talks_about": ["weekends","food"] },
  "memory": "## Personality & voice — calibrated via chat (…)\n…"
}
```
The profile is appended to `agent-memory/memory.md` under a **Personality & voice** section.

### Wiring Claude (for Claude Code)
Both handlers call Claude when `ANTHROPIC_API_KEY` is set (via `@anthropic-ai/sdk`). When unset they return deterministic **stubs/heuristics** so the routes stay testable. The chat endpoint streams `ROBIN_SYSTEM` as the system prompt and passes the running `messages`; `finalize` asks for STRICT JSON in the documented schema and appends it to memory. Keep the response shapes identical — the frontend (`chat.js`) needs no changes.

```bash
cd backend
npm install
export ANTHROPIC_API_KEY=sk-ant-...      # enables real Claude replies
export DATEIFY_MODEL=claude-sonnet-4-5   # optional, this is the default
npm run dev
```

> Frontend resolution order (no code change to swap): real backend → in-preview `window.claude` → adaptive offline mock. So the chat is **live and reasons over the full dialogue** in the static preview, and is production-ready against the server. The offline mock still reflects the user's own words back, so a Claude outage never produces a dead conversation.

---

## Compile agent memory (Screen 5)

### `POST /api/agent/compile-memory`
Body: `{ identity, profile, type, personality }` (all gathered client-side across Screens 1–4).
Response:
```json
{
  "appearance": { "hair": "...", "complexion": "...", "build": "...", "style": "...", "smile": "...", "standout": "...", "attractiveness_index": 0.8 },
  "memory": "# memory.md — Dateify agent identity\n...",
  "photosDecrypted": 5
}
```
Fuses every onboarding signal into one functional `agent-memory/memory.md` (overwrites it) — the file the agent is fed to become a faithful reflection of the user.

### Photo decryption → appearance signature (for Claude Code)
`extractAppearance(profile)` is the **photo-decryption stub**. In production: photos uploaded on Screen 3 (`/ingest`) should be persisted **encrypted** (e.g. S3 + KMS) keyed by user; this handler then decrypts them, runs **Claude vision** to extract a neutral physical description, and (optionally) computes an **embedding** for similarity matching. The resulting `appearance` signature is what other agents use to render the user and match on **physical attractiveness + preferred type**. Keep the return schema stable — `memory.js` and the build animation depend on it.

---

## Speed-dating simulation (Screen 6)

### `POST /api/agent/date/converse`
Body: `{ you: {persona}, candidate: {name, traits, gender}, round }`
Response:
```json
{
  "exchange": [ { "from": "them", "text": "hey! you're harder to read in person" }, { "from": "you", "text": "ha, i contain multitudes" } ],
  "compatibility": 82,
  "verdict": "match",
  "reason": "easy banter, real spark"
}
```
Generates a short in-voice café date between the user's `mini-you` (its `voice`/`traits` from `memory.md`) and a candidate agent, and scores compatibility. Uses Claude when `ANTHROPIC_API_KEY` is set, else a varied mock.

> In production, candidate agents are **other users' agents**, each reading their own `memory.md`. This endpoint would orchestrate a turn-based exchange between two real agents (and persist matches above the threshold). The frontend (`date.js`) resolves backend → in-preview `window.claude` → offline mock with no code change, so the café is live in the static preview.


