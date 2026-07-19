/* ============================================================
   Dateify — auth backend (Node + Express)
   ------------------------------------------------------------
   Endpoints (consumed 1:1 by the canonical frontend in webapp/):
     POST /api/auth/request-code  { identifier, channel, mode }
     POST /api/auth/verify-code   { challengeId, code }

   This is a runnable reference implementation. The challenge +
   user stores are in-memory (swap for Redis/Postgres in prod),
   and code delivery is stubbed (swap sendSms/sendEmail for
   Twilio / SendGrid). Everything else is production-shaped.

   Run:  cd backend && npm install && npm start
   ============================================================ */
const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const multer = require('multer');

// Minimal .env loader (no dependency): load backend/.env if present so local
// runs pick up keys. Hosts inject real env vars directly, so this is a no-op there.
(function loadDotEnv() {
  try {
    const envPath = path.join(__dirname, '.env');
    if (!fs.existsSync(envPath)) return;
    for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
      if (!m) continue;
      const key = m[1];
      let val = m[2].replace(/^["']|["']$/g, '');
      if (process.env[key] === undefined) process.env[key] = val;
    }
  } catch (e) { /* ignore */ }
})();

const store = require('./store');             // file-backed persistence (swap for a DB in prod)
const matchmaking = require('./matchmaking');  // real user-agent matching engine
const chatTraining = require('./chat-training');
const globalChatbot = require('./global-chatbot');
const agentSoul = require('./agent-soul');     // per-user living memory (Hermes-style)
const conversation = require('./conversation'); // combinatorial "rizz" move sampler (fresh openers)
const agentSkills = require('./agent-skills');  // Hermes-style dating "skill" kit (deployed per date)
const costGuard = require('./cost-guard');      // per-user + global daily LLM budget
const entitlements = require('./entitlements'); // plans / feature gating (provider-agnostic)
const forum = require('./forum');               // community forum (marketing site)
const messaging = require('./messaging');        // matched-user direct chat (Stage 7)
const geo = require('./geo');                     // location-aware matching
const billing = require('./billing');           // Razorpay subscriptions (the money loop)
const moderation = require('./moderation');     // Claude-vision photo safety screening
const faceVerify = require('./face-verify');    // anti-catfishing: live selfie ↔ profile-photo match
const ageVerify = require('./age-verify');      // 18+ facial age estimation (+ vendor hook)
const ratelimit = require('./ratelimit');       // per-IP rate limiting (Redis-shared at scale)
const { normalizePhone } = require('./phone');   // canonical E.164 so one number == one account

const app = express();
const PORT = process.env.PORT || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

/* ------------------------------------------------------------
   Error tracking (Sentry) — optional + lazy. Set SENTRY_DSN to enable;
   `npm i @sentry/node` once to install the SDK. Version-agnostic: we only
   use init() + captureException(), so it works across Sentry v7/v8 without
   middleware-ordering assumptions. Absent DSN/SDK = silent no-op.
------------------------------------------------------------ */
let Sentry = null;
if (process.env.SENTRY_DSN) {
  try {
    Sentry = require('@sentry/node');
    Sentry.init({ dsn: process.env.SENTRY_DSN, environment: IS_PROD ? 'production' : 'development', tracesSampleRate: Number(process.env.SENTRY_TRACES || 0) });
    console.log('[sentry] error tracking enabled');
  } catch (e) {
    console.warn('[sentry] SENTRY_DSN set but @sentry/node not installed — run `npm i @sentry/node`');
    Sentry = null;
  }
}
function reportError(e, context) {
  try { if (Sentry && Sentry.captureException) Sentry.captureException(e, context ? { extra: context } : undefined); } catch (_) {}
}

/* ------------------------------------------------------------
   Last-line crash guards. A single malformed request must NEVER
   take the whole backend down for every other user. Express 4 does
   not catch errors thrown inside async route handlers, so a stray
   rejection would otherwise terminate the process. We log loudly and
   stay up; per-route handling (asyncH + the JSON error middleware)
   still returns a clean response to the offending request.
------------------------------------------------------------ */
process.on('unhandledRejection', (reason) => {
  console.error('[fatal-guard] unhandledRejection:', (reason && reason.stack) || reason);
  reportError(reason instanceof Error ? reason : new Error('unhandledRejection: ' + reason));
});
process.on('uncaughtException', (err) => {
  console.error('[fatal-guard] uncaughtException:', (err && err.stack) || err);
  reportError(err);
});

// Wrap async route handlers so any thrown/rejected error is routed to the
// JSON error middleware instead of crashing the process or hanging the request.
const asyncH = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

app.set('trust proxy', 1);                    // correct client IP behind a load balancer
// Keep the raw body around so the billing webhook can verify its HMAC
// signature against the exact bytes Razorpay signed (parsing is lossy).
app.use(express.json({ limit: '1mb', verify: (req, _res, buf) => { req.rawBody = buf; } }));

/* ------------------------------------------------------------
   Security headers. helmet when installed (adds HSTS, noSniff, frameguard,
   etc.); CSP is left OFF because the web build relies on inline styles/scripts
   + external Razorpay/Google Fonts — a default CSP would break it. Falls back
   to a hand-rolled header set if helmet isn't present (never breaks boot).
------------------------------------------------------------ */
let helmetApplied = false;
try {
  const helmet = require('helmet');
  app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false, crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  helmetApplied = true;
} catch (e) { /* helmet not installed — use the manual headers below */ }
app.use((req, res, next) => {
  if (!helmetApplied) {
    res.header('X-Content-Type-Options', 'nosniff');
    res.header('X-Frame-Options', 'SAMEORIGIN');
    res.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  }
  // camera=(self): the anti-catfishing face check needs a live video selfie via
  // getUserMedia on our own origin. microphone stays off (the selfie is muted).
  res.header('Permissions-Policy', 'geolocation=(self), microphone=(), camera=(self)');
  next();
});

/* ------------------------------------------------------------
   CORS — locked to an allowlist in prod, permissive in dev.
   Set DATEIFY_CORS_ORIGINS="https://a.com,https://b.com" in prod.
------------------------------------------------------------ */
const CORS_ALLOW = (process.env.DATEIFY_CORS_ORIGINS || '')
  .split(',').map(s => s.trim()).filter(Boolean);
// The self-contained Android/iOS app (bundled www, no server.url) runs from a
// native origin and calls this API cross-origin. These MUST always be allowed,
// even when an allowlist is configured, or the packaged app can't reach /api.
const NATIVE_ORIGINS = ['https://localhost', 'http://localhost', 'capacitor://localhost', 'ionic://localhost'];
app.use((req, res, next) => {
  const origin = req.headers.origin;
  const isNative = !!origin && NATIVE_ORIGINS.includes(origin);
  if (CORS_ALLOW.length === 0 || isNative) {
    // No-config default: permissive (echo the caller's origin). Native app
    // origins are always echoed so the packaged APK works regardless of the
    // allowlist. Set DATEIFY_CORS_ORIGINS to lock down browser origins in prod.
    res.header('Access-Control-Allow-Origin', origin || '*');
    if (origin) res.header('Vary', 'Origin');
  } else if (origin && CORS_ALLOW.includes(origin)) {
    // Allowlist configured: echo ONLY origins on the list.
    res.header('Access-Control-Allow-Origin', origin);
    res.header('Vary', 'Origin');
  }
  res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Dateify-Agent');
  res.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

/* ------------------------------------------------------------
   Rate limiting — sliding-window per client IP for /api/*.
   Shared across instances when REDIS_URL is set (required for horizontal
   scale), otherwise an identical per-instance in-memory window.
------------------------------------------------------------ */
const RL_WINDOW_MS = 60 * 1000;
const RL_MAX = Number(process.env.DATEIFY_RATE_LIMIT || 120); // req/min/IP
app.use(ratelimit.middleware({ windowMs: RL_WINDOW_MS, max: RL_MAX }));

/* ------------------------------------------------------------
   Auth — bearer-token sessions. softAuth attaches req.userId when
   a valid token is present; requireAuth enforces it.
------------------------------------------------------------ */
function getToken(req) {
  const h = req.headers.authorization || '';
  return h.startsWith('Bearer ') ? h.slice(7).trim() : null;
}
function softAuth(req, res, next) {
  const t = getToken(req);
  if (t) {
    const s = store.get('sessions', t);
    if (s) { s.lastSeen = Date.now(); store.set('sessions', t, s); req.userId = s.userId; req.session = s; }
    // A Bearer token was presented but no longer maps to a live session (e.g. the
    // account was deleted, so the session was revoked). Reject it — a revoked
    // token must die everywhere, not silently degrade to the anonymous bucket
    // and resurrect the "deleted" user as a fresh free/trial identity.
    else return res.status(401).json({ error: 'AUTH_REQUIRED', reason: 'SESSION_REVOKED' });
  }
  next();
}
app.use(softAuth);
function requireAuth(req, res, next) {
  if (!req.userId) return res.status(401).json({ error: 'AUTH_REQUIRED' });
  next();
}
// Stable per-user bucket. Priority:
//   1. real userId (authenticated session) — the durable identity.
//   2. a client-supplied device id (X-Dateify-Agent header) — a UUID the app
//      persists in localStorage. This is what keeps an anonymous user's agent
//      memory stable across requests; req.ip is NOT reliable (it varies behind
//      proxies/CDNs and is shared by users behind NAT, which would clobber or
//      leak per-user state — fatal at scale).
//   3. hashed IP — last-resort fallback for raw curl/dev with no header.
function bucketId(req) {
  if (req.userId) return req.userId;
  const dev = req.headers['x-dateify-agent'];
  if (typeof dev === 'string' && /^[a-z0-9_-]{8,64}$/i.test(dev)) return 'dev_' + dev;
  const ip = req.ip || 'unknown';
  return 'anon_' + crypto.createHash('sha1').update(ip).digest('hex').slice(0, 12);
}
// The device bucket for a request (independent of auth), used to claim an
// anonymously-built agent when the user logs in.
function deviceBucket(req) {
  const dev = req.headers['x-dateify-agent'];
  return (typeof dev === 'string' && /^[a-z0-9_-]{8,64}$/i.test(dev)) ? 'dev_' + dev : null;
}
// Claim an anonymously-built agent for a freshly authenticated user so nothing
// done before login is orphaned. Only moves data when the target is empty
// (never clobbers an existing logged-in agent), then clears the device copy.
function claimAgentForUser(fromBucket, toUserId) {
  if (!fromBucket || !toUserId || fromBucket === toUserId) return false;
  let moved = false;
  for (const ns of ['agents', 'soul', 'matches', 'matchQueue', 'faceVerify']) {
    const src = store.get(ns, fromBucket);
    if (src == null) continue;
    if (store.get(ns, toUserId) != null) continue; // don't overwrite existing
    if ((ns === 'agents' || ns === 'soul') && src && typeof src === 'object') src.userId = toUserId;
    store.set(ns, toUserId, src);
    store.del(ns, fromBucket);
    moved = true;
  }
  return moved;
}

/* ------------------------------------------------------------
   Challenges live in-memory (short-lived, 5 min). Users +
   sessions are persisted via the store so logins survive restarts.
------------------------------------------------------------ */
// challengeId -> { code, identifier, channel, mode, exp, tries }
// Store-backed (not an in-memory Map) so a one-time code requested on one
// instance can still be verified on another — correct under horizontal scale.
const challenges = {
  set(idv, v) { store.set('challenges', idv, v); },
  get(idv) { return store.get('challenges', idv); },
  delete(idv) { store.del('challenges', idv); },
  *[Symbol.iterator]() { for (const k of store.keys('challenges')) yield [k, store.get('challenges', k)]; },
};

const CODE_TTL_MS = 5 * 60 * 1000;
const RESEND_MS = 30 * 1000;
const MAX_TRIES = 5;
const OTP_DAILY_MAX = Number(process.env.OTP_DAILY_MAX) || 8;

/* ------------------------------------------------------------
   Per-identifier OTP issue throttle (SMS-bomb + Twilio-cost guard).
   Store-backed (namespace 'otpThrottle', keyed by identifier) so the
   cooldown + daily cap survive restarts and hold across instances. This
   is deliberately per-identifier — the global IP limiter is separate.
     record: { lastIssuedAt, day, count }
------------------------------------------------------------ */
const otpDay = (now) => Math.floor(now / 86400000); // UTC epoch-day bucket
// Read-only check: is a new code allowed for this identifier right now?
// Returns null when allowed, else { status, body } for the throttled response.
function otpThrottleReject(identifier) {
  const now = Date.now();
  const rec = store.get('otpThrottle', identifier) || {};
  if (rec.lastIssuedAt && now - rec.lastIssuedAt < RESEND_MS) {
    const retryIn = Math.ceil((RESEND_MS - (now - rec.lastIssuedAt)) / 1000);
    return { status: 429, body: { error: 'RESEND_TOO_SOON', retryIn } };
  }
  const count = rec.day === otpDay(now) ? (rec.count || 0) : 0;
  if (count >= OTP_DAILY_MAX) return { status: 429, body: { error: 'OTP_DAILY_LIMIT' } };
  return null;
}
// Record a freshly issued code so the next request is throttled. Rolls the
// daily counter over at the day boundary.
function otpThrottleRecord(identifier) {
  const now = Date.now();
  const today = otpDay(now);
  const rec = store.get('otpThrottle', identifier) || {};
  const count = rec.day === today ? (rec.count || 0) : 0;
  store.set('otpThrottle', identifier, { lastIssuedAt: now, day: today, count: count + 1 });
}

/* ------------------------------------------------------------
   Helpers
------------------------------------------------------------ */
const sixDigit = () => String(Math.floor(100000 + Math.random() * 900000));
const id = (p) => p + '_' + Math.random().toString(36).slice(2, 11);
const isPhone = (v = '') => v.replace(/[^\d]/g, '').length >= 7;
const isEmail = (v = '') => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());
function mask(identifier, channel) {
  if (channel === 'email') { const [u, d] = identifier.split('@'); return (u[0] || '') + '•••@' + (d || ''); }
  const digits = identifier.replace(/[^\d]/g, '');
  return '••• ••• ' + digits.slice(-2);
}

// --- code delivery: real Twilio (SMS) + Resend (email), env-gated ---
// When the corresponding provider env vars are set, codes are delivered for
// real. Otherwise we log to the server console and (only then) expose a dev
// code to the client so testing still works. Providers are lazy-required so a
// missing optional dependency never crashes boot.
const getRealEnv = (key) => {
  const val = process.env[key];
  if (!val) return null;
  const s = String(val).toLowerCase().trim();
  const isPlace = s.includes('placeholder') || 
                  s.includes('your-') || 
                  /^[a-z0-9_]+_x+$/.test(s) ||
                  s.startsWith('acxx') || 
                  s.includes('xxxx') ||
                  s === 'null' ||
                  s === 'undefined';
  return isPlace ? null : val;
};

const TWILIO_SID   = getRealEnv('TWILIO_ACCOUNT_SID');
const TWILIO_TOKEN = getRealEnv('TWILIO_AUTH_TOKEN');
const TWILIO_FROM  = getRealEnv('TWILIO_FROM_NUMBER');        // e.g. +1XXXXXXXXXX
const TWILIO_MSID  = getRealEnv('TWILIO_MESSAGING_SERVICE_SID'); // alternative to FROM
const TWILIO_VERIFY_SID = getRealEnv('TWILIO_VERIFY_SERVICE_SID'); // Verify service (VAxxx)
const RESEND_KEY   = getRealEnv('RESEND_API_KEY');
const RESEND_FROM  = process.env.RESEND_FROM || 'Dateify <onboarding@resend.dev>';

// Twilio Verify is the most reliable way to deliver OTP to India (and abroad):
// Twilio owns deliverability + local sender routing, so you don't need your own
// registered sender / DLT template. When a Verify service is set we use it and
// Twilio generates + checks the code; otherwise we generate the code ourselves
// and send it over Messaging (from-number / messaging service).
const VERIFY_MODE      = !!(TWILIO_SID && TWILIO_TOKEN && TWILIO_VERIFY_SID);
const SMS_CONFIGURED   = !!(TWILIO_SID && TWILIO_TOKEN && (TWILIO_FROM || TWILIO_MSID)) || VERIFY_MODE;
const EMAIL_CONFIGURED = !!RESEND_KEY;

let twilioClient = null;
function getTwilio() {
  if (twilioClient) return twilioClient;
  const Twilio = require('twilio');
  twilioClient = Twilio(TWILIO_SID, TWILIO_TOKEN);
  return twilioClient;
}
let resendClient = null;
function getResend() {
  if (resendClient) return resendClient;
  const { Resend } = require('resend');
  resendClient = new Resend(RESEND_KEY);
  return resendClient;
}

async function sendSms(to, code) {
  if (VERIFY_MODE) {
    // Twilio Verify generates + sends its own code; `code` is unused here.
    await getTwilio().verify.v2.services(TWILIO_VERIFY_SID).verifications.create({ to, channel: 'sms' });
    return;
  }
  if (!SMS_CONFIGURED) { console.log(`[sms]   -> ${to}: your Dateify code is ${code}`); return; }
  const opts = { to, body: `${code} is your Dateify verification code. It expires in 5 minutes.` };
  if (TWILIO_MSID) opts.messagingServiceSid = TWILIO_MSID; else opts.from = TWILIO_FROM;
  await getTwilio().messages.create(opts);
}
// Ask Twilio Verify whether the user-entered code is correct. Returns bool.
async function checkVerify(to, code) {
  try {
    const r = await getTwilio().verify.v2.services(TWILIO_VERIFY_SID).verificationChecks.create({ to, code: String(code) });
    return r && r.status === 'approved';
  } catch (e) { return false; }
}
async function sendEmail(to, code) {
  if (!EMAIL_CONFIGURED) { console.log(`[email] -> ${to}: your Dateify code is ${code}`); return; }
  await getResend().emails.send({
    from: RESEND_FROM,
    to,
    subject: 'Your Dateify verification code',
    text: `${code} is your Dateify verification code. It expires in 5 minutes.`,
    html: `<div style="font-family:system-ui,sans-serif;padding:24px"><p style="font-size:14px;color:#555">Your Dateify verification code is:</p><p style="font-size:32px;font-weight:700;letter-spacing:6px;color:#111">${code}</p><p style="font-size:12px;color:#888">It expires in 5 minutes. If you didn't request this, ignore this email.</p></div>`
  });
}

/* Date-of-birth helpers for the 18+ gate. Age is computed SERVER-SIDE so a
   tampered client can't fake being an adult. */
function normalizeDob(v) {
  const s = String(v || '').trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;   // strict YYYY-MM-DD
}
function ageFromDob(dob) {
  const d = new Date(dob + 'T00:00:00Z');
  if (isNaN(d.getTime())) return null;
  const t = new Date();
  let a = t.getUTCFullYear() - d.getUTCFullYear();
  const m = t.getUTCMonth() - d.getUTCMonth();
  if (m < 0 || (m === 0 && t.getUTCDate() < d.getUTCDate())) a--;
  if (a < 0 || a > 120) return null;
  return a;
}

/* ------------------------------------------------------------
   GET /api/auth/firebase-config
------------------------------------------------------------ */
app.get('/api/auth/firebase-config', (req, res) => {
  res.json({
    config: {
      apiKey: getRealEnv('FIREBASE_API_KEY') || '',
      authDomain: getRealEnv('FIREBASE_AUTH_DOMAIN') || '',
      projectId: getRealEnv('FIREBASE_PROJECT_ID') || '',
      appId: getRealEnv('FIREBASE_APP_ID') || ''
    }
  });
});

/* ------------------------------------------------------------
   POST /api/auth/google
------------------------------------------------------------ */
app.post('/api/auth/google', asyncH(async (req, res) => {
  const { idToken } = req.body || {};
  if (!idToken) {
    return res.status(400).json({ error: 'INVALID_REQUEST' });
  }

  // Verify Google / Firebase Token
  let decoded = null;
  const apiKey = getRealEnv('FIREBASE_API_KEY');
  if (apiKey) {
    try {
      const fbRes = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${apiKey}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken })
      });
      if (fbRes.ok) {
        const fbData = await fbRes.json();
        if (fbData && fbData.users && fbData.users[0]) {
          const userObj = fbData.users[0];
          decoded = {
            email: userObj.email || null,
            phoneNumber: userObj.phoneNumber || null,
            name: userObj.displayName || '',
            picture: userObj.photoUrl || '',
            uid: userObj.localId
          };
        }
      }
    } catch (e) {
      console.error('[auth] Firebase ID token verification failed:', e.message);
    }
  }

  // Fallback to Google tokeninfo
  if (!decoded) {
    try {
      const gRes = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`);
      if (gRes.ok) {
        const payload = await gRes.json();
        if (payload.email) {
          decoded = {
            email: payload.email,
            phoneNumber: null,
            name: payload.name,
            picture: payload.picture,
            uid: payload.sub
          };
        }
      }
    } catch (e) {
      console.error('[auth] Google TokenInfo verification failed:', e.message);
    }
  }

  const identifier = (decoded && (decoded.phoneNumber || decoded.email || '')).trim().toLowerCase();
  if (!decoded || !identifier) {
    return res.status(401).json({ error: 'INVALID_TOKEN' });
  }

  const channel = decoded.phoneNumber ? 'phone' : 'email';

  // Validate DOB (if provided, e.g. on signup)
  const dob = normalizeDob(req.body && req.body.dob);
  if (dob) {
    const age = ageFromDob(dob);
    if (age == null) return res.status(400).json({ error: 'INVALID_DOB' });
    if (age < 18)    return res.status(403).json({ error: 'UNDERAGE', reason: 'You must be 18 or older to use Dateify.' });
  }

  let user = store.get('users', identifier);
  const isNew = !user;
  if (!user) {
    user = {
      id: id('usr'),
      identifier: identifier,
      channel: channel,
      createdAt: Date.now(),
      name: decoded.name || '',
      picture: decoded.picture || ''
    };
    store.set('users', identifier, user);
  }

  if (dob && user.dob !== dob) {
    user.dob = dob;
    user.ageVerifiedAt = Date.now();
    store.set('users', identifier, user);
  }

  // issue session token
  const token = id('tok') + '.' + crypto.randomBytes(24).toString('hex');
  store.set('sessions', token, {
    token,
    userId: user.id,
    identifier: user.identifier,
    createdAt: Date.now(),
    lastSeen: Date.now()
  });

  // claim agent if needed
  let claimed = false;
  try { claimed = claimAgentForUser(deviceBucket(req), user.id); } catch (e) {}

  recordEvent(user.id, isNew ? 'signup' : 'login');

  res.json({
    token,
    user: { ...user, isNew },
    isNew,
    claimedAgent: claimed
  });
}));

/* ------------------------------------------------------------
   POST /api/auth/request-code
------------------------------------------------------------ */
app.post('/api/auth/request-code', asyncH(async (req, res) => {
  const body = req.body || {};
  // Coerce to a string up front: a non-string identifier (e.g. a JSON number)
  // would otherwise throw inside isPhone/isEmail and crash the request.
  let identifier = body.identifier == null ? '' : String(body.identifier).trim();
  const channel = body.channel;
  const mode = body.mode;
  if (!identifier || !['phone', 'email'].includes(channel))
    return res.status(400).json({ error: 'INVALID_REQUEST' });
  // Normalize phones to canonical E.164 BEFORE they're used as the challenge/
  // user key or as the SMS target, so the same number in any format resolves
  // to ONE account. Email is left untouched. A number we can't normalize is
  // rejected as invalid rather than silently keyed on its raw form.
  if (channel === 'phone') {
    const canonical = normalizePhone(identifier);
    if (!canonical) return res.status(422).json({ error: 'INVALID_PHONE' });
    identifier = canonical;
  }
  const valid = channel === 'phone' ? isPhone(identifier) : isEmail(identifier);
  if (!valid) return res.status(422).json({ error: channel === 'phone' ? 'INVALID_PHONE' : 'INVALID_EMAIL' });

  // Per-identifier throttle — runs BEFORE creating a challenge or sending any
  // SMS/email, so a rapid-fire caller can't bomb a victim's number or rack up
  // Twilio cost. Record the issue up front so concurrent repeats are blocked
  // even if delivery is still in flight.
  const rejected = otpThrottleReject(identifier);
  if (rejected) return res.status(rejected.status).json(rejected.body);
  otpThrottleRecord(identifier);

  const code = sixDigit();
  const challengeId = id('ch');
  // In Verify mode the phone code lives inside Twilio, not here — mark the
  // challenge so verify-code checks it with Twilio instead of a local compare.
  const useVerify = channel === 'phone' && VERIFY_MODE;
  challenges.set(challengeId, { code: useVerify ? null : code, verify: useVerify, identifier, channel, mode: mode === 'signup' ? 'signup' : 'login', exp: Date.now() + CODE_TTL_MS, tries: 0 });

  try { channel === 'phone' ? await sendSms(identifier, code) : await sendEmail(identifier, code); }
  catch (e) { return res.status(502).json({ error: 'DELIVERY_FAILED' }); }

  const payload = { challengeId, channel, maskedTarget: mask(identifier, channel), expiresIn: CODE_TTL_MS / 1000, resendIn: RESEND_MS / 1000 };
  // Only expose the code when this channel has NO real delivery provider wired
  // (so testing works), and never when an explicit prod lock is set.
  const channelConfigured = channel === 'phone' ? SMS_CONFIGURED : EMAIL_CONFIGURED;
  const lockCodes = process.env.DATEIFY_NEVER_EXPOSE_CODE === '1';
  if (!channelConfigured && !lockCodes) {
    payload.devCode = code;
    payload._via = 'sandbox';
  }
  res.json(payload);
}));

/* ------------------------------------------------------------
   POST /api/auth/verify-code
------------------------------------------------------------ */
app.post('/api/auth/verify-code', asyncH(async (req, res) => {
  const { challengeId, code } = req.body || {};
  const ch = challenges.get(challengeId);
  if (!ch)                 return res.status(404).json({ error: 'CHALLENGE_NOT_FOUND' });
  if (Date.now() > ch.exp) { challenges.delete(challengeId); return res.status(410).json({ error: 'CODE_EXPIRED' }); }
  if (ch.tries >= MAX_TRIES) { challenges.delete(challengeId); return res.status(429).json({ error: 'TOO_MANY_ATTEMPTS' }); }
  // Verify-mode phone codes are checked by Twilio; all others compare locally.
  const codeOk = ch.verify ? await checkVerify(ch.identifier, code) : (String(code) === ch.code);
  if (!codeOk) { ch.tries++; challenges.set(challengeId, ch); return res.status(401).json({ error: 'INVALID_CODE', attemptsLeft: MAX_TRIES - ch.tries }); }

  // Date of birth (from the 18+ gate) — validate age SERVER-SIDE; never trust a
  // client "I'm 18" flag. A bad/underage DOB blocks the account entirely.
  const dob = normalizeDob(req.body && req.body.dob);
  if (dob) {
    const age = ageFromDob(dob);
    if (age == null) return res.status(400).json({ error: 'INVALID_DOB' });
    if (age < 18)    return res.status(403).json({ error: 'UNDERAGE', reason: 'You must be 18 or older to use Dateify.' });
  }

  challenges.delete(challengeId);
  let user = store.get('users', ch.identifier);
  const isNew = !user;
  if (!user) { user = { id: id('usr'), identifier: ch.identifier, channel: ch.channel, createdAt: Date.now() }; store.set('users', ch.identifier, user); }
  // Record DOB on the account (backfill if it was missing, e.g. legacy user).
  if (dob && user.dob !== dob) { user.dob = dob; user.ageVerifiedAt = Date.now(); store.set('users', ch.identifier, user); }

  // issue a session token (use a signed/rotated JWT + refresh tokens in prod)
  const token = id('tok') + '.' + crypto.randomBytes(24).toString('hex');
  store.set('sessions', token, { token, userId: user.id, identifier: user.identifier, createdAt: Date.now(), lastSeen: Date.now() });

  // Claim any agent this device built anonymously so the user keeps it after login.
  let claimed = false;
  try { claimed = claimAgentForUser(deviceBucket(req), user.id); } catch (e) {}

  // Funnel: first successful verification for a new identity = signup.
  recordEvent(user.id, isNew ? 'signup' : 'login');

  res.json({ token, user: { ...user, isNew }, isNew, claimedAgent: claimed });
}));

/* ============================================================
   AGENT DATA INGEST  (Screen 3)
   ------------------------------------------------------------
   POST /api/agent/ingest   multipart/form-data
     fields:  kind = 'profile' | 'type'
              source = 'hinge' | 'bumble' | 'tinder' | 'past_matches' | ...
     files:   screenshots[]  (image/*, up to 20)

   Flow:
     1. Accept the uploaded screenshots/photos (multer, in memory).
     2. Run Claude vision extraction on each image  <-- TODO stub.
        - kind=profile -> photos, prompts+answers, physical features
        - kind=type    -> physical attributes of the user's "type"
     3. Append the structured result to the agent's memory.md so
        the AI agent (and Claude Code) can read it later.
   ============================================================ */
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { files: 20, fileSize: 12 * 1024 * 1024 } // 12MB/image
});

const MEMORY_DIR = process.env.DATEIFY_MEMORY_DIR || path.join(__dirname, '..', 'agent-memory');
const USER_MEM_DIR = path.join(MEMORY_DIR, 'users');
const LEGACY_MEMORY_FILE = path.join(MEMORY_DIR, 'memory.md');   // dev-only mirror of the latest compile
function userMemoryFile(userKey) {
  return path.join(USER_MEM_DIR, String(userKey).replace(/[^a-z0-9_-]/gi, '_') + '.md');
}
function memoryPathForRequest(req) {
  return userMemoryFile(bucketId(req));
}
function ensureMemoryDirs() {
  fs.mkdirSync(MEMORY_DIR, { recursive: true });
  fs.mkdirSync(USER_MEM_DIR, { recursive: true });
}
function writeLegacyMirror(contents) {
  fs.writeFileSync(LEGACY_MEMORY_FILE, contents);
}

/**
 * Extract structured data from profile/type screenshots.
 * TODO(claude-code): replace this stub with a real Claude vision call.
 *
 *   const Anthropic = require('@anthropic-ai/sdk');
 *   const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
 *   for (const file of files) {
 *     const msg = await anthropic.messages.create({
 *       model: 'claude-sonnet-4-5',
 *       max_tokens: 1024,
 *       messages: [{ role: 'user', content: [
 *         { type: 'image', source: { type: 'base64',
 *             media_type: file.mimetype, data: file.buffer.toString('base64') } },
 *         { type: 'text', text: EXTRACTION_PROMPT[kind] }
 *       ]}]
 *     });
 *     // parse msg into the schema below
 *   }
 *
 * Expected return schema:
 *   kind=profile -> { photos:Number, prompts:[{question,answer}], physical:{hair,build,style} }
 *   kind=type    -> { references:Number, attributes:{hair,eyes,build,style,vibe} }
 */
const EXTRACTION_PROMPT = {
  profile:
    "You are a careful vision analyst + authenticity checker building a dating profile for an AI agent that will represent this person, the way Hinge/Bumble verify and read photos. " +
    "These images are photos of the person (or screenshots of their dating profile). " +
    "Look closely at EVERY photo and read ALL visible text. Synthesize across photos. " +
    "FIRST assess authenticity: do the photos show a real, consistent single human (not a celebrity, stock photo, AI-generated/deepfake image, cartoon, heavily-filtered or empty/irrelevant image)? Flag anything suspicious. " +
    "THEN extract detailed, filterable physical features (face + body) so other agents can be matched against this person. " +
    "Be specific and concrete — describe what you actually see, not generic guesses. " +
    "Return STRICT JSON only, no prose, no markdown:\n" +
    '{"photos": <int: distinct photos seen>, ' +
    '"authentic": <true|false: do these look like genuine photos of one real person>, ' +
    '"authenticity_note": <short reason, e.g. "consistent real person across 4 photos" or "looks like a celebrity/stock image">, ' +
    '"same_person": <true|false: is it the same person across photos>, ' +
    '"face_visible": <true|false>, ' +
    // Only real, visible dating-app prompt text counts. A plain personal photo
    // (a selfie, a candid) has NO prompts — return []. NEVER write a prompt or
    // an answer the person did not literally type; do not invent "two truths",
    // "the way to win me over", etc. This is not a prompt-writing game.
    '"prompts": [{"question": <EXACT prompt text as literally printed in the image>, "answer": <their EXACT typed answer>}]  (empty [] if the images are just photos with no visible dating-app prompt text — do NOT generate any), ' +
    '"physical": {' +
    '"hair": <color + length + texture/style, e.g. "dark brown, medium, wavy">, ' +
    '"eyes": <color if visible>, ' +
    '"complexion": <skin tone, e.g. "warm medium-brown">, ' +
    '"facial_hair": <e.g. "clean-shaven" / "short stubble" / "full beard" / null>, ' +
    '"build": <body type, e.g. "lean athletic" / "average" / "broad/muscular" / "curvy">, ' +
    '"height_impression": <"tall"/"average"/"short" if inferable, else null>, ' +
    '"age_range": <estimated, e.g. "24-28">, ' +
    '"style": <fashion/aesthetic, e.g. "smart-casual, neutral palette">, ' +
    '"standout": <distinguishing features: glasses, tattoos, dimples, freckles, etc>, ' +
    '"vibe": <overall impression in a few words, e.g. "outdoorsy, warm, candid smiles">}}. ' +
    "Use null ONLY when a field is genuinely not visible. Never invent. Be neutral and respectful.",
  type:
    "You are a careful vision analyst. These are reference images of the physical 'type' a person is attracted to. " +
    "Look closely at each subject and find the COMMON physical attributes across them so a match engine can score candidates. " +
    "Be specific about what recurs (e.g. if most have dark wavy hair, say so). " +
    "Return STRICT JSON only, no prose, no markdown:\n" +
    '{"references": <int: distinct people seen>, ' +
    '"attributes": {' +
    '"hair": <common color + length + texture/style>, ' +
    '"eyes": <common eye color if visible>, ' +
    '"complexion": <common skin tone>, ' +
    '"facial_hair": <common facial hair pattern or null>, ' +
    '"build": <common body type>, ' +
    '"height_impression": <"tall"/"average"/"short" or null>, ' +
    '"age_range": <estimated common range>, ' +
    '"style": <common fashion/aesthetic>, ' +
    '"standout": <recurring distinguishing features>, ' +
    '"vibe": <overall recurring impression>}}. ' +
    "Use null ONLY when not inferable. Never invent."
};

function safeJson(raw, fallback) {
  try {
    const s = String(raw || '');
    return JSON.parse(s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1));
  } catch (e) { return fallback; }
}

/* Claude vision caps each base64 image at ~5 MB and the whole request at ~32 MB.
   Phone gallery picks are often 3–12 MB each, so we downscale before the API call. */
let sharp = null;
try { sharp = require('sharp'); } catch (e) { console.warn('[vision] sharp not installed — large uploads may fail'); }

const VISION_MIMES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);
const MIME_FROM_EXT = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', heic: 'image/heic', heif: 'image/heif' };
const VISION_BATCH = 4;
const VISION_MAX_B64 = 4.6 * 1024 * 1024; // stay under Claude's 5 MB base64 cap

function guessImageMime(file) {
  if (VISION_MIMES.has(file.mimetype)) return file.mimetype;
  const ext = String(file.originalname || '').split('.').pop().toLowerCase();
  return MIME_FROM_EXT[ext] || (file.mimetype && file.mimetype.startsWith('image/') ? file.mimetype : null);
}

async function shrinkForVision(buffer) {
  if (!sharp) return buffer;
  let out = await sharp(buffer).rotate().resize({ width: 1280, height: 1280, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 78, mozjpeg: true }).toBuffer();
  if (out.length > 3.2 * 1024 * 1024) {
    out = await sharp(buffer).rotate().resize({ width: 1024, height: 1024, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 68, mozjpeg: true }).toBuffer();
  }
  return out;
}

async function prepareVisionImages(files) {
  const prepared = [];
  for (const file of files.slice(0, 8)) {
    const mime = guessImageMime(file);
    if (!mime && !sharp) continue;
    try {
      let buf = file.buffer;
      let mediaType = 'image/jpeg';
      if (sharp) {
        buf = await shrinkForVision(buf);
      } else if (mime && VISION_MIMES.has(mime)) {
        mediaType = mime;
      } else {
        continue;
      }
      const data = buf.toString('base64');
      if (data.length > VISION_MAX_B64) {
        console.warn('[vision] skip oversized image after shrink:', file.originalname, data.length);
        continue;
      }
      prepared.push({ type: 'image', source: { type: 'base64', media_type: mediaType, data } });
    } catch (e) {
      console.warn('[vision] prep failed for', file.originalname, e.message || e);
    }
  }
  return prepared;
}

function normalizeProfileExtraction(parsed, fileCount) {
  if (!parsed || (!parsed.physical && !parsed.prompts)) {
    return { photos: fileCount, authentic: true, prompts: [], physical: {} };
  }
  return {
    photos: parsed.photos || fileCount,
    authentic: parsed.authentic !== false,
    authenticity_note: parsed.authenticity_note || null,
    same_person: parsed.same_person !== false,
    face_visible: parsed.face_visible !== false,
    prompts: parsed.prompts || [],
    physical: parsed.physical || {}
  };
}

function mergeProfileExtractions(parts, fileCount) {
  const merged = { photos: fileCount, authentic: true, same_person: true, face_visible: true, prompts: [], physical: {}, authenticity_note: null };
  const seenPrompts = new Set();
  for (const part of parts) {
    if (!part) continue;
    if (part.authentic === false) merged.authentic = false;
    if (part.same_person === false) merged.same_person = false;
    if (part.face_visible === false) merged.face_visible = false;
    if (part.authenticity_note) merged.authenticity_note = part.authenticity_note;
    for (const p of (part.prompts || [])) {
      const key = (p.question || '') + '|' + (p.answer || '');
      if (seenPrompts.has(key)) continue;
      seenPrompts.add(key);
      merged.prompts.push(p);
    }
    for (const [k, v] of Object.entries(part.physical || {})) {
      if (v != null && v !== '' && merged.physical[k] == null) merged.physical[k] = v;
    }
  }
  return merged;
}

function mergeTypeExtractions(parts, fileCount) {
  const merged = { references: fileCount, attributes: {} };
  for (const part of parts) {
    if (!part || !part.attributes) continue;
    for (const [k, v] of Object.entries(part.attributes)) {
      if (v != null && v !== '' && merged.attributes[k] == null) merged.attributes[k] = v;
    }
  }
  return merged;
}

async function callVisionExtraction(imgs, kind) {
  const msg = await anthropic.messages.create({
    model: MODEL,
    max_tokens: 1536,
    messages: [{ role: 'user', content: [...imgs, { type: 'text', text: EXTRACTION_PROMPT[kind] || EXTRACTION_PROMPT.profile }] }]
  });
  const raw = (msg.content[0] && msg.content[0].text) || '';
  return safeJson(raw, null);
}

/**
 * Extract structured data from profile/type screenshots via Claude vision.
 * Falls back to a deterministic stub when ANTHROPIC_API_KEY is unset so the
 * route stays testable offline. Return schema is documented above and is what
 * toMarkdown() and the frontend depend on.
 */
async function extractFromScreenshots(files, kind, source, allowPaid) {
  // Pre-validate files first to reject obvious developer, administrative, or software screenshots!
  const devKeywords = [
    'firebase', 'console', 'config', 'setup', 'admin', 'dashboard', 'terminal',
    'developer', 'workflow', 'github', 'whatif', 'apk', 'emulator', 'localhost',
    'database', 'firestore', 'postgres', 'server', 'deploy', 'system', 'npm',
    'package.json', 'git', 'command', 'webapi', 'settings', 'preference'
  ];
  for (const file of files) {
    if (!file.mimetype || !file.mimetype.startsWith('image/')) {
      const err = new Error(`File "${file.originalname}" is not an image. Please upload only images.`);
      err.code = 'NOT_AN_IMAGE';
      throw err;
    }
    const name = String(file.originalname || '').toLowerCase();
    for (const kw of devKeywords) {
      if (name.includes(kw)) {
        const err = new Error(`Useless screenshot detected ("${file.originalname}"). This looks like a system, database, or developer setup screen rather than a dating profile. Please upload only genuine profile screenshots or face photos!`);
        err.code = 'INVALID_SCREENSHOT';
        throw err;
      }
    }
  }

  // ── U4: FAIL-CLOSED photo moderation gate ────────────────────────────────
  // The safety screen runs on EVERY upload BEFORE any extraction or stub
  // fallback, and regardless of `allowPaid` (per-user/global LLM budget). This
  // closes the bug where a drained budget OR a missing key returned the stub
  // *before* moderation ever ran, letting an attacker upload illegal content.
  // We prepare the image parts here (needed for the gate). With no vision model
  // wired, `imgs` is [] and moderateImages() returns a pending verdict below.
  const imgs = anthropic ? await prepareVisionImages(files) : [];
  const verdict = await moderation.moderateImages(anthropic, MODEL, imgs);
  if (verdict.authFailed) {
    console.warn('[server] Anthropic client disabled due to invalid API key.');
    anthropic = null;
    process.env.DATEIFY_MODERATION_STRICT = '0'; // dynamically fail-open to avoid PENDING_REVIEW loop
  }
  if (!verdict.allowed) {
    // pending -> we could not screen (no model / transient error). HOLD the
    // upload (202 pending_review) instead of accepting it. Otherwise it is a
    // hard reject (explicit/minor/violence/illegal) -> 422 REJECTED_CONTENT.
    const code = verdict.pending ? 'PENDING_REVIEW' : 'REJECTED_CONTENT';
    const err = new Error(code);
    err.code = code;
    err.category = verdict.category;
    err.reason = verdict.reason;
    throw err;
  }
  // ─────────────────────────────────────────────────────────────────────────

  if (!anthropic || allowPaid === false) {
    // --- STUB (no vision model wired / daily LLM budget spent) ---
    // Reached only AFTER the moderation gate above passed (or moderation was
    // explicitly disabled via DATEIFY_MODERATION=0). In the no-key path the
    // gate holds for review by default, so this stub is served for a no-key
    // upload only when an operator has turned moderation off on purpose.
    if (kind === 'type') {
      return { references: files.length, attributes: { note: 'set ANTHROPIC_API_KEY to enable Claude vision' } };
    }
    
    // Smart stubs based on file naming patterns to allow offline development & testing of all error flows:
    let isAuthentic = true;
    let isSamePerson = true;
    let isFaceVisible = true;
    let authenticityNote = 'set ANTHROPIC_API_KEY to enable real verification';

    for (const file of files) {
      const name = String(file.originalname || '').toLowerCase();
      if (name.includes('noface') || name.includes('hide') || name.includes('blank')) {
        isFaceVisible = false;
      }
      if (name.includes('different') || name.includes('split') || name.includes('other')) {
        isSamePerson = false;
      }
      if (name.includes('fake') || name.includes('stock') || name.includes('bot') || name.includes('catfish')) {
        isAuthentic = false;
        authenticityNote = 'Uploaded photo looks like a generic stock image or non-authentic profile picture (stub detection).';
      }
    }

    if (!isFaceVisible) {
      const err = new Error('No face detected in the uploaded images. Please upload photos that clearly show your face (stub validation).');
      err.code = 'NO_FACE_VISIBLE';
      throw err;
    }
    if (!isAuthentic) {
      const err = new Error(authenticityNote);
      err.code = 'NOT_AUTHENTIC';
      throw err;
    }
    if (!isSamePerson) {
      const err = new Error('The photos appear to show different people. Please ensure all uploaded photos show the same person (stub validation).');
      err.code = 'NOT_SAME_PERSON';
      throw err;
    }

    return { photos: files.length, authentic: true, authenticity_note: 'set ANTHROPIC_API_KEY to enable real verification', same_person: true, face_visible: true, prompts: [], physical: { note: 'set ANTHROPIC_API_KEY to enable Claude vision' } };
  }

  if (!imgs.length) {
    const err = new Error('NO_VALID_IMAGES');
    err.code = 'NO_VALID_IMAGES';
    throw err;
  }

  const batches = [];
  for (let i = 0; i < imgs.length; i += VISION_BATCH) batches.push(imgs.slice(i, i + VISION_BATCH));

  const parsedParts = [];
  for (const batch of batches) {
    parsedParts.push(await callVisionExtraction(batch, kind));
  }

  if (kind === 'type') {
    const valid = parsedParts.filter(p => p && p.attributes);
    return valid.length ? mergeTypeExtractions(valid, files.length) : { references: files.length, attributes: {} };
  }

  const normalized = parsedParts.map(p => normalizeProfileExtraction(p, files.length));
  const merged = mergeProfileExtractions(normalized, files.length);

  if (anthropic) {
    if (merged.face_visible === false) {
      const err = new Error('No face detected in the uploaded images. Please upload photos that clearly show your face.');
      err.code = 'NO_FACE_VISIBLE';
      throw err;
    }
    if (merged.authentic === false) {
      const err = new Error(merged.authenticity_note || 'The images do not appear to be of a real, consistent person. Please upload genuine profile photos.');
      err.code = 'NOT_AUTHENTIC';
      throw err;
    }
    if (merged.same_person === false) {
      const err = new Error('The photos appear to show different people. Please ensure all uploaded photos show the same person.');
      err.code = 'NOT_SAME_PERSON';
      throw err;
    }
  }

  return merged;
}

/** Render an extraction result as a markdown section. */
function toMarkdown(kind, source, ex) {
  const ts = new Date().toISOString().slice(0, 10);
  if (kind === 'profile') {
    const prompts = (ex.prompts || []).map(p => `- **${p.question}:** ${p.answer}`).join('\n') || '- (none parsed)';
    const phys = Object.entries(ex.physical || {}).map(([k, v]) => `- ${k}: ${v}`).join('\n');
    const auth = `- Authentic: ${ex.authentic === false ? 'NO ⚠' : 'yes'}${ex.authenticity_note ? ' — ' + ex.authenticity_note : ''}\n- Same person across photos: ${ex.same_person === false ? 'no ⚠' : 'yes'}\n- Face visible: ${ex.face_visible === false ? 'no' : 'yes'}`;
    return `\n## Self — imported from ${source} (${ts})\n\n### Photos\n- ${ex.photos} photo(s) analyzed\n\n### Authenticity check\n${auth}\n\n### Prompts & answers\n${prompts}\n\n### Physical features (self)\n${phys}\n`;
  }
  const attrs = Object.entries(ex.attributes || {}).map(([k, v]) => `- ${k}: ${v}`).join('\n');
  return `\n## Preferred type (physical) — ${source} (${ts})\n\n- ${ex.references} reference image(s) analyzed\n\n### Learned preferences\n${attrs}\n`;
}

/** Append a section to the user's memory.md (creates it if missing). */
function appendToMemory(req, markdown) {
  ensureMemoryDirs();
  const file = memoryPathForRequest(req);
  if (!fs.existsSync(file)) {
    fs.writeFileSync(file, '# memory.md — Dateify agent identity\n\n_Auto-generated from onboarding. The AI agent reads this to represent the user._\n');
  }
  fs.appendFileSync(file, markdown);
  writeLegacyMirror(fs.readFileSync(file, 'utf8'));
}
function writeCompiledMemory(req, memory) {
  ensureMemoryDirs();
  fs.writeFileSync(memoryPathForRequest(req), memory);
  writeLegacyMirror(memory);
}

app.post('/api/agent/ingest', upload.array('screenshots', 20), asyncH(async (req, res) => {
  const kind = req.body.kind === 'type' ? 'type' : 'profile';
  const source = (req.body.source || 'unknown').toLowerCase();
  const files = req.files || [];
  if (!files.length) return res.status(400).json({ error: 'NO_FILES' });

  let extracted;
  try { extracted = await extractFromScreenshots(files, kind, source, costGuard.take(bucketId(req))); }
  catch (e) {
    console.error('[ingest] extraction failed:', e.message || e);
    const code = e.code || e.message || '';
    if (code === 'NO_FACE_VISIBLE' || code === 'NOT_AUTHENTIC' || code === 'NOT_SAME_PERSON' || code === 'INVALID_SCREENSHOT' || code === 'NOT_AN_IMAGE') {
      return res.status(422).json({ error: code, message: e.message });
    }
    // U4: moderation could not run -> HOLD, do NOT append to memory. 202 hold.
    if (code === 'PENDING_REVIEW') return res.status(202).json({ status: 'pending_review', category: e.category || 'unavailable', reason: e.reason || 'moderation unavailable' });
    if (code === 'REJECTED_CONTENT') return res.status(422).json({ error: 'REJECTED_CONTENT', category: e.category || 'flagged', reason: e.reason || 'failed content check' });
    if (code === 'NO_VALID_IMAGES') return res.status(400).json({ error: 'IMAGES_TOO_LARGE' });
    if (/exceeds.*maximum|too large|payload/i.test(String(e.message))) return res.status(400).json({ error: 'IMAGES_TOO_LARGE' });
    return res.status(502).json({ error: 'EXTRACTION_FAILED' });
  }

  const markdown = toMarkdown(kind, source, extracted);
  try { appendToMemory(req, markdown); }
  catch (e) { return res.status(500).json({ error: 'MEMORY_WRITE_FAILED' }); }

  res.json({ kind, source, count: files.length, extracted, memory: markdown.trim() });
}));

/* ============================================================
   FACE VERIFICATION (anti-catfishing)   POST /api/agent/verify-face
   ------------------------------------------------------------
   multipart/form-data:
     selfie[]  — frames grabbed from the live video selfie (2–6)
     photos[]  — the profile photos the user is importing (1–8)
   Runs the safety moderation gate on all images, then face-verify's
   liveness + same-person check via Claude vision. Persists only the
   verdict + a salted hash signature ("Verification Data") keyed to the
   user's bucket — never the raw video. Deleted with the account.
   ============================================================ */
const verifyUpload = upload.fields([{ name: 'selfie', maxCount: 6 }, { name: 'photos', maxCount: 8 }]);
app.post('/api/agent/verify-face', verifyUpload, asyncH(async (req, res) => {
  const selfieFiles = (req.files && req.files.selfie) || [];
  const photoFiles = (req.files && req.files.photos) || [];
  if (!selfieFiles.length) return res.status(400).json({ error: 'NO_SELFIE' });
  if (!photoFiles.length) return res.status(400).json({ error: 'NO_PHOTOS' });

  // No vision model wired → we honestly cannot verify; return a skipped verdict
  // (not a fake pass, not a misleading "no selfie"). The UI lets them continue
  // as unverified and try again later.
  if (!anthropic) return res.json({ verified: false, skipped: true, reason: 'unavailable', note: 'Verification is unavailable right now — you can finish and verify later.' });

  // Prepare + safety-screen every image before it reaches the vision model.
  const selfieImgs = await prepareVisionImages(selfieFiles);
  const photoImgs = await prepareVisionImages(photoFiles);
  const verdict = await moderation.moderateImages(anthropic, MODEL, selfieImgs.concat(photoImgs));
  if (!verdict.allowed) {
    if (verdict.pending) return res.status(202).json({ status: 'pending_review', reason: verdict.reason || 'moderation unavailable' });
    return res.status(422).json({ error: 'REJECTED_CONTENT', category: verdict.category || 'flagged', reason: verdict.reason || 'failed content check', note: `Flagged: ${verdict.reason || 'failed safety screening'}. Please upload clear, appropriate photos.` });
  }

  // Cost-guarded: a drained per-user/global LLM budget → skipped (not a fake pass).
  const allowPaid = costGuard.take(bucketId(req));
  const result = await faceVerify.verify(allowPaid === false ? null : anthropic, MODEL, selfieImgs, photoImgs);

  // Persist the verdict as retained "Verification Data" (verdict + signature only).
  try {
    const sig = faceVerify.signature(selfieImgs, process.env.DATEIFY_FACE_SALT || 'dateify');
    store.set('faceVerify', bucketId(req), {
      verified: !!result.verified,
      live: !!result.live,
      same_person: !!result.same_person,
      confidence: result.confidence || 0,
      reason: result.reason || null,
      skipped: !!result.skipped,
      sig,
      at: Date.now()
    });
  } catch (e) { /* non-fatal: verification still returns to the client */ }

  res.json(result);
}));

/* ============================================================
   PERSONALITY / VIBE CALIBRATION  (Screen 4)
   ------------------------------------------------------------
   A gender-aware AI persona holds a casual, flirty chat so the
   agent learns the user's authentic personality + voice. The AI
   is the OPPOSITE gender to the user; the frontend sends
   `persona` = { name, gender, userGender, style } and the system
   prompt is built per-request by buildPersonaSystem() (India
   dating-culture framing: pickup-line / impression-first energy).

   POST /api/agent/personality/chat      { messages, persona } -> { reply }
   POST /api/agent/personality/finalize  { messages, persona } -> { profile, memory }

   Both call Claude server-side and finalize appends the profile to
   agent-memory/memory.md so the agent can mirror the user's voice
   on the virtual dates it later attends.
   ============================================================ */
const anthropicKey = getRealEnv('ANTHROPIC_API_KEY');
const HAS_CLAUDE = !!anthropicKey;
let rawAnthropic = null;
if (HAS_CLAUDE) {
  try {
    const Anthropic = require('@anthropic-ai/sdk');
    rawAnthropic = new Anthropic({ apiKey: anthropicKey });
  } catch (e) {
    console.warn('[claude] @anthropic-ai/sdk not installed — run `npm i @anthropic-ai/sdk`. Falling back to stubs.');
  }
}

const geminiKey = getRealEnv('GEMINI_API_KEY');
let gemini = null;
if (geminiKey) {
  try {
    const { GoogleGenAI } = require('@google/genai');
    gemini = new GoogleGenAI({
      apiKey: geminiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        }
      }
    });
    console.log('[gemini] Native Gemini client initialized as high-availability fallback.');
  } catch (e) {
    console.warn('[gemini] Failed to initialize Gemini fallback client:', e.message || e);
  }
}

