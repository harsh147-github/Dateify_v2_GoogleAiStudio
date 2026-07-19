/* ============================================================
   Dateify — age verification (18+)
   ------------------------------------------------------------
   A dating app must do more than a self-declared "I am 18" checkbox —
   UK Ofcom / EU DSA expect "highly effective age assurance". This module
   provides a FUNCTIONAL baseline today plus a hook for a stronger vendor:

     • method 'estimate' (built-in, default): Claude-vision FACIAL AGE
       ESTIMATION on a live selfie — an Ofcom-listed acceptable method.
       Clearly 18+  -> verified.  Clearly under / uncertain -> rejected
       (fail-closed: when unsure we do NOT pass them).
     • method 'vendor' (optional): plug Veriff/Shufti/Stripe Identity by
       setting AGE_VERIFY_PROVIDER + keys; this module records the result
       the same way so the rest of the app is provider-agnostic.

   Status is persisted in the `ageverify` namespace, keyed by userId:
     { status:'unverified'|'verified'|'rejected', method, estAge, at }

   Gate: when DATEIFY_AGE_REQUIRED=1, the app requires status 'verified'
   before age-restricted actions. Off by default so the in-app 18+ gate +
   photo moderation remain the baseline until you switch this on.
   ============================================================ */
'use strict';

const store = require('./store');
const NS = 'ageverify';

function required() { return process.env.DATEIFY_AGE_REQUIRED === '1'; }
function getStatus(uid) { return (uid && store.get(NS, uid)) || { status: 'unverified' }; }
function isVerified(uid) { return getStatus(uid).status === 'verified'; }
function setStatus(uid, patch) {
  if (!uid) return null;
  const next = Object.assign({}, getStatus(uid), patch, { at: Date.now() });
  store.set(NS, uid, next);
  return next;
}

const AGE_PROMPT =
  "You are an age-assurance classifier for an 18+ dating app. Look at the selfie and estimate the person's age. " +
  "Reply STRICT JSON only: {\"estAge\":N,\"is18Plus\":true|false,\"confident\":true|false,\"reason\":\"<=8 words\"}. " +
  "Set is18Plus=true ONLY if you are confident the person is clearly an adult (looks ~21+ to be safe). " +
  "If they look like a minor, borderline, or you cannot tell (no clear face), set is18Plus=false and confident=false.";

/* Estimate from already-prepared vision image parts. Never throws; on model
   error returns a non-passing, low-confidence result (fail-closed). */
async function estimateFromImages(anthropic, model, imgs) {
  if (!anthropic || !imgs || !imgs.length) return { is18Plus: false, confident: false, estAge: null, reason: 'no model/image' };
  try {
    const msg = await anthropic.messages.create({
      model,
      max_tokens: 100,
      messages: [{ role: 'user', content: [imgs[0], { type: 'text', text: AGE_PROMPT }] }],
    });
    const raw = (msg.content[0] && msg.content[0].text) || '';
    const parsed = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1));
    return {
      is18Plus: parsed.is18Plus === true && parsed.confident === true,
      confident: parsed.confident === true,
      estAge: Number(parsed.estAge) || null,
      reason: parsed.reason || '',
    };
  } catch (e) {
    return { is18Plus: false, confident: false, estAge: null, reason: 'estimate-error' };
  }
}

/* Record a verification attempt result on the user. */
function recordResult(uid, result) {
  if (result && result.is18Plus) return setStatus(uid, { status: 'verified', method: 'estimate', estAge: result.estAge });
  return setStatus(uid, { status: 'rejected', method: 'estimate', estAge: result && result.estAge, reason: result && result.reason });
}

module.exports = { required, getStatus, isVerified, setStatus, estimateFromImages, recordResult };
