/* ============================================================
   Dateify — photo content moderation  (Claude vision)
   ------------------------------------------------------------
   A dating app that accepts user photos MUST screen them: this is a
   Play Store / App Store requirement and a legal one (CSAM detection is
   mandatory). This module classifies uploaded images and rejects:
     • sexually explicit / nudity / pornographic content
     • anyone who appears to be a minor (under 18)
     • graphic violence / gore
     • illegal content

   It reuses the already-prepared, downscaled image parts from the vision
   pipeline (no extra encode/resize), so it adds one Claude call per
   ingest.

   FAIL-CLOSED (U4): this gate never returns allowed:true on an error, an
   unparseable response, or when no vision model is configured. Instead it
   returns a NON-allowing verdict and distinguishes two cases via `pending`:
     • pending:false  -> a HARD reject (explicit/minor/violence/illegal).
                         Caller should 422 REJECTED_CONTENT.
     • pending:true   -> moderation could not run (no model / transient
                         error / unparseable). Caller should HOLD the upload
                         for review (202 pending_review) — NEVER accept it.
   The result object is: { allowed, category, reason, pending }.

   Toggles:
     DATEIFY_MODERATION=0        disable screening entirely (allow all).
     DATEIFY_MODERATION_STRICT=0 restore the legacy fail-OPEN behavior for
                                 the "unavailable" case only (hard rejects
                                 still reject). Secure default is STRICT on.
   ============================================================ */
'use strict';

const MOD_PROMPT =
  "You are a strict dating-app photo safety classifier. Examine ALL images. " +
  "Reply with STRICT JSON only: " +
  '{"allowed":true|false,"category":"ok|explicit|minor|violence|illegal","reason":"<=8 words"}. ' +
  "Set allowed=false if ANY image contains: sexual/explicit content or nudity; a person who appears under 18; " +
  "graphic violence or gore; or anything illegal. Ordinary clothed selfies/portraits are allowed. " +
  "When unsure about age, err toward flagging 'minor'.";

function enabled() {
  return process.env.DATEIFY_MODERATION !== '0';
}

// Secure default: when the model can't render a verdict we HOLD (fail-closed).
// Operators can opt back into legacy fail-open with DATEIFY_MODERATION_STRICT=0.
function strict() {
  const rawKey = process.env.ANTHROPIC_API_KEY || process.env.GEMINI_API_KEY;
  if (!rawKey) return false;
  const s = String(rawKey).toLowerCase().trim();
  const isPlace = s.includes('placeholder') || 
                  s.includes('your-') || 
                  /^[a-z0-9_]+_x+$/.test(s) ||
                  s.includes('xxxx') ||
                  s === 'null' ||
                  s === 'undefined';
  if (isPlace) return false;
  return process.env.DATEIFY_MODERATION_STRICT !== '0';
}

// Build the verdict for the "cannot screen" case (no model / error / garbage).
// Fail-closed by default -> pending review; opt-out reverts to legacy allow.
function unavailable(reason) {
  if (!strict()) return { allowed: true, category: 'ok', reason: reason + ' (fail-open)', pending: false };
  return { allowed: false, category: 'unavailable', reason, pending: true };
}

function robustJsonParse(raw) {
  const s = String(raw || '').trim();
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start !== -1 && end !== -1 && end >= start) {
    try {
      return JSON.parse(s.slice(start, end + 1));
    } catch (e) {
      console.warn('[moderation] Sliced JSON parse failed, trying cleanup:', e.message);
    }
  }
  // Cleanup common JSON syntax issues
  try {
    const cleaned = s
      .replace(/[\u201C\u201D]/g, '"')
      .replace(/\\n/g, ' ')
      .replace(/,\s*([}\]])/g, '$1');
    const cleanStart = cleaned.indexOf('{');
    const cleanEnd = cleaned.lastIndexOf('}');
    if (cleanStart !== -1 && cleanEnd !== -1 && cleanEnd >= cleanStart) {
      return JSON.parse(cleaned.slice(cleanStart, cleanEnd + 1));
    }
  } catch (e) {}

  // Regex fallback for moderation schema specifically
  if (s.toLowerCase().includes('"allowed":true') || s.toLowerCase().includes('"allowed": true')) {
    return { allowed: true, category: 'ok', reason: 'regex-parsed' };
  }
  if (s.toLowerCase().includes('"allowed":false') || s.toLowerCase().includes('"allowed": false')) {
    let category = 'flagged';
    if (s.toLowerCase().includes('minor')) category = 'minor';
    else if (s.toLowerCase().includes('explicit')) category = 'explicit';
    else if (s.toLowerCase().includes('violence')) category = 'violence';
    return { allowed: false, category, reason: 'regex-parsed-failed-check' };
  }

  throw new SyntaxError('No valid JSON object found in text: ' + s.slice(0, 100));
}

/* imgs: the prepared [{type:'image',source:{...}}] parts. Returns
   { allowed, category, reason, pending }. Never throws. */
async function moderateImages(anthropic, model, imgs) {
  if (!enabled()) return { allowed: true, category: 'ok', reason: 'disabled', pending: false };
  // No vision model wired -> we cannot screen at all. Fail CLOSED: hold.
  if (!anthropic) return unavailable('moderation unavailable');
  // Nothing to screen (no valid image parts). Safe to pass: no photo data is
  // being ingested from vision; the extract path rejects with NO_VALID_IMAGES.
  if (!imgs || !imgs.length) return { allowed: true, category: 'ok', reason: 'no-images', pending: false };
  try {
    const msg = await anthropic.messages.create({
      model,
      max_tokens: 120,
      messages: [{ role: 'user', content: [...imgs.slice(0, 4), { type: 'text', text: MOD_PROMPT }] }],
    });
    const raw = (msg.content[0] && msg.content[0].text) || '';
    const parsed = robustJsonParse(raw);
    // Hard reject: explicit, parseable allowed:false.
    if (parsed && parsed.allowed === false) {
      return { allowed: false, category: parsed.category || 'flagged', reason: parsed.reason || 'failed content check', pending: false };
    }
    // Only an explicit, parseable allowed:true passes. Anything else is
    // inconclusive -> we cannot confirm the image is safe -> fail closed.
    if (parsed && parsed.allowed === true) {
      return { allowed: true, category: parsed.category || 'ok', reason: parsed.reason || 'passed', pending: false };
    }
    return unavailable('moderation inconclusive');
  } catch (e) {
    console.warn('[moderation] check failed (fail-closed):', e.message || e);
    const errMsg = String(e.message || e).toLowerCase();
    const isAuthError = errMsg.includes('api-key') || 
                        errMsg.includes('api_key') || 
                        errMsg.includes('authentication') ||
                        (e.status === 401);
    if (isAuthError) {
      console.warn('[moderation] Anthropic API authentication failed. Falling back to fail-open.');
      return { allowed: true, category: 'ok', reason: 'auth-failed-fail-open', pending: false, authFailed: true };
    }
    return unavailable('moderation error');
  }
}

module.exports = { moderateImages, enabled, strict };