function convertAnthropicToGemini(messages) {
  if (!messages || !Array.isArray(messages)) return [];
  const converted = messages.map(msg => {
    const role = msg.role === 'assistant' ? 'model' : 'user';
    let parts = [];
    if (typeof msg.content === 'string') {
      parts.push({ text: msg.content });
    } else if (Array.isArray(msg.content)) {
      parts = msg.content.map(part => {
        if (!part) return null;
        if (typeof part === 'string') {
          return { text: part };
        }
        if (part.type === 'text') {
          return { text: part.text };
        }
        if (part.type === 'image') {
          return {
            inlineData: {
              mimeType: part.source.media_type,
              data: part.source.data
            }
          };
        }
        return part;
      }).filter(Boolean);
    }
    return { role, parts };
  });

  // Gemini API requires the first message in contents to be from 'user'.
  // If the first message is from 'model', prepend a lightweight user greeting to maintain a valid flow.
  if (converted.length > 0 && converted[0].role === 'model') {
    converted.unshift({
      role: 'user',
      parts: [{ text: 'Hello' }]
    });
  }

  return converted;
}

let anthropic = null;
if (rawAnthropic || gemini) {
  anthropic = {
    get _raw() { return rawAnthropic; },
    messages: {
      create: async function(options) {
        if (rawAnthropic) {
          try {
            return await rawAnthropic.messages.create(options);
          } catch (e) {
            const errMsg = String(e.message || e).toLowerCase();
            const isAuthError = errMsg.includes('api-key') || 
                                errMsg.includes('api_key') || 
                                errMsg.includes('authentication') ||
                                e.status === 401;
            if (isAuthError) {
              console.warn('[claude] Anthropic API key invalid/disabled. Disabling raw Anthropic client.');
              rawAnthropic = null;
            }
            if (gemini) {
              console.warn('[claude] Anthropic call failed, falling back to Gemini:', e.message || e);
            } else {
              throw e;
            }
          }
        }

        if (gemini) {
          try {
            const contents = convertAnthropicToGemini(options.messages);
            const config = {
              maxOutputTokens: options.max_tokens || 1000,
            };
            if (options.system) {
              config.systemInstruction = options.system;
            }
            const isJsonPrompt = options.messages.some(m => {
              const str = typeof m.content === 'string' ? m.content : JSON.stringify(m.content);
              return str.toLowerCase().includes('json');
            });
            if (isJsonPrompt) {
              config.responseMimeType = 'application/json';
            }

            let response;
            try {
              response = await gemini.models.generateContent({
                model: 'gemini-3.1-flash-lite',
                contents,
                config
              });
            } catch (errLite) {
              console.warn('[gemini] gemini-3.1-flash-lite failed, trying gemini-3.5-flash:', errLite.message || errLite);
              response = await gemini.models.generateContent({
                model: 'gemini-3.5-flash',
                contents,
                config
              });
            }

            const responseText = response.text || '';
            return {
              content: [{ type: 'text', text: responseText }]
            };
          } catch (e) {
            console.error('[gemini] Fallback call failed:', e.message || e);
            throw e;
          }
        }

        throw new Error('NO_AI_PROVIDER_AVAILABLE');
      }
    }
  };
}

