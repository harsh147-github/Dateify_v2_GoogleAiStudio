/* ============================================================
   Dateify — billing  (Razorpay subscriptions)
   ------------------------------------------------------------
   Implements the money loop for the Premium plan (weekly/monthly/annual):
     create subscription  ->  hosted/Checkout payment  ->  webhook
     (signature-verified)  ->  entitlements.setSubscription().

   Access is granted on WEBHOOK-CONFIRMED state, never on "checkout
   returned ok" alone — that is the documented Stripe/Razorpay best
   practice and prevents granting Premium to an unpaid user.

   Env-gated exactly like the Twilio/Resend integrations: when the keys
   are absent the module reports unconfigured and the routes 503 cleanly
   instead of crashing boot. The Razorpay SDK is lazy-required so a
   missing optional dependency never breaks startup.

   Required env (set in host dashboard / .env):
     RAZORPAY_KEY_ID          rzp_live_xxx / rzp_test_xxx
     RAZORPAY_KEY_SECRET      the matching secret
     RAZORPAY_WEBHOOK_SECRET  the secret you set on the webhook in dashboard
     RAZORPAY_PLAN_ID         plan_xxx for the ₹299/mo plan (create in dashboard)
   ============================================================ */
'use strict';

const crypto = require('crypto');
const entitlements = require('./entitlements');

const getRealEnv = (key) => {
  const val = process.env[key];
  if (!val) return '';
  const s = String(val).toLowerCase().trim();
  const isPlace = s.includes('placeholder') || 
                  s.includes('your-') || 
                  /^[a-z0-9_]+_x+$/.test(s) ||
                  s.startsWith('acxx') || 
                  s.includes('xxxx') ||
                  s === 'null' ||
                  s === 'undefined';
  return isPlace ? '' : val;
};

const KEY_ID = getRealEnv('RAZORPAY_KEY_ID');
const KEY_SECRET = getRealEnv('RAZORPAY_KEY_SECRET');
const WEBHOOK_SECRET = getRealEnv('RAZORPAY_WEBHOOK_SECRET');
const PLAN_ID = getRealEnv('RAZORPAY_PLAN_ID');
// Total monthly cycles before the subscription naturally ends (Razorpay
// requires a count; 120 = 10 years ≈ "until cancelled").
const TOTAL_CYCLES = Number(process.env.RAZORPAY_TOTAL_CYCLES) || 120;

const CONFIGURED = !!(KEY_ID && KEY_SECRET);
const READY = CONFIGURED && !!PLAN_ID; // can actually create subscriptions

let rzp = null;
function client() {
  if (rzp) return rzp;
  const Razorpay = require('razorpay');
  rzp = new Razorpay({ key_id: KEY_ID, key_secret: KEY_SECRET });
  return rzp;
}

/* Create a subscription for an authenticated user and return what the
   frontend needs to open Razorpay Checkout (or the hosted short_url). */
async function createSubscription(uid, opts = {}) {
  if (!READY) { const e = new Error('BILLING_NOT_CONFIGURED'); e.code = 'BILLING_NOT_CONFIGURED'; throw e; }
  const sub = await client().subscriptions.create({
    plan_id: PLAN_ID,
    total_count: TOTAL_CYCLES,
    customer_notify: 1,
    notes: { uid: String(uid), email: opts.email || '', identifier: opts.identifier || '' },
  });
  // Record the pending subscription so the webhook can map back to this user
  // even before activation, and so /status reflects "pending".
  entitlements.setSubscription(uid, {
    provider: 'razorpay', subscriptionId: sub.id, status: 'created', plan: 'premium',
  });
  return {
    subscriptionId: sub.id,
    keyId: KEY_ID,
    shortUrl: sub.short_url || null,
    status: sub.status,
    plan: 'premium',
    price: entitlements.PLANS.premium.price,
    currency: entitlements.PLANS.premium.currency,
  };
}

async function cancelSubscription(uid, { atCycleEnd = true } = {}) {
  if (!CONFIGURED) { const e = new Error('BILLING_NOT_CONFIGURED'); e.code = 'BILLING_NOT_CONFIGURED'; throw e; }
  const s = entitlements.getSub(uid);
  if (!s || !s.subscriptionId) { const e = new Error('NO_SUBSCRIPTION'); e.code = 'NO_SUBSCRIPTION'; throw e; }
  const out = await client().subscriptions.cancel(s.subscriptionId, atCycleEnd);
  // Reflect intent immediately; the webhook will confirm the final state.
  entitlements.setSubscription(uid, { cancelRequestedAt: Date.now(), status: out && out.status === 'cancelled' ? 'cancelled' : s.status });
  return { status: (out && out.status) || 'cancel_requested', atCycleEnd };
}

/* Constant-time verification of the Razorpay webhook signature over the
   RAW request body. Returns false (never throws) on any mismatch. */
function verifyWebhook(rawBody, signature) {
  if (!WEBHOOK_SECRET || !rawBody || !signature) return false;
  try {
    const expected = crypto.createHmac('sha256', WEBHOOK_SECRET).update(rawBody).digest('hex');
    const a = Buffer.from(expected, 'utf8');
    const b = Buffer.from(String(signature), 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch (_) { return false; }
}

/* Translate a verified Razorpay subscription event into an entitlement
   change. Returns {handled, uid, status} for logging. */
function applyEvent(event) {
  const ev = event && event.event;
  const sub = event && event.payload && event.payload.subscription && event.payload.subscription.entity;
  if (!ev || !sub) return { handled: false, reason: 'no subscription entity' };
  const uid = sub.notes && sub.notes.uid;
  if (!uid) return { handled: false, reason: 'no uid in notes' };

  // current_end (period end) is unix seconds; fall back to charge_at.
  const periodEnd = sub.current_end ? sub.current_end * 1000
    : (sub.charge_at ? sub.charge_at * 1000 : null);

  switch (ev) {
    case 'subscription.authenticated':
    case 'subscription.activated':
    case 'subscription.charged':
    case 'subscription.resumed':
      entitlements.setSubscription(uid, {
        provider: 'razorpay', subscriptionId: sub.id, status: 'active', plan: 'premium', currentPeriodEnd: periodEnd,
      });
      return { handled: true, uid, status: 'active', event: ev };

    case 'subscription.pending':
    case 'subscription.halted':
      // Payment retries failing — keep premium until grace lapses, but flag it.
      entitlements.setSubscription(uid, { provider: 'razorpay', subscriptionId: sub.id, status: 'halted', currentPeriodEnd: periodEnd });
      return { handled: true, uid, status: 'halted', event: ev };

    case 'subscription.cancelled':
    case 'subscription.completed':
    case 'subscription.expired':
      entitlements.setSubscription(uid, {
        provider: 'razorpay', subscriptionId: sub.id, status: 'cancelled', plan: 'free', currentPeriodEnd: periodEnd,
      });
      return { handled: true, uid, status: 'cancelled', event: ev };

    default:
      return { handled: false, reason: 'unhandled ' + ev };
  }
}

module.exports = {
  CONFIGURED, READY, PLAN_ID,
  createSubscription, cancelSubscription, verifyWebhook, applyEvent,
};
