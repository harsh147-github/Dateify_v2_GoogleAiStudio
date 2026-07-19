/* ============================================================
   Dateify — critical-path tests (node:test, no deps)
   ------------------------------------------------------------
   Covers the money + safety logic that must NEVER silently break:
   entitlements/paywall, plan-aware cost guard, Razorpay webhook
   signature + event mapping, and age-verification state.

   Run: npm test   (also runs in CI before any deploy)
   ============================================================ */
'use strict';

// Isolate persistence to a temp dir + set the webhook secret BEFORE requiring
// the modules (billing reads it at load time).
const os = require('os');
const path = require('path');
const crypto = require('crypto');
process.env.DATEIFY_DATA_DIR = path.join(os.tmpdir(), 'dateify-test-' + process.pid);
process.env.RAZORPAY_WEBHOOK_SECRET = 'whsec_test_123';
delete process.env.DATEIFY_USER_DAILY_LLM;   // ensure plan-aware caps (no legacy flat override)

const test = require('node:test');
const assert = require('node:assert');

const entitlements = require('../entitlements');
const costGuard = require('../cost-guard');
const billing = require('../billing');
const ageVerify = require('../age-verify');
const moderation = require('../moderation');

test('new user: 3-day full-access trial, then free 1/day paywall', () => {
  const store = require('../store');
  const uid = 'u_free_' + Date.now();
  assert.equal(entitlements.isPremium(uid), false);
  // A brand-new user has NOT started a trial just by existing or reading status:
  // the trial begins only on active use, never from a passive read path.
  assert.equal(entitlements.status(uid).plan, 'free');
  assert.equal(entitlements.status(uid).trial.active, false);
  assert.equal(entitlements.canStartDate(uid).plan, 'free');
  // Starting a real date is that active use — begin the trial (as the date
  // handler does), after which the user gets the full (unlimited) experience.
  entitlements.ensureTrial(uid);
  let gate = entitlements.canStartDate(uid);
  assert.equal(gate.ok, true);
  assert.equal(gate.plan, 'trial');
  assert.equal(gate.remaining, Infinity);
  assert.equal(entitlements.status(uid).trial.active, true);
  // Simulate the trial having started long ago -> expired.
  store.set('trials', uid, { startedAt: Date.now() - 10 * 86400000 });
  assert.equal(entitlements.trialActive(uid), false);
  // Now on the free tier: exactly 1 date/day, then the paywall.
  gate = entitlements.canStartDate(uid);
  assert.equal(gate.plan, 'free');
  assert.equal(gate.remaining, 1);
  entitlements.recordDate(uid);
  gate = entitlements.canStartDate(uid);
  assert.equal(gate.ok, false, 'second date same day after trial must be blocked');
  assert.equal(gate.remaining, 0);
});

test('premium plan: unlimited dates + premium features', () => {
  const uid = 'u_prem_' + Date.now();
  entitlements.setSubscription(uid, { status: 'active', plan: 'premium', provider: 'razorpay' });
  assert.equal(entitlements.isPremium(uid), true);
  const st = entitlements.status(uid);
  assert.equal(st.premium, true);
  assert.equal(st.features.autoMatch, true);
  assert.equal(st.features.seeWhoLikedYou, true);
  // record many dates — still allowed (unlimited)
  for (let i = 0; i < 5; i++) entitlements.recordDate(uid);
  assert.equal(entitlements.canStartDate(uid).ok, true);
});

test('expired premium falls back to free after grace', () => {
  const uid = 'u_exp_' + Date.now();
  entitlements.setSubscription(uid, { status: 'active', plan: 'premium', currentPeriodEnd: Date.now() - 5 * 86400000 });
  assert.equal(entitlements.isPremium(uid), false, 'period ended > grace ago -> not premium');
});

test('cost guard is plan-aware (premium gets more tokens)', () => {
  const free = 'u_cgf_' + Date.now();
  const prem = 'u_cgp_' + Date.now();
  entitlements.setSubscription(prem, { status: 'active', plan: 'premium' });
  assert.equal(costGuard.userMaxFor(free), 40);
  assert.equal(costGuard.userMaxFor(prem), 600);
  assert.ok(costGuard.globalMax() >= 8000);
});

test('billing: webhook signature verification', () => {
  const body = Buffer.from(JSON.stringify({ event: 'subscription.charged' }));
  const goodSig = crypto.createHmac('sha256', 'whsec_test_123').update(body).digest('hex');
  assert.equal(billing.verifyWebhook(body, goodSig), true, 'valid signature must pass');
  assert.equal(billing.verifyWebhook(body, 'deadbeef'), false, 'bad signature must fail');
  assert.equal(billing.verifyWebhook(body, ''), false, 'empty signature must fail');
});

test('billing: events map to entitlement (activate -> premium, cancel -> free)', () => {
  const uid = 'u_wh_' + Date.now();
  const mk = (event) => ({ event, payload: { subscription: { entity: { id: 'sub_x', notes: { uid }, current_end: Math.floor(Date.now() / 1000) + 30 * 86400 } } } });
  let r = billing.applyEvent(mk('subscription.activated'));
  assert.equal(r.handled, true);
  assert.equal(entitlements.isPremium(uid), true, 'activated -> premium');
  r = billing.applyEvent(mk('subscription.cancelled'));
  assert.equal(r.handled, true);
  assert.equal(entitlements.isPremium(uid), false, 'cancelled -> not premium');
});

test('billing: webhook with no uid in notes is ignored safely', () => {
  const r = billing.applyEvent({ event: 'subscription.charged', payload: { subscription: { entity: { id: 's', notes: {} } } } });
  assert.equal(r.handled, false);
});

test('age verification: state transitions', () => {
  const uid = 'u_age_' + Date.now();
  assert.equal(ageVerify.isVerified(uid), false);
  ageVerify.recordResult(uid, { is18Plus: true, estAge: 27 });
  assert.equal(ageVerify.isVerified(uid), true);
  ageVerify.recordResult(uid, { is18Plus: false, estAge: 15, reason: 'looks underage' });
  assert.equal(ageVerify.isVerified(uid), false, 'a failing check must revoke verified state');
});

test('moderation + age modules expose expected toggles', () => {
  assert.equal(typeof moderation.enabled(), 'boolean');
  assert.equal(typeof ageVerify.required(), 'boolean');
});