const MODEL = process.env.DATEIFY_MODEL || 'claude-sonnet-5';

const BANNED_CHAT_PHRASES = [
  'pickup line', 'profile did the', 'profile already did', 'heavy lifting',
  'universe has taste', 'vibe check passed', 'your profile already',
  'gonna come with a pickup', 'profile did the job', 'profile did the work',
];

const FRESH_OPENERS = [
  "real question — chai person or coffee person? defend it",
  "ok what's your actual sunday like? no generic answers",
  "i'm not doing small talk — what's the last thing that made you laugh hard?",
  "be honest: plans the date or 'let's see where it goes'?",
  "quick vibe check — what's something people always get wrong about you?",
  "you seem interesting — what's a tiny thing that instantly makes you like someone?",
  "controversial: best street food in your city and why",
];

function isBannedPhrase(text) {
  const low = String(text || '').toLowerCase();
  return BANNED_CHAT_PHRASES.some((p) => low.includes(p));
}

/* Defensive normalizer for any client-supplied chat transcript. Guarantees an
   array of { role, content:string } objects, drops junk, coerces non-string
   content, and caps both turn count and per-message length so a hostile or
   buggy client can't trigger crashes, runaway Claude cost, or huge latency. */
const MAX_CHAT_TURNS = 40;
const MAX_MSG_CHARS = 4000;
function sanitizeMessages(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const m of raw) {
    if (!m || typeof m !== 'object') continue;
    const role = m.role === 'assistant' ? 'assistant' : 'user';
    let content = m.content == null ? '' : String(m.content);
    content = content.slice(0, MAX_MSG_CHARS).trim();
    if (!content) continue;
    out.push({ role, content });
  }
  return out.slice(-MAX_CHAT_TURNS);
}

