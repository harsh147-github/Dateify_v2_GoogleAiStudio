/* ============================================================
   Dateify — rate limiting  (Redis-backed, with in-memory fallback)
   ------------------------------------------------------------
   The default in-memory limiter only protects a SINGLE instance — the
   moment you run more than one (horizontal scale / autoscaling), each
   instance counts separately and the real limit becomes N× too loose.

   Set REDIS_URL to share one sliding-window counter across ALL instances
   (and `npm i ioredis` once). Without it, behaviour is identical to before
   — a per-process in-memory window — so this is a zero-risk drop-in.

   Usage in server.js:
     const ratelimit = require('./ratelimit');
     app.use(ratelimit.middleware({ windowMs, max }));
   ============================================================ */
'use strict';

const REDIS_URL = process.env.REDIS_URL || '';
let redis = null;
let redisReady = false;

if (REDIS_URL) {
  try {
    const IORedis = require('ioredis');
    redis = new IORedis(REDIS_URL, { maxRetriesPerRequest: 2, lazyConnect: false, enableOfflineQueue: false });
    redis.on('ready', () => { redisReady = true; console.log('[ratelimit] Redis connected — limits are shared across instances'); });
    redis.on('error', (e) => { redisReady = false; /* fall back to memory until it recovers */ });
  } catch (e) {
    console.warn('[ratelimit] REDIS_URL set but ioredis not installed — run `npm i ioredis`. Falling back to in-memory.');
    redis = null;
  }
}

/* ---- in-memory fallback (per instance) ---- */
const memHits = new Map(); // key -> number[] timestamps

function memAllowed(key, windowMs, max) {
  const now = Date.now();
  const arr = (memHits.get(key) || []).filter((t) => now - t < windowMs);
  if (arr.length >= max) return false;
  arr.push(now);
  memHits.set(key, arr);
  return true;
}

function pruneMemory(windowMs) {
  const now = Date.now();
  for (const [k, arr] of memHits) {
    const live = arr.filter((t) => now - t < windowMs);
    if (live.length) memHits.set(k, live); else memHits.delete(k);
  }
}

/* ---- Redis sliding window (shared) ----
   INCR a per-window bucket key and let it expire; simple, atomic, and good
   enough for abuse protection. On any Redis hiccup we fail OPEN to memory so
   a cache blip never takes the API down. */
async function redisAllowed(key, windowMs, max) {
  if (!redis || !redisReady) return memAllowed(key, windowMs, max);
  try {
    const bucket = Math.floor(Date.now() / windowMs);
    const rk = 'rl:' + key + ':' + bucket;
    const n = await redis.incr(rk);
    if (n === 1) await redis.pexpire(rk, windowMs);
    return n <= max;
  } catch (e) {
    return memAllowed(key, windowMs, max); // fail-open to local window
  }
}

function middleware({ windowMs = 60000, max = 120, keyFn } = {}) {
  return function rateLimit(req, res, next) {
    if (!req.path.startsWith('/api/')) return next();
    const key = (keyFn ? keyFn(req) : (req.ip || req.connection.remoteAddress || 'unknown'));
    const decide = redis ? redisAllowed(key, windowMs, max) : Promise.resolve(memAllowed(key, windowMs, max));
    decide.then((ok) => {
      if (ok) return next();
      res.header('Retry-After', String(Math.ceil(windowMs / 1000)));
      res.status(429).json({ error: 'RATE_LIMITED' });
    }).catch(() => next()); // never block on limiter failure
  };
}

module.exports = { middleware, pruneMemory, get backend() { return redis ? 'redis' : 'memory'; } };
