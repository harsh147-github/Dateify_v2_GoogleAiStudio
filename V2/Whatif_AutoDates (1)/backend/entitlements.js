/* ============================================================
   Dateify — entitlements & plans  (provider-agnostic)
   ------------------------------------------------------------
   The single source of truth for "what is this user allowed to do".
   Billing providers (Razorpay today, Stripe/Play later) only ever
   WRITE subscription state here via setSubscription(); the rest of the
   app READS isPremium()/planFor()/canStartDate() and never talks to a
   payment SDK directly. Swap or add a provider without touching feature
   gates.

   Persisted through the existing store (file or Postgres), namespaces:
     • billing    : uid -> { provider, subscriptionId, status, plan,
                             currentPeriodEnd, updatedAt }
     • usageDates : uid -> { day:'YYYY-MM-DD', count }   (free daily quota)

   Entitlement is keyed by the authenticated userId. Anonymous/device
   buckets always resolve to the free plan (you must have an account to
   pay), which is exactly what we want.
   ============================================================ */
'use strict';

const store = require('./store');

const PLANS = {
  free: {
    id: 'free', name: 'Free', price: 0, currency: 'INR',
    dailyDates: 1, autoMatch: false, seeWhoLikedYou: false, priorityMatching: false,
  },
  premium: {
    id: 'premium', name: 'Premium', price: 249, currency: 'INR', interval: 'month',
    dailyDates: Infinity, autoMatch: true, seeWhoLikedYou: true, priorityMatching: true,
  },
};

/* Psychology-based premium ladder (research facet 03):
   • a low-commitment WEEKLY entry (halves the "is it worth it" friction),
   • a MONTHLY anchor framed per-day (₹8/day reads far cheaper than ₹249),
   • an ANNUAL "best value" that retains ~5× better than monthly.
   Each carries an `anchor` (crossed-out reference) + `save` framing. Prices are
   tuned for the India launch market (down from a flat ₹299/mo). The paywall
   renders this ladder; billing maps the chosen id → provider plan.
   All grant the SAME premium feature set — only the commitment/price differs. */
const CURRENCY = 'INR';
const PREMIUM_PLANS = [
  { id: 'weekly',  label: 'Weekly',  price: 99,   interval: 'week',  perDay: 14, tagline: 'dip a toe in' },
  { id: 'monthly', label: 'Monthly', price: 249,  interval: 'month', perDay: 8,  anchor: 399, badge: 'POPULAR', tagline: 'most people start here' },
  { id: 'annual',  label: 'Yearly',  price: 1499, interval: 'year',  perDay: 4,  anchor: 2988, save: 50, badge: 'BEST VALUE', tagline: 'commit to finding someone' },
];
function premiumPlan(id) { return PREMIUM_PLANS.find((p) => p.id === id) || PREMIUM_PLANS[1]; }

const NS = 'billing';
const USAGE_NS = 'usageDates';
const TRIAL_NS = 'trials';
// New users get the FULL premium experience free for this many days (Hinge-style
// trust-building) before dropping to the free tier. Tune via env.
function trialDays() { const n = Number(process.env.DATEIFY_TRIAL_DAYS); return Number.isFinite(n) ? n : 3; }
// Keep premium live for a short grace window past the paid period so a slightly
// late renewal webhook never locks a paying user out mid-session.
const GRACE_MS = 2 * 86400000;

const ACTIVE_STATES = new Set(['active', 'charged', 'authenticated', 'resumed']);

function todayKey() {
  // Local server day is fine for a soft daily quota; UTC also acceptable.
  return new Date().toISOString().slice(0, 10);
}

function getSub(uid) { return (uid && store.get(NS, uid)) || null; }

function isPremium(uid) {
  const s = getSub(uid);
  if (!s) return false;
  if (!ACTIVE_STATES.has(s.status)) return false;
  if (s.currentPeriodEnd && Date.now() > s.currentPeriodEnd + GRACE_MS) return false;
  return true;
}