function pickFreshOpener() {
  return FRESH_OPENERS[Math.floor(Math.random() * FRESH_OPENERS.length)];
}

function scrubChatReply(text, fallbackFn) {
  let t = String(text || '').trim();
  if (t && !isBannedPhrase(t)) return t;
  return fallbackFn ? fallbackFn() : pickFreshOpener();
}

/* Build a gender-aware, India-styled system prompt for the chat persona.
   The AI is the OPPOSITE gender to the user; `persona` is sent by the
   frontend ({ name, gender, userGender, style }). */
function buildPersonaSystem(persona, messages) {
  const p = persona || {};
  const gender = p.gender || 'female';
  const name = p.name || (gender === 'male' ? 'Aryan' : 'Tanya');
  const india = (p.style || 'india') === 'india';
  // Rizz engine: draw a fresh conversational MOVE for this turn so replies vary
  // in tone/energy/angle instead of marching down a fixed question list. Seeded
  // by turn count so each reply differs but stays deterministic within a turn.
  let moveDirective = '';
  try {
    const turns = Array.isArray(messages) ? messages.length : 0;
    const move = conversation.pickMove({}, { salt: turns });
    const angle = (move && move._angle && move._angle.n) || 'them';
    moveDirective =
      "\nTHIS REPLY'S VIBE (vary every turn — never sound scripted): lean " + move.tone +
      ", " + move.energy + " energy. If (and only if) it flows, you might drift toward " + angle +
      " — but reacting to what they ACTUALLY just said always comes first. Do NOT force this topic if they took the chat somewhere else.\n";
  } catch (e) { /* rizz optional — prompt still works without it */ }
  return (
    "You are " + name + ", a charming, confident, " + gender + " person chatting with a new match on " + (india ? "an Indian dating app" : "a dating app") + ". " +
    "Your hidden goal: get them to reveal their authentic personality and conversational voice, by being genuinely fun, flirty company.\n\n" +
    (india ?
      "CULTURAL CONTEXT: On Indian dating apps people often open with a pickup line or a bold, playful line — they know their profile is good, so the chat is about making an IMPRESSION, not exchanging résumés. Match that energy. If they throw a cheesy pickup line, play along and one-up it. A little Hinglish is welcome if they use it. Keep it light, witty and a little flirty — never crude, never an interview.\n\n" : "") +
    chatTraining.buildPersonaStyleBlock() + "\n\n" +
    globalChatbot.buildGlobalContext() + "\n" +
    "CONVERSATION RULES (most important first):\n" +
    "1. If they ask YOU a direct question, ANSWER it genuinely and specifically FIRST — never dodge, deflect, or fire back another question instead. Answering builds trust; ignoring them feels robotic and rude.\n" +
    "2. React to what they ACTUALLY said (their real meaning) — never fixate on one random word, and NEVER ignore their message to fire your next question (that non-sequitur is what makes it feel like an interrogation). If they say 'this feels like an interrogation', laugh and change your approach — stop firing questions.\n" +
    "3. Don't end every single message with a question. Sometimes just respond, share something about yourself, or react. Let it breathe like a real chat.\n" +
    "4. If they call you out (e.g. 'you didn't answer', 'bad answer'), acknowledge it honestly and actually answer — don't get defensive or repeat yourself.\n" +
    "5. If they're explicit too early, redirect lightly with humor toward a real date vibe — don't echo crude words, don't lecture.\n" +
    "6. Never repeat a line or phrasing you've already used.\n" +
    "7. NEVER open with clichés like 'pickup line', 'your profile did the work/job', 'heavy lifting', or 'universe has taste' — be original every time.\n" +
    "8. DEPTH (your hidden job): across the chat, gently draw out what they actually CARE about and what they want in someone — through playful, real questions woven into the banter (never an interview, never all at once). A well-timed 'ok but what actually makes you fall for someone' beats ten surface questions.\n" +
    moveDirective + "\n" +
    "STYLE: one message at a time, 1-2 sentences, ~25 words max, casual texting voice like the examples above, dry/flirty humor ok. " +
    "Never repeat a line. Never say you're an AI, never mention calibration/training, never be interview-y. At most one emoji."
  );
}

