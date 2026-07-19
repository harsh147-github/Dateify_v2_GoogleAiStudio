/* ============================================================
   Dateify — cost / abuse guard  (plan-aware, self-adapting)
   ------------------------------------------------------------
   Every Claude call costs real money. For an unattended ("launch and
   forget") deployment this is the safety valve: a per-user daily cap and
   a global daily budget. When either is hit, the caller GRACEFULLY falls
   back to the deterministic stub/mock (the user still gets a response —
   you just stop paying for more model calls until the day rolls over).

   SELF-ADAPTING: the per-user cap is derived from the user's PLAN. Paying
   (Premium) users' agents automatically get a much larger daily token
   budget than free users — so capacity scales with revenue, and a free
   user can never burn your bill. The global cap is the final backstop and
   can itself grow with your paying base (see globalMax()).

   Counters are persisted in the store keyed by day, so they survive
   restarts and are shared across the process. Tune via env:
     DATEIFY_FREE_DAILY_LLM     free per-user cap    (default 40,  0 = unlimited)
     DATEIFY_PREMIUM_DAILY_LLM  premium per-user cap (default 600, 0 = unlimited)
     DATEIFY_GLOBAL_DAILY_LLM   global cap/day       (default 8000,0 = unlimited)
     DATEIFY_GLOBAL_PER_PREMIUM extra global budget granted per active
                                premium subscriber   (default 400, 0 = off)
     DATEIFY_USER_DAILY_LLM     legacy flat override for BOTH tiers (optional)
   ============================================================ */
'use strict';

const store = require('./store');
const entitlements = require('./entitlements');
const NS = 'usage';

function numEnv(name, dflt) { const n = Number(process.env[name]); return Number.isFinite(n) ? n : dflt; }

function freeMax()    { return numEnv('DATEIFY_FREE_DAILY_LLM', 40); }
function premiumMax() { return numEnv('DATEIFY_PREMIUM_DAILY_LLM', 600); }

// Per-bucket cap, chosen by plan. A legacy flat override still wins if set, so
// existing deploys behave exactly as before until they opt into tiers.
function userMaxFor(bucket) {
  const legacy = Number(process.env.DATEIFY_USER_DAILY_LLM);
  if (Number.isFinite(legacy)) return legacy;
  // Premium AND trial users get the larger budget (trial = full experience).
  return (bucket && entitlements.hasFullAccess(bucket)) ? premiumMax() : freeMax();
}

// Global daily backstop that GROWS with your paying base: base budget plus a
// per-premium-subscriber allowance, so popularity (more paying users) lifts the
// ceiling automatically instead of throttling everyone at a fixed number.
function globalMax() {
  const base = numEnv('DATEIFY_GLOBAL_DAILY_LLM', 8000);
  if (base === 0) return 0; // explicit unlimited
  const perPremium = numEnv('DATEIFY_GLOBAL_PER_PREMIUM', 400);
  if (perPremium <= 0) return base;
  // Count active premium subscribers (billing namespace is keyed by userId) and
  // lift the global ceiling by their allowance — popularity raises the budget.
  let premiumCount = 0;
  try { for (const key of store.keys('billing')) { if (entitlements.isPremium(key)) premiumCount++; } } catch (_) {}
  return base + premiumCount * perPremium;
}

function dayKey() { return new Date().toISOString().slice(0, 10); }
const uKey = (b, d) => b + '|' + d;
const gKey = (d) => 'GLOBAL|' + d;

/* Can this bucket make a paid call right now? Does NOT consume budget. */
function allowed(bucket) {
  const day = dayKey();
  const um = userMaxFor(bucket), gm = globalMax();
  const u = store.get(NS, uKey(bucket, day)) || 0;
  const g = store.get(NS, gKey(day)) || 0;
  if (gm > 0 && g >= gm) return { ok: false, scope: 'global' };
  if (um > 0 && u >= um) return { ok: false, scope: 'user' };
  return { ok: true };
}

/* Record one paid call against the bucket + the global pool. */
function tick(bucket) {
  const day = dayKey();
  store.set(NS, uKey(bucket, day), (store.get(NS, uKey(bucket, day)) || 0) + 1);
  store.set(NS, gKey(day), (store.get(NS, gKey(day)) || 0) + 1);
}

/* Convenience: check + consume in one step. Returns true if the call may
   proceed (and has been counted), false if the caller should use the stub. */
function take(bucket) {
  const a = allowed(bucket);
  if (!a.ok) return false;
  tick(bucket);
  return true;
}

function stats() {
  const day = dayKey();
  return {
    day,
    globalToday: store.get(NS, gKey(day)) || 0,
    freeMax: freeMax(),
    premiumMax: premiumMax(),
    globalMax: globalMax(),
  };
}

/* Drop counters older than 2 days so the namespace can't grow unbounded. */
function prune() {
  const keep = new Set([dayKey()]);
  const y = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  keep.add(y);
  for (const k of store.keys(NS)) {
    const day = k.split('|').pop();
    if (!keep.has(day)) store.del(NS, k);
  }
}

module.exports = { allowed, tick, take, stats, prune, userMaxFor, globalMax };