/* ---------- free trial (full access for the first N days) ---------- */
// Lazily begin the trial the first time a user actively uses a gated feature.
// Only called from the date gate (active use), never from hot read paths.
function ensureTrial(uid) {
  if (!uid) return null;
  let rec = store.get(TRIAL_NS, uid);
  if (!rec) { rec = { startedAt: Date.now() }; store.set(TRIAL_NS, uid, rec); }
  return rec;
}
// READ-ONLY: true while inside the trial window. Never creates a record, so it's
// safe to call from cost-guard / background scans without starting trials.
function trialActive(uid) {
  const rec = uid && store.get(TRIAL_NS, uid);
  if (!rec || !rec.startedAt) return false;
  return Date.now() < rec.startedAt + trialDays() * 86400000;
}
function trialDaysLeft(uid) {
  const rec = uid && store.get(TRIAL_NS, uid);
  if (!rec || !rec.startedAt) return trialDays();
  return Math.max(0, Math.ceil((rec.startedAt + trialDays() * 86400000 - Date.now()) / 86400000));
}
// Premium OR an active trial both grant the full experience.
function hasFullAccess(uid) { return isPremium(uid) || trialActive(uid); }
function accessLabel(uid) { return isPremium(uid) ? 'premium' : (trialActive(uid) ? 'trial' : 'free'); }

function planFor(uid) { return hasFullAccess(uid) ? PLANS.premium : PLANS.free; }

// Providers call this (and only this) to change a user's billing state.
function setSubscription(uid, patch) {
  if (!uid) return null;
  const cur = getSub(uid) || {};
  const next = Object.assign({}, cur, patch, { updatedAt: Date.now() });
  store.set(NS, uid, next);
  return next;
}

/* ---------- free-tier daily date quota ---------- */
function dateCount(uid) {
  const rec = store.get(USAGE_NS, uid);
  return (rec && rec.day === todayKey()) ? (rec.count || 0) : 0;
}
// READ-SAFE gate check. Never mutates state: it does NOT start a trial, so it
// is safe to call from /api/billing/status and other hot read paths. The trial
// begins only on active use — the date handler calls ensureTrial(uid) before
// this check, never a passive status read.
function canStartDate(uid) {
  const plan = planFor(uid);
  if (plan.dailyDates === Infinity) {
    return { ok: true, plan: accessLabel(uid), remaining: Infinity, trialDaysLeft: trialActive(uid) ? trialDaysLeft(uid) : undefined };
  }
  const used = dateCount(uid);
  const remaining = Math.max(0, plan.dailyDates - used);
  return { ok: remaining > 0, plan: 'free', remaining, limit: plan.dailyDates };
}
function recordDate(uid) {
  if (!uid) return;
  if (planFor(uid).dailyDates === Infinity) return; // don't bother counting unlimited
  const rec = store.get(USAGE_NS, uid);
  if (!rec || rec.day !== todayKey()) store.set(USAGE_NS, uid, { day: todayKey(), count: 1 });
  else store.set(USAGE_NS, uid, { day: rec.day, count: (rec.count || 0) + 1 });
}

/* ---------- public status (used by /api/billing/status + health) ---------- */
function status(uid) {
  const plan = planFor(uid);
  const cs = canStartDate(uid);
  const s = getSub(uid);
  const label = accessLabel(uid);
  return {
    plan: label,
    premium: isPremium(uid),
    trial: label === 'trial' ? { active: true, daysLeft: trialDaysLeft(uid) } : { active: false },
    features: {
      dailyDates: plan.dailyDates === Infinity ? 'unlimited' : plan.dailyDates,
      autoMatch: plan.autoMatch,
      seeWhoLikedYou: plan.seeWhoLikedYou,
      priorityMatching: plan.priorityMatching,
    },
    datesRemainingToday: cs.remaining === Infinity ? 'unlimited' : cs.remaining,
    subscription: s ? { status: s.status, provider: s.provider, currentPeriodEnd: s.currentPeriodEnd || null } : null,
    // The full psychology-based ladder so the paywall can render weekly/monthly/
    // annual with anchors, per-day framing and badges — not a single price.
    upgrade: {
      currency: CURRENCY,
      trialDays: trialDays(),
      plans: PREMIUM_PLANS,
      // Back-compat: the previous single-price shape some callers may still read.
      plan: 'premium', price: PLANS.premium.price, interval: PLANS.premium.interval,
    },
  };
}

module.exports = {
  PLANS, PREMIUM_PLANS, premiumPlan, getSub, isPremium, planFor, setSubscription,
  canStartDate, recordDate, dateCount, status,
  ensureTrial, trialActive, trialDaysLeft, hasFullAccess, accessLabel,
};