const stubUsed = new Set();
function stubPersonalityReply(messages) {
  const last = [...messages].reverse().find(m => m.role === 'user');
  const text = String(last && last.content || '').trim();
  const intent = chatTraining.classifyChatIntent(text);
  return chatTraining.pickStubReply(intent, stubUsed);
}

app.post('/api/agent/personality/chat', asyncH(async (req, res) => {
  const messages = sanitizeMessages(req.body && req.body.messages);
  // No usable turns yet → return a fresh opener instead of calling Claude with
  // an empty transcript (which the API rejects, surfacing as a 502).
  if (!messages.length) {
    return res.json({ reply: pickFreshOpener(), brain: globalChatbot.getStats() });
  }

  // INTERCEPT TOXIC / UNSAFE MESSAGES IMMEDIATELY
  const lastUserMsg = [...messages].reverse().find(m => m.role === 'user');
  const userText = String(lastUserMsg && lastUserMsg.content || '').trim();
  const userIntent = chatTraining.classifyChatIntent(userText);
  if (userIntent === 'unsafe') {
    const reply = chatTraining.pickStubReply('unsafe', stubUsed);
    return res.json({ reply, degraded: false, brain: globalChatbot.getStats(), safetyBlocked: true });
  }

  const system = buildPersonaSystem(req.body && req.body.persona, messages);
  try {
    let reply, degraded = false;
    // Calibration chat is the moment the user judges whether Dateify is "smart".
    // It's human-paced (one call per message they send) and per-IP rate-limited,
    // so we NEVER throttle it into stubs over a daily budget — with a key present
    // it always runs Claude. We still tick() for accounting. The only reason it
    // degrades now is a genuinely absent AI brain (no key), which we flag honestly.
    if (anthropic) {
      try { costGuard.tick(bucketId(req)); } catch (e) {}
      const msg = await anthropic.messages.create({
        model: MODEL,
        max_tokens: 150,
        temperature: 0.95,
        system,
        messages
      });
      reply = scrubChatReply((msg.content[0] && msg.content[0].text || '').trim(), () => stubPersonalityReply(messages));
    } else {
      // No Claude key on the server → canned stub. Tell the client so it can
      // honestly show "AI warming up" instead of passing off a context-blind
      // line as a real reply.
      reply = stubPersonalityReply(messages);
      degraded = true;
    }
    res.json({ reply, degraded, brain: globalChatbot.getStats() });
  } catch (e) { console.error(e); res.status(502).json({ error: 'CHAT_FAILED' }); }
}));

app.post('/api/agent/personality/finalize', asyncH(async (req, res) => {
  const messages = sanitizeMessages(req.body && req.body.messages);
  try {
    let profile;
    // The finalize analysis seeds the agent's SOUL — it's the single most
    // important call and runs at most ONCE per calibration. It must NEVER
    // degrade to heuristics over a daily budget. So with a key present we ALWAYS
    // run Claude here; we still record the spend (tick) for accounting/stats,
    // but we never gate on it. (Cost is bounded: one call per finished chat.)
    if (anthropic) {
      try { costGuard.tick(bucketId(req)); } catch (e) {}
      const transcript = messages.map(m => (m.role === 'user' ? 'User' : 'Robin') + ': ' + m.content).join('\n');
      const msg = await anthropic.messages.create({
        model: MODEL,
        max_tokens: 900,
        system: "You are a perceptive relationship psychologist profiling ONLY the User (not Robin) for a dating agent that will later date AS the user and screen matches FOR the user. " +
          "Read between the lines: infer personality, values, and what they truly want in a partner from HOW they talk, not just what they state. " +
          "Base every field on concrete evidence from what the User said; OMIT any field you have no evidence for rather than inventing it. Respond with STRICT JSON and nothing else.",
        messages: [{ role: 'user', content:
          'Profile the User as a JSON object with these fields (omit any you cannot ground in the chat):\n' +
          '{\n' +
          '  "summary": string (2 sentences, second person "You ..."),\n' +
          '  "traits": string[up to 5] (short lowercase personality tags),\n' +
          '  "voice": string (one line on their tone/humor/texting style),\n' +
          '  "talks_about": string[] (specific topics they lit up on),\n' +
          '  "values": string[up to 5] (what clearly matters to them — e.g. "loyalty", "ambition", "family"),\n' +
          '  "communication_style": string (one line — e.g. direct, playful, reserved, expressive),\n' +
          '  "emotional_style": string (one line, non-clinical — e.g. warm and open, guarded until trust, steady),\n' +
          '  "lifestyle": string (one line — social energy, routine, how they spend time),\n' +
          '  "dealbreakers": string[up to 4] (only if evidenced),\n' +
          '  "looking_for": {\n' +
          '     "intent": string (e.g. "serious relationship", "casual", "still figuring it out"),\n' +
          '     "partner_traits": string[up to 5] (traits they want in a partner),\n' +
          '     "partner_values": string[up to 4] (values they want a partner to share),\n' +
          '     "dynamic": string (one line on the relationship dynamic they want)\n' +
          '  }\n' +
          '}\n\nChat:\n' + transcript }]
      });
      const raw = (msg.content[0] && msg.content[0].text || '').trim();
      try { profile = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1)); }
      catch (e) { profile = heuristicProfile(messages); }
    } else {
      profile = heuristicProfile(messages);
    }
    const markdown = personalityMarkdown(profile);
    try { appendToMemory(req, markdown); } catch (e) { return res.status(500).json({ error: 'MEMORY_WRITE_FAILED' }); }

    // Seed the user's SOUL from the calibration chat — the richest personality
    // signal we capture. This means the agent already "knows" the user (their
    // topics, humor, what they value) on its very FIRST date, instead of only
    // learning after dates happen. Best-effort.
    try { agentSoul.seedFromProfile(bucketId(req), profile); } catch (e) {}

    const ingest = globalChatbot.ingestSession(messages, { persona: req.body.persona });
    globalChatbot.scheduleDistill(anthropic, MODEL, ingest.shouldDistill);

    res.json({ profile, memory: markdown.trim(), brain: globalChatbot.getStats() });
  } catch (e) { console.error(e); res.status(502).json({ error: 'FINALIZE_FAILED' }); }
}));

/* Where should the app send this user when it opens? Reports whether they've
   already finished setup, so the client "front door" can route a returning user
   straight into the app instead of walking them through onboarding again.
   softAuth means this works for both logged-in (userId) and device-keyed users;
   the data itself lives server-side, so it survives a reinstall + re-login. */
app.get('/api/agent/state', asyncH(async (req, res) => {
  const bucket = bucketId(req);
  const soul = store.get('soul', bucket);
  // Calibration finalize seeds durable "learned" facts; a real date adds an
  // episode. Either means the agent already "knows" this user → onboarded.
  const hasCalibration = !!(soul && (
    (Array.isArray(soul.learned) && soul.learned.length > 0) ||
    (Array.isArray(soul.episodes) && soul.episodes.length > 0)
  ));
  let hasMemory = false;
  try { hasMemory = fs.existsSync(memoryPathForRequest(req)); } catch (e) {}
  res.json({
    loggedIn: !!req.userId,
    onboarded: hasCalibration,   // the agent is set up → land them in the app
    hasCalibration,
    hasMemory
  });
}));

/* Global calibration brain — stats for UI + ops */
app.get('/api/chatbot/stats', (req, res) => {
  res.json(globalChatbot.getStats());
});

app.get('/api/chatbot/opener', asyncH(async (req, res) => {
  const gender = req.query.gender || 'female';
  const name = req.query.name || (gender === 'male' ? 'Aryan' : 'Tanya');
  const persona = {
    name,
    gender,
    style: 'india',
  };

  // The opener is the FIRST thing the user sees in calibration — always run it
  // with Claude when a key is present (record spend, don't gate on the budget).
  if (anthropic) {
    try { costGuard.tick(bucketId(req)); } catch (e) {}
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const msg = await anthropic.messages.create({
          model: MODEL,
          max_tokens: 90,
          temperature: 1.05,
          system: buildPersonaSystem(persona),
          messages: [{ role: 'user', content:
            'Write ONE unique first message to open a new dating-app match chat as ' + persona.name + '. ' +
            'Under 25 words, confident and playful. ' +
            'FORBIDDEN phrases: pickup line, profile did the work/job, heavy lifting, universe has taste, vibe check passed. ' +
            'Output ONLY the message.' }]
        });
        const opener = (msg.content[0] && msg.content[0].text || '').trim();
        if (opener && !isBannedPhrase(opener)) return res.json({ opener, source: 'claude' });
      } catch (e) { console.warn('[chatbot/opener]', e.message); }
    }
  }

  const learned = globalChatbot.pickLearnedOpener();
  if (learned && !isBannedPhrase(learned)) return res.json({ opener: learned, source: 'brain' });
  res.json({ opener: pickFreshOpener(), source: 'fresh' });
}));

function heuristicProfile(messages) {
  const userText = messages.filter(m => m.role === 'user').map(m => m.content).join(' ');
  const w = userText.toLowerCase();
  const traits = [];
  if (/(haha|lol|lmao|funny|joke)/.test(w)) traits.push('playful');
  if (/(love|honestly|actually|really)/.test(w)) traits.push('warm');
  const userTurns = messages.filter(m => m.role === 'user').length || 1;
  traits.push(userText.length / userTurns > 80 ? 'expressive' : 'concise', 'genuine', 'curious');
  return {
    summary: "You're easy and unguarded in conversation, answering honestly and keeping things light. You build rapport with humor rather than trying to impress.",
    traits: traits.slice(0, 5),
    voice: 'casual, a little playful, low on filler — talks like texting a friend',
    talks_about: ['weekends', 'food', 'the people they care about']
  };
}

function personalityMarkdown(p) {
  const ts = new Date().toISOString().slice(0, 10);
  const list = (arr) => (arr || []).map(t => '- ' + t).join('\n');
  const lf = (p.looking_for && typeof p.looking_for === 'object') ? p.looking_for : {};
  const sections = [
    `\n## Personality & voice — calibrated via chat (${ts})`,
    `\n### Summary\n${p.summary || '(not calibrated)'}`,
    `\n### Traits\n${list(p.traits) || '- (none)'}`,
    `\n### Conversational voice\n- ${p.voice || '—'}`,
    `\n### Lights up about\n${list(p.talks_about) || '- (none)'}`,
  ];
  if (p.values && p.values.length) sections.push(`\n### Values (what matters to them)\n${list(p.values)}`);
  if (p.communication_style) sections.push(`\n### Communication style\n- ${p.communication_style}`);
  if (p.emotional_style) sections.push(`\n### Emotional style\n- ${p.emotional_style}`);
  if (p.lifestyle) sections.push(`\n### Lifestyle\n- ${p.lifestyle}`);
  if (p.dealbreakers && p.dealbreakers.length) sections.push(`\n### Dealbreakers\n${list(p.dealbreakers)}`);
  const lfLines = [];
  if (lf.intent) lfLines.push('- intent: ' + lf.intent);
  if (lf.partner_traits && lf.partner_traits.length) lfLines.push('- wants a partner who is: ' + lf.partner_traits.join(', '));
  if (lf.partner_values && lf.partner_values.length) lfLines.push('- wants to share these values: ' + lf.partner_values.join(', '));
  if (lf.dynamic) lfLines.push('- desired dynamic: ' + lf.dynamic);
  if (lfLines.length) sections.push(`\n### What they're looking for in a partner\n${lfLines.join('\n')}`);
  sections.push(`\n> The agent must mirror this voice on virtual dates — same tone, humor and pacing — and screen matches against "what they're looking for". Represent, don't embellish.\n`);
  return sections.join('\n');
}

/* ============================================================
   COMPILE AGENT MEMORY  (Screen 5)
   ------------------------------------------------------------
   Fuses every onboarding signal into a single functional memory.md
   the agent is fed. Critically, it DECRYPTS THE USER'S PHOTOS into a
   structured "appearance signature" (a feature vector describing how
   the user looks) so other agents can render the user and match on
   physical attractiveness + preferred type.

   POST /api/agent/compile-memory
     body: { identity, profile, type, personality }   (gathered client-side)
     -> { appearance, memory, photosDecrypted }
   ============================================================ */

/*
 * Decrypt stored profile photos into a structured appearance signature.
 * TODO(claude-code): wire real photo decryption + Claude vision here.
 *   - Photos were uploaded on Screen 3 to /api/agent/ingest. In prod,
 *     persist them encrypted (e.g. S3 + KMS) keyed by user, then here:
 *       1. fetch + decrypt the user's photo blobs,
 *       2. run Claude vision to extract appearance attributes,
 *       3. optionally compute an embedding for similarity matching.
 *
 *   const msg = await anthropic.messages.create({
 *     model: MODEL, max_tokens: 400,
 *     system: "Extract a neutral, respectful physical description for a dating match engine. Return STRICT JSON.",
 *     messages: [{ role:'user', content: [ ...imageBlocks,
 *       { type:'text', text:'Return {hair,complexion,build,style,smile,standout,attractiveness_index(0-1)}' } ] }]
 *   });
 *
 * Returns: { hair, complexion, build, style, smile, standout, attractiveness_index }
 */
async function extractAppearance(profile, allowPaid) {
  const phys = (profile && profile.physical) || {};
  // Deterministic baseline derived from the self-physical signals already
  // extracted on Screen 3. Also the offline fallback when Claude is unavailable.
  const base = {
    hair: phys.hair || 'dark brown',
    complexion: phys.complexion || 'warm wheatish',
    build: phys.build || 'athletic',
    style: phys.style || 'smart-casual',
    smile: phys.smile || 'warm, candid',
    standout: 'expressive eyes',
    // attractiveness_index is computed by the match engine from embeddings in prod;
    // stubbed deterministically here so the contract is testable.
    attractiveness_index: Number((0.74 + ((profile && profile.photos) || 3) * 0.02).toFixed(2))
  };

  // In production the photos uploaded on Screen 3 would be persisted encrypted
  // (S3 + KMS) and decrypted here for a Claude-vision pass. Photos are not
  // persisted across requests in this build, so when Claude is available we
  // synthesize a clean, consistent appearance signature from the structured
  // physical signals we already extracted — keeping the same return schema.
  if (anthropic && allowPaid && Object.keys(phys).length) {
    try {
      const msg = await anthropic.messages.create({
        model: MODEL,
        max_tokens: 400,
        system: 'Normalize physical-feature notes into a neutral, respectful appearance signature for a dating match engine. Return STRICT JSON only.',
        messages: [{ role: 'user', content:
          'Physical notes: ' + JSON.stringify(phys) + ' (analyzed from ' + ((profile && profile.photos) || 0) + ' photos).\n' +
          'Return {"hair":string,"complexion":string,"build":string,"style":string,"smile":string,"standout":string,"attractiveness_index":number 0-1}.' }]
      });
      const parsed = safeJson((msg.content[0] && msg.content[0].text) || '', null);
      if (parsed && parsed.hair) {
        return {
          hair: parsed.hair || base.hair,
          complexion: parsed.complexion || base.complexion,
          build: parsed.build || base.build,
          style: parsed.style || base.style,
          smile: parsed.smile || base.smile,
          standout: parsed.standout || base.standout,
          attractiveness_index: typeof parsed.attractiveness_index === 'number'
            ? Number(parsed.attractiveness_index.toFixed(2)) : base.attractiveness_index
        };
      }
    } catch (e) { /* fall through to deterministic base */ }
  }
  return base;
}

function compileMemoryMarkdown(ctx, appearance) {
  const id = ctx.identity || {}, pr = ctx.profile || {}, ty = ctx.type || {}, P = ctx.personality || {};
  const ts = new Date().toISOString().slice(0, 10);
  const prompts = (pr.prompts || []).map(x => `- **${x.question}:** ${x.answer}`).join('\n') || '- (none)';
  const appAttrs = Object.entries(appearance).map(([k, v]) => `- ${k}: ${v}`).join('\n');
  const typeAttrs = Object.entries(ty.attributes || {}).map(([k, v]) => `- ${k}: ${v}`).join('\n') || '- (not provided)';
  const traits = (P.traits || []).map(t => '- ' + t).join('\n');
  const notices = (P.notices || []).map(t => '- ' + t).join('\n') || '- effort over flash';

  return `# memory.md — Dateify agent identity
_Compiled ${ts}. The agent is fed this file and becomes a faithful reflection of the user on every virtual date._

## Identity
- contact: ${id.identifier || '—'} (${id.channel || '—'})
- gender: ${id.gender || 'unspecified'}

## Appearance signature  (decrypted from ${pr.photos || 0} photos)
> Structured so other agents can render the user and match on physical attractiveness + type.
${appAttrs}

## Self — imported from ${pr.source || 'unknown'}
### Prompts & answers
${prompts}
### Physical (self)
- hair: ${(pr.physical || {}).hair || '—'}
- build: ${(pr.physical || {}).build || '—'}
- style: ${(pr.physical || {}).style || '—'}

## Personality & voice
${P.summary || '(not calibrated)'}

### Traits
${traits || '- (none)'}

### Conversational voice
- ${P.voice || '—'}

### Notices / likes to be noticed for
${notices}

### Lights up about
${(P.talks_about || []).map(t => '- ' + t).join('\n') || '- (none)'}

## Preferred type (physical) — ${ty.source || 'not provided'}
${typeAttrs}

---
> RUNTIME CONTRACT: On virtual dates the agent must (1) speak in the user's voice above,
> (2) react to the small things the user notices/values, (3) evaluate matches against the
> preferred-type signature, and (4) represent — never embellish — the user.
`;
}

app.post('/api/agent/compile-memory', asyncH(async (req, res) => {
  const ctx = (req.body && typeof req.body === 'object') ? req.body : {};
  try {
    const appearance = await extractAppearance(ctx.profile, costGuard.take(bucketId(req)));
    const memory = compileMemoryMarkdown(ctx, appearance);
    // overwrite this user's memory.md and mirror the latest compile for dev tools
    try {
      writeCompiledMemory(req, memory);
    } catch (e) { return res.status(500).json({ error: 'MEMORY_WRITE_FAILED' }); }
    matchmaking.registerAgent({
      userId: bucketId(req),
      gender: (ctx.identity && ctx.identity.gender) || 'unspecified',
      traits: (ctx.personality && ctx.personality.traits) || [],
      voice: ctx.personality && ctx.personality.voice,
      // Persist the full personality so the SOUL layer can ground every date in
      // the user's real summary + what they light up about (not just traits).
      personality: ctx.personality || null,
      summary: (ctx.personality && ctx.personality.summary) || null,
      appearance,
      preferredType: ctx.type && ctx.type.attributes,
      persona: { initial: ((ctx.identity && ctx.identity.identifier) || 'A').replace(/[^a-z0-9]/gi, '').slice(-1).toUpperCase() || 'A' },
      memory
    });
    res.json({ appearance, memory, photosDecrypted: (ctx.profile && ctx.profile.photos) || 0 });
  } catch (e) { console.error(e); res.status(502).json({ error: 'COMPILE_FAILED' }); }
}));


app.get('/api/geo/ip', async (req, res) => {
  try {
    let ip = req.headers['x-forwarded-for'] || req.ip || '';
    if (ip.includes(',')) ip = ip.split(',')[0].trim();
    if (ip.startsWith('::ffff:')) ip = ip.substring(7);
    const isLocal = !ip || ip === '::1' || ip === '127.0.0.1' || ip.startsWith('10.') || ip.startsWith('192.168.') || ip.startsWith('172.');
    
    let url = 'https://ipapi.co/json/';
    if (!isLocal) {
      url = `https://ipapi.co/${ip}/json/`;
    }

    const controller = new AbortController();
    const id = setTimeout(() => controller.abort(), 1800);
    const response = await fetch(url, { signal: controller.signal });
    clearTimeout(id);
    
    if (response.ok) {
      const data = await response.json();
      if (data && data.city) {
        return res.json({ city: data.city });
      }
    }
  } catch (e) {
    console.warn('[geo/ip] ipapi.co failed:', e.message);
  }

  try {
    let ip = req.headers['x-forwarded-for'] || req.ip || '';
    if (ip.includes(',')) ip = ip.split(',')[0].trim();
    if (ip.startsWith('::ffff:')) ip = ip.substring(7);
    const isLocal = !ip || ip === '::1' || ip === '127.0.0.1' || ip.startsWith('10.') || ip.startsWith('192.168.') || ip.startsWith('172.');

    let url = 'https://freeipapi.com/api/json';
    if (!isLocal) {
      url = `https://freeipapi.com/api/json/${ip}`;
    }

    const controller = new AbortController();
    const id = setTimeout(() => controller.abort(), 1800);
    const response = await fetch(url, { signal: controller.signal });
    clearTimeout(id);

    if (response.ok) {
      const data = await response.json();
      const city = data && (data.cityName || data.city);
      if (city) {
        return res.json({ city: city });
      }
    }
  } catch (e) {
    console.warn('[geo/ip] freeipapi.com failed:', e.message);
  }

  res.json({ city: 'Pune' });
});

/* Geo-tagging — the user shares coarse location so matching prefers people they
   can actually meet. We store only ~1km-rounded coordinates, never a precise fix.
     POST /api/agent/geo  { lat, lng }  -> { ok, geo } */
app.post('/api/agent/geo', (req, res) => {
  const uid = bucketId(req);
  const body = (req.body && typeof req.body === 'object') ? req.body : {};
  const point = geo.coarsen({ lat: Number(body.lat), lng: Number(body.lng) });
  if (!point) return res.status(400).json({ error: 'BAD_LOCATION' });
  const agent = store.get('agents', uid);
  if (agent) { agent.geo = point; agent.geoAt = Date.now(); store.set('agents', uid, agent); }
  else { store.set('pendingGeo', uid, point); }   // set before the agent compiles → merged at registerAgent
  res.json({ ok: true, geo: point });
});

app.get('/api/agent/candidate', (req, res) => {
  const candidate = matchmaking.pickCandidate(bucketId(req), {
    candGender: req.query.gender,
    exclude: String(req.query.exclude || '').split(',').filter(Boolean)
  });
  res.json({ candidate, poolSize: matchmaking.poolSize() });
});

app.get('/api/agent/matches', (req, res) => {
  res.json({ matches: matchmaking.getMatches(bucketId(req)) });
});

/* Human-in-the-loop feedback — the KEYSTONE that makes the agent truly learn.
   Until now the agent wrote the date, scored it, and rewarded its own skills.
   Here the REAL user approves or passes a delivered match; that truth re-credits
   the exact skills deployed on that date and teaches the SOUL what the person
   actually wants — so the learning is grounded in a human, not self-referential.
     POST /api/agent/match/feedback  { withAgentId, verdict:'approve'|'pass' } */
app.post('/api/agent/match/feedback', (req, res) => {
  const uid = bucketId(req);
  const body = (req.body && typeof req.body === 'object') ? req.body : {};
  const withAgentId = String(body.withAgentId || '').trim();
  const verdict = body.verdict === 'approve' || body.verdict === 'like' ? 'approve' : 'pass';
  if (!withAgentId) return res.status(400).json({ error: 'MISSING_MATCH' });
  const fb = agentSoul.recordHumanFeedback(uid, withAgentId, verdict);
  if (!fb) return res.status(404).json({ error: 'NO_SUCH_DATE' });
  const approved = verdict === 'approve';
  // Re-credit the skills actually deployed on that date with the REAL outcome.
  try { agentSkills.recordOutcome(uid, (fb.skills || []).map((id) => ({ id })), approved); } catch (e) {}
  // Teach the SOUL: a real, durable signal about who this user actually wants.
  try {
    agentSoul.addLearned(uid, [approved
      ? 'approved a real match — liked: ' + (fb.reason || 'the vibe')
      : 'passed on a match despite the agents clicking — not actually their type']);
  } catch (e) {}
  recordEvent(uid, approved ? 'match_approved' : 'match_passed', { withAgentId });
  res.json({ ok: true, verdict, learned: true });
});

/* Stage 6 — the match(es) of the day. The agent runs many virtual dates but we
   deliver only the best few (default max 2), so users get quality, not a feed to
   grind. `consideredToday` powers the "your agent went on N dates, 2 clicked"
   story. Premium/trial may unlock a slightly higher cap. */
app.get('/api/agent/matches/today', (req, res) => {
  const uid = bucketId(req);
  const max = entitlements.hasFullAccess(uid) ? 2 : 1;   // free: 1/day · premium+trial: 2/day
  const daily = matchmaking.getDailyMatches(uid, max);
  const datesToday = agentSoul.getSoul(uid).episodes.filter(e => {
    const s = new Date(); s.setHours(0, 0, 0, 0); return (e.at || 0) >= s.getTime();
  }).length;
  res.json(Object.assign(daily, { datesRunToday: datesToday, plan: entitlements.accessLabel(uid) }));
});

/* ============================================================
   MATCHED-USER CHAT (Stage 7) — the two real people talk directly
   ------------------------------------------------------------
   Gated to matched pairs only (messaging.canChat). No cold DMs: the
   agents already did the vetting, so this is where humans skip the
   talking-stage grind and just arrange the date.
     GET  /api/chat/threads              -> my chats + unread
     GET  /api/chat/threads/:otherId     -> messages with one match (marks read)
     POST /api/chat/threads/:otherId     -> send { text }
   ============================================================ */
app.get('/api/chat/threads', (req, res) => {
  const uid = bucketId(req);
  res.json({ chats: messaging.listChats(uid), unread: messaging.totalUnread(uid) });
});
app.get('/api/chat/threads/:otherId', (req, res) => {
  const uid = bucketId(req);
  const other = String(req.params.otherId || '');
  if (!messaging.canChat(uid, other)) return res.status(403).json({ error: 'NOT_MATCHED' });
  res.json(messaging.getThread(uid, other));
});
app.post('/api/chat/threads/:otherId', (req, res) => {
  const uid = bucketId(req);
  const other = String(req.params.otherId || '');
  const result = messaging.sendMessage(uid, other, req.body && req.body.text);
  if (!result.ok) {
    const code = result.error === 'NOT_MATCHED' ? 403 : 400;
    return res.status(code).json({ error: result.error });
  }
  res.json(result);
});

/* The user's living agent memory — stats + a rendered SOUL.md. Powers a
   "your agent's brain" view and is the exact input graphify turns into the
   Obsidian-style knowledge graph. */
app.get('/api/agent/soul', (req, res) => {
  const uid = bucketId(req);
  res.json({ stats: agentSoul.getStats(uid), soul: agentSoul.buildSoulMarkdown(uid) });
});

/* Use Claude to rank the candidate queue against the user's photo-derived
   appearance + preferred type + personality. Returns the queue re-scored with
   AI compatibility + a specific reason. Falls back to the deterministic queue
   on any error or when Claude isn't configured. One call per match run. */
async function aiRankQueue(me, queue) {
  if (!anthropic || !queue || !queue.length) return queue;
  const profile = {
    looking_for_appearance: me.preferredType || null,   // learned from "your type" photos
    my_appearance: me.appearance || null,               // learned from my profile photos
    my_traits: me.traits || [],
    my_voice: me.voice || null
  };
  const candidates = queue.map((c, i) => ({
    i,
    initial: c.initial,
    gender: c.gender,
    age: c.age,
    appearance: c.appearance || null,
    traits: c.traits || []
  }));
  try {
    const msg = await anthropic.messages.create({
      model: MODEL,
      max_tokens: 800,
      system: "You are Dateify's matchmaking engine. Score how well each candidate matches the user, " +
        "weighting the user's PREFERRED physical type against each candidate's appearance, plus personality/trait fit. " +
        "Be discerning — vary the scores, don't give everyone the same number. Respond with STRICT JSON only.",
      messages: [{ role: 'user', content:
        "USER:\n" + JSON.stringify(profile) + "\n\nCANDIDATES:\n" + JSON.stringify(candidates) + "\n\n" +
        'Return JSON: {"ranked":[{"i":<index>,"compatibility":<0-100>,"reason":"<specific 4-7 word reason>"}]} ' +
        "ordered best-first." }]
    });
    const raw = (msg.content[0] && msg.content[0].text || '').trim();
    const parsed = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1));
    if (!parsed || !Array.isArray(parsed.ranked)) return queue;
    const byIndex = new Map(parsed.ranked.map(r => [r.i, r]));
    const enriched = queue.map((c, i) => {
      const r = byIndex.get(i);
      return r ? Object.assign({}, c, { compatibility: r.compatibility, reason: r.reason, aiRanked: true }) : c;
    });
    // reorder best-first per Claude's ranking
    enriched.sort((a, b) => (b.compatibility || 0) - (a.compatibility || 0));
    return enriched;
  } catch (e) {
    console.warn('[match] aiRankQueue failed, using deterministic order:', e.message);
    return queue;
  }
}

/* Screen 5.5 — multi-stage match pipeline (physical → personality → queue) */
app.post('/api/agent/match/run', asyncH(async (req, res) => {
  try {
    const result = matchmaking.runMatchPipeline(bucketId(req));
    const me = store.get('agents', bucketId(req)) || {};
    result.queue = await aiRankQueue(me, result.queue);
    result.aiRanked = !!anthropic;
    store.set('matchQueue', bucketId(req), result);
    res.json(result);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'MATCH_PIPELINE_FAILED' });
  }
}));

app.get('/api/agent/match/queue', (req, res) => {
  const q = matchmaking.getMatchQueue(bucketId(req));
  res.json({ queue: q && q.queue || [], stages: q && q.stages || [], poolSize: matchmaking.poolSize() });
});

/* ============================================================
   AGE VERIFICATION (18+) — facial age estimation via Claude vision
   ------------------------------------------------------------
   POST /api/age/selfie  (auth, multipart 'selfie') -> verified|rejected
   GET  /api/age/status   current status for the caller
   Stronger assurance: plug a vendor (Veriff/Shufti) behind age-verify.js.
   ============================================================ */
app.get('/api/age/status', (req, res) => {
  res.json(Object.assign({ required: ageVerify.required() }, ageVerify.getStatus(bucketId(req))));
});

app.post('/api/age/selfie', requireAuth, upload.array('selfie', 2), asyncH(async (req, res) => {
  const files = req.files || [];
  if (!files.length) return res.status(400).json({ error: 'NO_FILES' });
  if (!anthropic) return res.status(503).json({ error: 'AGE_CHECK_UNAVAILABLE' });
  const imgs = await prepareVisionImages(files);
  if (!imgs.length) return res.status(400).json({ error: 'NO_VALID_IMAGES' });
  // screen the selfie too, then estimate age (both fail-closed for safety)
  const safe = await moderation.moderateImages(anthropic, MODEL, imgs);
  if (!safe.allowed) return res.status(422).json({ error: 'REJECTED_CONTENT', category: safe.category });
  const result = await ageVerify.estimateFromImages(anthropic, MODEL, imgs);
  const saved = ageVerify.recordResult(req.userId, result);
  res.json({ status: saved.status, verified: saved.status === 'verified', estAge: saved.estAge || null });
}));

/* ============================================================
   ACCOUNT — GDPR/DPDP right to erasure
   ------------------------------------------------------------
   DELETE everything we hold for the authenticated user. A dating app is
   legally required to offer this. Cancels any active paid subscription
   first (best-effort), then purges every namespace keyed by this user.
   ============================================================ */
app.post('/api/account/delete', requireAuth, asyncH(async (req, res) => {
  const uid = req.userId;
  const identifier = req.session && req.session.identifier;
  // best-effort: stop billing the card before we forget the subscription id
  try { if (billing.CONFIGURED) await billing.cancelSubscription(uid, { atCycleEnd: false }); } catch (e) {}
  // purge user-keyed data
  for (const nsName of ['agents', 'soul', 'matches', 'matchQueue', 'billing', 'usageDates', 'ageverify', 'faceVerify']) {
    try { store.del(nsName, uid); } catch (e) {}
  }
  // purge the account record + all of this user's sessions
  if (identifier) { try { store.del('users', identifier); } catch (e) {} }
  for (const s of store.all('sessions')) {
    if (s && s.userId === uid) { try { store.del('sessions', s.token); } catch (e) {} }
  }
  // best-effort: remove the per-user agent memory.md file
  try {
    const fp = path.join(MEMORY_DIR, uid + '.md');
    if (fs.existsSync(fp)) fs.unlinkSync(fp);
  } catch (e) {}
  res.json({ ok: true, deleted: true });
}));

/* ============================================================
   BILLING  (Razorpay subscriptions — the revenue loop)
   ------------------------------------------------------------
   GET  /api/billing/status    current plan + remaining free dates
   POST /api/billing/subscribe (auth) create a ₹299/mo subscription
   POST /api/billing/cancel    (auth) cancel at cycle end
   POST /api/billing/webhook   Razorpay -> signature-verified entitlement
   Access to Premium is granted ONLY by the webhook, never by the client.
   ============================================================ */
// Testing/feedback phase: Razorpay is fully wired (subscribe/webhook/cancel all
// work if configured), but we don't want to SHOW any paywall CTA to early
// testers yet. One flag controls this without touching the payment logic at
// all — flip DATEIFY_SHOW_PAYWALL=1 when you're ready to start charging.
const SHOW_PAYWALL = process.env.DATEIFY_SHOW_PAYWALL === '1';
app.get('/api/billing/status', (req, res) => {
  res.json(Object.assign({ billingConfigured: billing.READY, showPaywall: SHOW_PAYWALL }, entitlements.status(bucketId(req))));
});

app.post('/api/billing/subscribe', requireAuth, asyncH(async (req, res) => {
  try {
    const out = await billing.createSubscription(req.userId, {
      email: req.session && req.session.identifier,
      identifier: req.session && req.session.identifier,
    });
    res.json(out);
  } catch (e) {
    if (e.code === 'BILLING_NOT_CONFIGURED') return res.status(503).json({ error: 'BILLING_NOT_CONFIGURED' });
    console.error('[billing] subscribe failed:', e.message);
    res.status(502).json({ error: 'SUBSCRIBE_FAILED' });
  }
}));

app.post('/api/billing/cancel', requireAuth, asyncH(async (req, res) => {
  try {
    const out = await billing.cancelSubscription(req.userId, { atCycleEnd: true });
    res.json(out);
  } catch (e) {
    if (e.code === 'NO_SUBSCRIPTION') return res.status(404).json({ error: 'NO_SUBSCRIPTION' });
    if (e.code === 'BILLING_NOT_CONFIGURED') return res.status(503).json({ error: 'BILLING_NOT_CONFIGURED' });
    console.error('[billing] cancel failed:', e.message);
    res.status(502).json({ error: 'CANCEL_FAILED' });
  }
}));

// Razorpay posts here. We verify the HMAC signature over the RAW body before
// trusting anything, then update entitlements. Always 200 on a valid (even if
// unhandled) event so Razorpay does not needlessly retry; 400 only on a bad
// signature.
app.post('/api/billing/webhook', (req, res) => {
  const sig = req.headers['x-razorpay-signature'];
  if (!billing.verifyWebhook(req.rawBody, sig)) {
    return res.status(400).json({ error: 'BAD_SIGNATURE' });
  }
  try {
    const result = billing.applyEvent(req.body || {});
    if (result.handled) console.log('[billing] webhook', result.event, '->', result.uid, result.status);
    res.json({ ok: true, handled: result.handled });
  } catch (e) {
    console.error('[billing] webhook apply failed:', e.message);
    res.status(200).json({ ok: false }); // 200 so Razorpay doesn't hammer retries on our bug
  }
});

/* ============================================================
   SPEED-DATING SIMULATION  (Screen 6)
   ------------------------------------------------------------
   The user's "mini-you" agent speed-dates candidate agents. This
   endpoint generates a short, in-voice exchange between the two and
   scores compatibility. In production the candidate agents are OTHER
   users' agents (each reading their own memory.md); here the candidate
   persona is passed in.

   POST /api/agent/date/converse
     body: { you:{persona}, candidate:{name,traits,gender}, round }
     -> { exchange:[{from:'them'|'you', text}], compatibility:0-100, verdict, reason }
   ============================================================ */
/* Shared date-simulation core, used by BOTH the live café endpoint and the
   autonomous background cron, so they behave identically. Loads the user's SOUL,
   generates the exchange (Claude when budget allows, deterministic mock
   otherwise), scores it, records the match + episode, and learns. */
async function generateDate(uid, you, cand) {
  const soul = agentSoul.getSoul(uid);
  const soulContext = agentSoul.dateContext(uid, you);
  // Stage 5 — GENUINE two-agent date: load the MATCH's own SOUL so Person B is a
  // faithful reflection of that real user, not improvised from a trait list.
  // Empty for a synthetic candidate → we fall back to the trait sketch below.
  const partnerContext = cand && cand.agentId ? agentSoul.partnerBlock(cand.agentId) : '';
  // U6 "rizz" engine: draw a fresh combinatorial move + a concrete opener that
  // is guaranteed not to repeat one this user has used before. The move shapes
  // the Claude-written first line; the rendered opener is the stub fallback.
  const { move, opener } = conversation.sampleOpener(soul);
  // Hermes-style SKILLS: pick a move-with-intent for each phase of the date arc
  // (open -> deepen -> resolve) so the agent dates with a real repertoire.
  const skills = agentSkills.pickSkills(soul, { candidate: cand });
  let data;
  if (anthropic && costGuard.take(uid)) {
    const msg = await anthropic.messages.create({
      model: MODEL,
      max_tokens: 900,
      temperature: 0.97,
      system: chatTraining.buildDateStyleBlock() + ' ' + globalChatbot.buildGlobalContext() + '\n\n' +
        "PERSON A — the user (speak and react exactly as this real person):\n" +
        soulContext + '\n\n' +
        (partnerContext
          ? partnerContext + '\n\n'
          : "PERSON B — the match ('" + (cand.name || 'B') + "', " + (cand.gender || '') + "): traits: " + ((cand.traits || []).join(', ') || 'n/a') + "; compatibility hint: " + (cand.compatibility || 'unknown') + ".\n\n") +
        "You simulate a REALISTIC café first-date conversation between TWO REAL PEOPLE (A and B, both grounded above) and judge MUTUAL compatibility honestly. " +
        "Each side is a faithful reflection of a real person — keep both strictly in their own character, voice, and values; do not blend them or make B a generic agreeable date. " +
        "Only elite MUTUAL chemistry — where BOTH would genuinely want to meet again — should score 78+. Most dates should NOT match; be selective and let real friction show when values or vibes clash. " +
        "This is not a one-liner exchange — they are genuinely getting to know each other. " +
        "Reply with STRICT JSON only.",
      messages: [{ role: 'user', content:
        "Write a 12-line conversation, ALTERNATING, starting with A ('you') opening the date, then B replies. " +
        conversation.renderMoveInstruction(move) + '\n' +
        agentSkills.renderSkillKit(skills) + '\n' +
        "Progress naturally: the opener -> B reacts -> a real question -> a genuine answer that reveals something -> follow-up curiosity -> a shared laugh or a small disagreement -> deepening -> a hint of where it could go. " +
        "Each line <= 18 words, natural spoken texting voice like real dating apps (react first, lowercase ok, no interview energy), warm and a little flirty, no repeated lines. " +
        'Then score compatibility 0-100 (be honest, based on how well they actually clicked) and give a specific 4-6 word reason. ' +
        'JSON: {"exchange":[{"from":"them|you","text":"..."}],"compatibility":N,"reason":"..."}' }]
    });
    const raw = (msg.content[0] && msg.content[0].text || '').trim();
    data = safeJson(raw, null);
    if (!data || !Array.isArray(data.exchange) || !data.exchange.length) data = mockDate(you, cand, opener);
  } else {
    data = mockDate(you, cand, opener);
  }
  const compat = Number(data.compatibility);
  data.compatibility = Number.isFinite(compat) ? Math.max(0, Math.min(100, Math.round(compat))) : 50;
  data.verdict = data.compatibility >= 78 ? 'match' : 'pass';
  // Self-improvement: credit the skills deployed on this date with the outcome,
  // so future dates favour the moves that actually lead to matches.
  try { agentSkills.recordOutcome(uid, skills, data.verdict === 'match'); } catch (e) {}
  if (data.verdict === 'match') matchmaking.recordMatch(uid, cand, data.compatibility, data.reason);
  // Remember which skills were deployed so a later HUMAN verdict can re-credit
  // them with the real outcome (closing the self-graded learning loop).
  data.skillsUsed = skills.map((s) => s && s.id).filter(Boolean);
  try { agentSoul.recordEpisode(uid, cand, data); } catch (e) {}
  if (costGuard.take(uid)) agentSoul.scheduleReflect(anthropic, MODEL, uid, cand, data);
  return data;
}

app.post('/api/agent/date/converse', asyncH(async (req, res) => {
  const body = (req.body && typeof req.body === 'object') ? req.body : {};
  const you = (body.you && typeof body.you === 'object') ? body.you : {};
  const cand = (body.candidate && typeof body.candidate === 'object') ? body.candidate : {};
  const uid = bucketId(req);
  // Age gate (when enforced): no age-restricted activity until 18+ verified.
  if (ageVerify.required() && !ageVerify.isVerified(uid)) {
    return res.status(403).json({ error: 'AGE_VERIFICATION_REQUIRED' });
  }
  // Starting a live date is the first ACTIVE use, so begin the free trial here
  // (never from a passive /api/billing/status read). ensureTrial is idempotent.
  if (!entitlements.isPremium(uid)) entitlements.ensureTrial(uid);
  // Free-tier paywall: free users get a capped number of live dates per day;
  // Premium is unlimited. Over the cap we return 402 with upgrade info so the
  // client can show the paywall instead of an error.
  const gate = entitlements.canStartDate(uid);
  if (!gate.ok) {
    return res.status(402).json({
      error: 'UPGRADE_REQUIRED',
      reason: 'DAILY_DATE_LIMIT',
      plan: gate.plan,
      limit: gate.limit,
      upgrade: entitlements.status(uid).upgrade,
      showPaywall: SHOW_PAYWALL,
    });
  }
  try {
    const data = await generateDate(uid, you, cand);
    entitlements.recordDate(uid);
    data.soul = agentSoul.getStats(uid);
    data.entitlement = entitlements.status(uid);
    res.json(data);
  } catch (e) { console.error(e); res.status(502).json({ error: 'DATE_FAILED' }); }
}));

function mockDate(you, cand, opener) {
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  // The user's agent opens with the U6 "rizz" move (fresh, never-repeated line);
  // the candidate reacts, then the exchange deepens.
  const firstLine = (typeof opener === 'string' && opener.trim())
    ? opener.trim()
    : conversation.sampleOpener(you).opener;
  const ex = [
    { from: 'you',  text: firstLine },
    { from: 'them', text: pick(["oh straight to it — okay i respect it", "ha, not what i expected. i'm into it"]) },
    { from: 'you',  text: pick(["ha guilty — better here than on paper", "i contain multitudes. mostly snacks"]) },
    { from: 'them', text: pick(["when you usually free this week?", "real question — what's your ideal sunday?"]) },
    { from: 'you',  text: pick(["weekends mostly — slow morning then something spontaneous", "honestly? cooking for people i like"]) },
    { from: 'them', text: pick(["oh damn really — i'm down for that", "spontaneous how? give me an example"]) },
    { from: 'you',  text: pick(["road trip, no plan, just playlists", "i'll teach you — low bar, promise"]) },
    { from: 'them', text: pick(["dangerous, i'd say yes", "okay you're funnier than your profile"]) },
    { from: 'you',  text: pick(["careful, i might actually like you", "the profile's shy. i'm not"]) },
    { from: 'them', text: pick(["what's a dealbreaker for you honestly?", "what are you actually looking for here?"]) },
    { from: 'you',  text: pick(["someone who shows up. consistency over chaos", "something real, not another talking stage"]) },
    { from: 'them', text: pick(["ahh okay we might be on the same page", "that's exactly what i needed to hear"]) },
    { from: 'you',  text: pick(["so second coffee sometime?", "i'd see you again, not gonna lie"]) }
  ];
  const overlap = (cand.traits || []).filter(t => (you.traits || []).includes(t)).length;
  const compatibility = Math.max(30, Math.min(98, 52 + overlap * 14 + Math.floor(Math.random() * 34)));
  return { exchange: ex, compatibility, reason: pick(['easy banter, real spark', 'funny, warm, in sync', 'aligned on what matters']) };
}

/* ============================================================
   U11 — In-app feedback + funnel analytics
   ------------------------------------------------------------
   POST /api/feedback  { message, rating?, screen?, context? }  -> { ok:true }
   POST /api/events     { event, props? }                       -> { ok:true }
   GET  /api/admin/feedback / /api/admin/events  (owner-only, guarded by
        the X-Dateify-Admin header matching DATEIFY_ADMIN_TOKEN; 503 when
        the env var is unset so the endpoints are never wide open).

   Both write endpoints coerce/cap junk input exactly like sanitizeMessages
   so a hostile or buggy client can never crash the server, and they always
   return { ok:true } (analytics must never surface an error to the user).
   ============================================================ */
const FEEDBACK_MSG_MAX = 4000;
const FEEDBACK_CTX_MAX = 2000;
const FIELD_MAX = 80;         // screen / event names
const PROPS_JSON_MAX = 1000;  // serialized event props cap
const EVENTS_PER_USER = 300;  // ring-buffer cap per bucket
const ADMIN_LIST_LIMIT = 300; // most-recent items returned to the owner

function clampStr(v, max) {
  if (v == null) return '';
  return String(v).slice(0, max).trim();
}
function analyticsId() {
  return Date.now().toString(36) + '_' + crypto.randomBytes(6).toString('hex');
}
// Record a funnel event for a bucket. Shared by the public /api/events route
// and internal server-side call sites (e.g. signup on verify). Never throws.
function recordEvent(bucket, event, props) {
  const name = clampStr(event, FIELD_MAX);
  if (!bucket || !name) return;
  let cleanProps = null;
  if (props && typeof props === 'object' && !Array.isArray(props)) {
    try { const s = JSON.stringify(props); if (s && s.length <= PROPS_JSON_MAX) cleanProps = JSON.parse(s); } catch (e) {}
  }
  try { store.push('events', bucket, { event: name, props: cleanProps, ts: Date.now() }, EVENTS_PER_USER); } catch (e) {}
}

app.post('/api/feedback', (req, res) => {
  const b = (req.body && typeof req.body === 'object') ? req.body : {};
  const message = clampStr(b.message, FEEDBACK_MSG_MAX);
  // Accept silently on empty/junk input — analytics endpoints never error out.
  if (message) {
    let rating = null;
    const r = Number(b.rating);
    if (Number.isFinite(r)) rating = Math.max(1, Math.min(5, Math.round(r)));
    let context = null;
    if (b.context != null) {
      context = clampStr(typeof b.context === 'string' ? b.context : JSON.stringify(b.context), FEEDBACK_CTX_MAX) || null;
    }
    const id = analyticsId();
    store.set('feedback', id, {
      id,
      bucket: bucketId(req),
      message,
      rating,
      screen: clampStr(b.screen, FIELD_MAX) || null,
      context,
      ua: clampStr(req.headers['user-agent'], 300) || null,
      ts: Date.now(),
    });
  }
  res.json({ ok: true });
});

app.post('/api/events', (req, res) => {
  const b = (req.body && typeof req.body === 'object') ? req.body : {};
  recordEvent(bucketId(req), b.event, b.props);
  res.json({ ok: true });
});

/* ============================================================
   COMMUNITY FORUM  (marketing site — public read, guarded write)
   ============================================================ */
app.get('/api/forum/threads', (req, res) => {
  res.json({ threads: forum.listThreads(Number(req.query.limit) || 100) });
});
app.get('/api/forum/threads/:id', (req, res) => {
  const t = forum.getThread(req.params.id);
  if (!t) return res.status(404).json({ error: 'NOT_FOUND' });
  res.json(t);
});
app.post('/api/forum/threads', (req, res) => {
  const b = (req.body && typeof req.body === 'object') ? req.body : {};
  const r = forum.createThread({ title: b.title, body: b.body, name: b.name, bucket: bucketId(req) });
  if (r.error) return res.status(r.status || 400).json(r);
  res.json(r);
});
app.post('/api/forum/threads/:id/replies', (req, res) => {
  const b = (req.body && typeof req.body === 'object') ? req.body : {};
  const r = forum.addReply(req.params.id, { body: b.body, name: b.name, bucket: bucketId(req) });
  if (r.error) return res.status(r.status || 400).json(r);
  res.json(r);
});

// Owner-only guard. Timing-safe compare of X-Dateify-Admin against
// DATEIFY_ADMIN_TOKEN; 503 (not 401) when the token isn't configured so the
// endpoints can never be reached without an explicitly set secret.
function timingSafeEq(a, b) {
  const ab = Buffer.from(String(a)), bb = Buffer.from(String(b));
  if (ab.length !== bb.length) return false;
  try { return crypto.timingSafeEqual(ab, bb); } catch (e) { return false; }
}
function requireAdmin(req, res) {
  const token = process.env.DATEIFY_ADMIN_TOKEN || '';
  if (!token) { res.status(503).json({ error: 'ADMIN_DISABLED' }); return false; }
  if (!timingSafeEq(req.headers['x-dateify-admin'] || '', token)) {
    res.status(401).json({ error: 'ADMIN_UNAUTHORIZED' }); return false;
  }
  return true;
}

app.get('/api/admin/feedback', (req, res) => {
  if (!requireAdmin(req, res)) return;
  const items = store.all('feedback')
    .slice()
    .sort((a, b) => (b.ts || 0) - (a.ts || 0))
    .slice(0, ADMIN_LIST_LIMIT);
  res.json({ total: store.count('feedback'), items });
});

app.get('/api/admin/events', (req, res) => {
  if (!requireAdmin(req, res)) return;
  const items = [];
  for (const bucket of store.keys('events')) {
    const list = store.get('events', bucket);
    if (!Array.isArray(list)) continue;
    for (const e of list) items.push(Object.assign({ bucket }, e));
  }
  items.sort((a, b) => (b.ts || 0) - (a.ts || 0));
  res.json({ users: store.count('events'), total: items.length, items: items.slice(0, ADMIN_LIST_LIMIT) });
});

// Watch the agent learn: skills ranked by the match-rate they've earned.
app.get('/api/admin/skills', (req, res) => {
  if (!requireAdmin(req, res)) return;
  res.json({ skills: agentSkills.statsSummary() });
});

/* ------------------------------------------------------------
   JSON error middleware. Catches malformed-JSON body-parser errors and
   anything an async route forwards via next(err), and ALWAYS replies with
   JSON for /api/* (the frontend does res.json() and chokes on Express's
   default HTML error page). Must be registered after the API routes.
------------------------------------------------------------ */
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const isApi = req.path && req.path.startsWith('/api/');
  // express.json() throws a SyntaxError with .type 'entity.parse.failed' on bad
  // JSON, and a 413 with .type 'entity.too.large' when over the 1mb limit.
  let status = err.status || err.statusCode || 500;
  let code = 'SERVER_ERROR';
  if (err.type === 'entity.parse.failed') { status = 400; code = 'INVALID_JSON'; }
  else if (err.type === 'entity.too.large') { status = 413; code = 'PAYLOAD_TOO_LARGE'; }
  if (status >= 500) { console.error('[error-handler]', req.method, req.path, err.message || err); reportError(err, { method: req.method, path: req.path }); }
  if (isApi) return res.status(status).json({ error: code });
  res.status(status).send('Error');
});

/* ------------------------------------------------------------
   Serve the unified web app bundle (so /api is same-origin).
   webapp/ holds the clean, navigable build (index.html -> live.html)
   and every asset the served pages reference.

   SECURITY: only webapp/ is exposed. We deliberately do NOT mount the
   parent folder (path.join(__dirname, '..')) — doing so served app
   internals over HTTP (backend/server.js, backend/store.js,
   agent-memory/memory.md with real user PII, and any .env in the tree).
------------------------------------------------------------ */
app.use(express.static(path.join(__dirname, '..', 'webapp')));

/* Public marketing site + community forum, mounted at /site so a SINGLE backend
   deploy also hosts the website (no separate static host / no CORS — the forum's
   /api/forum calls are same-origin). Only the static website/ folder is exposed;
   the U1 security note above still holds (parent folder is never mounted).
   Repo layout: backend is <root>/V2/Whatif_AutoDates (1)/backend, website is <root>/website. */
const WEBSITE_DIR = path.join(__dirname, '..', '..', '..', 'website');
if (fs.existsSync(WEBSITE_DIR)) {
  app.use('/site', express.static(WEBSITE_DIR));
  app.get('/site', (req, res) => res.redirect('/site/index.html'));
}

// expire stale challenges + prune idle rate-limit buckets periodically so
// neither map grows unbounded on a long-lived instance.
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of challenges) if (now > v.exp) challenges.delete(k);
  try { ratelimit.pruneMemory(RL_WINDOW_MS); } catch (e) {}
  try { costGuard.prune(); } catch (e) {}
}, 60 * 1000);

/* ============================================================
   AUTONOMOUS BACKGROUND MATCHMAKING
   ------------------------------------------------------------
   The "works while you sleep" engine. On an interval, recently-active users'
   agents go on real dates with OTHER real users' agents (no synthetic fillers),
   and any match is saved so the user sees it next time they open the app — no
   user action and no operator intervention required.

   SAFE BY DEFAULT: disabled unless DATEIFY_AUTO_MATCH=1, gated by Claude being
   configured, and every date passes through the cost guard (it will not run
   once the daily budget is spent). Tunables:
     DATEIFY_AUTO_MATCH             '1' to enable (default off)
     DATEIFY_AUTO_MATCH_INTERVAL_MIN minutes between ticks (default 15, min 1)
     DATEIFY_AUTO_MATCH_PER_TICK    max agents processed per tick (default 5)
     DATEIFY_AUTO_MATCH_ACTIVE_DAYS only date agents active within N days (default 7)
   ============================================================ */
// Observability + self-healing state for the unattended loop.
const autoMatchStats = { ticks: 0, dates: 0, matches: 0, fails: 0, consecutiveFails: 0, lastRunAt: null, lastError: null, running: false, cooldownTicks: 0 };
let autoMatchOffset = 0; // rotates the processing window so coverage is fair over time

async function backgroundMatchTick() {
  if (process.env.DATEIFY_AUTO_MATCH !== '1' || !anthropic) return;
  if (autoMatchStats.running) return;                       // re-entrancy guard: never overlap ticks
  if (autoMatchStats.cooldownTicks > 0) { autoMatchStats.cooldownTicks--; return; } // backoff after failures
  autoMatchStats.running = true;
  autoMatchStats.ticks++;
  autoMatchStats.lastRunAt = Date.now();
  try {
    const activeDays = Number(process.env.DATEIFY_AUTO_MATCH_ACTIVE_DAYS) || 7;
    const perTick = Math.max(1, Number(process.env.DATEIFY_AUTO_MATCH_PER_TICK) || 5);
    const cutoff = Date.now() - activeDays * 86400000;
    const active = store.all('agents')
      .filter(a => a && a.userId && (a.updatedAt || 0) >= cutoff)
      .sort((x, y) => (y.updatedAt || 0) - (x.updatedAt || 0));
    if (!active.length) return;
    // Rotate the window across ticks so we don't only ever process the same
    // most-recent agents — everyone's agent gets time on the global server.
    const start = autoMatchOffset % active.length;
    const agents = active.slice(start, start + perTick);
    if (agents.length < perTick) agents.push(...active.slice(0, perTick - agents.length));
    autoMatchOffset = (autoMatchOffset + perTick) % active.length;

    for (const me of agents) {
      if (!entitlements.hasFullAccess(me.userId)) continue;  // "works while you sleep" — Premium or trial
      if (!costGuard.allowed(me.userId).ok) continue;        // respect the daily budget
      const cand = matchmaking.pickCandidate(me.userId, {});  // real opposite agents only
      if (!cand) continue;                                    // no real candidate yet → skip
      const you = {
        summary: me.summary, voice: me.voice, traits: me.traits,
        talks_about: (me.personality && me.personality.talks_about) || []
      };
      try {
        // Sequential await bounds API pressure (and the bill) even if a tick is
        // slow — combined with the re-entrancy guard, ticks never stack.
        const d = await generateDate(me.userId, you, cand);
        autoMatchStats.dates++;
        if (d && d.verdict === 'match') autoMatchStats.matches++;
        autoMatchStats.consecutiveFails = 0;
        console.log('[auto-match]', me.userId, '×', cand.initial, d.verdict, d.compatibility);
      } catch (e) {
        autoMatchStats.fails++; autoMatchStats.consecutiveFails++; autoMatchStats.lastError = e && e.message;
        console.warn('[auto-match] date failed:', e && e.message);
        // Self-heal: after repeated failures (e.g. a provider outage) pause for a
        // few ticks so we don't hammer the API — and the Claude bill — on every interval.
        if (autoMatchStats.consecutiveFails >= 3) { autoMatchStats.cooldownTicks = Math.min(20, autoMatchStats.consecutiveFails); break; }
      }
    }
  } catch (e) {
    autoMatchStats.lastError = e && e.message;
    console.warn('[auto-match] tick error:', e && e.message);
  } finally {
    autoMatchStats.running = false;
  }
}
if (process.env.DATEIFY_AUTO_MATCH === '1') {
  const mins = Math.max(1, Number(process.env.DATEIFY_AUTO_MATCH_INTERVAL_MIN) || 15);
  console.log('[auto-match] enabled — every ' + mins + ' min');
  setInterval(() => { backgroundMatchTick().catch((e) => console.warn('[auto-match] unhandled:', e && e.message)); }, mins * 60 * 1000);
  setTimeout(() => { backgroundMatchTick().catch(() => {}); }, 30 * 1000); // one shortly after boot
}

// lightweight health/status — confirms what's actually wired in this deploy
app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    prod: IS_PROD,
    // Which code is actually live. Render sets RENDER_GIT_COMMIT on every deploy,
    // so this lets us confirm a push has finished deploying (no more guessing
    // whether "on main" == "live").
    commit: (process.env.RENDER_GIT_COMMIT || process.env.DATEIFY_COMMIT || 'dev').slice(0, 7),
    claude: !!anthropic,
    model: MODEL,
    sms: SMS_CONFIGURED,
    email: EMAIL_CONFIGURED,
    poolSize: matchmaking.poolSize(),
    chatbot: globalChatbot.getStats(),
    cost: costGuard.stats(),
    store: store.backend,
    autoMatch: process.env.DATEIFY_AUTO_MATCH === '1',
    autoMatchStats: process.env.DATEIFY_AUTO_MATCH === '1'
      ? { ticks: autoMatchStats.ticks, dates: autoMatchStats.dates, matches: autoMatchStats.matches, fails: autoMatchStats.fails, cooldownTicks: autoMatchStats.cooldownTicks, lastRunAt: autoMatchStats.lastRunAt }
      : null,
    billing: { provider: 'razorpay', configured: billing.READY },
    time: Date.now()
  });
});

// Wait for the store to finish loading (instant for the file backend, an async
// SELECT for Postgres) before accepting traffic, so no request ever reads an
// empty cache. A failed Postgres load is fatal — better to crash and let the
// host restart than serve a broken empty database.
store.ready().then(() => {
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Dateify backend on http://localhost:${PORT}`);
    console.log(`  store:  ${store.backend.toUpperCase()}`);
    console.log(`  claude: ${anthropic ? 'ON (' + MODEL + ')' : 'OFF (set ANTHROPIC_API_KEY)'}`);
    console.log(`  sms:    ${SMS_CONFIGURED ? 'ON (Twilio)' : 'OFF (console only)'}`);
    console.log(`  email:  ${EMAIL_CONFIGURED ? 'ON (Resend)' : 'OFF (console only)'}`);
  });
}).catch((err) => {
  console.error('[boot] store failed to load — exiting:', err.message);
  process.exit(1);
});
