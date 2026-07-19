/* ============================================================
   Dateify — Face verification (anti-catfishing)
   ------------------------------------------------------------
   The Hinge/Bumble "photo verification" pattern: the user records a
   short VIDEO SELFIE, and we check two things before trusting their
   profile photos:

     1. LIVENESS / ANTI-SPOOF — is this a live, real person recorded
        just now, and NOT a photo-of-a-photo, a screen, a printed
        mask, or an AI-generated/deepfaked face?
     2. SAME-PERSON MATCH — does the live selfie match the profile
        photos they uploaded (by face geometry, not hairstyle/filter)?

   A mismatch means "these photos may not be you" → the UI warns and
   requires a retry (it does NOT hard-lock a real user out over bad
   lighting; see thresholds below).

   ── On "FaceVector" ─────────────────────────────────────────
   Hinge licenses a biometric SDK (FaceTec) that turns facial
   geometry ("FaceMap") into a numeric vector ("FaceVector"). A real
   face-embedding model needs weight files we don't bundle yet;
   `computeFaceVector()` is the seam where one drops in later. Until
   then the identity match runs on Claude vision — which genuinely
   compares the faces, it does not fake a result. We persist only the
   verdict plus a salted hash signature of the selfie ("Verification
   Data"), never the raw video, and it is deleted with the account.
   ============================================================ */
'use strict';

const crypto = require('crypto');

const VERIFY_PROMPT =
  "You are a strict face-verification analyst preventing CATFISHING on a dating app, " +
  "exactly like Hinge/Bumble photo verification. " +
  "You are given, in order: first the FRAMES FROM A LIVE VIDEO SELFIE the user just recorded, " +
  "then the PROFILE PHOTOS they uploaded. The number of selfie frames is stated in the text. " +
  "Do TWO checks.\n" +
  "TASK 1 — LIVENESS / ANTI-SPOOF (on the selfie frames only): is this a live, real human " +
  "captured just now — NOT a photo of a photo, NOT a phone/computer screen (look for glare, " +
  "moiré, pixel grid, bezel edges), NOT a printed photo or paper mask (look for flat lighting, " +
  "cut edges, no micro-motion), and NOT an AI-generated/deepfaked face (look for waxy skin, " +
  "warped ears/teeth/background, impossible symmetry)? Natural skin texture, consistent lighting, " +
  "and small natural pose/expression differences between frames indicate a live person.\n" +
  "TASK 2 — SAME-PERSON MATCH: is the person in the live selfie the SAME person as in the profile " +
  "photos? Compare stable face geometry — face shape, eye spacing, nose shape, jawline, brow, ear " +
  "shape, and distinctive marks (moles, scars). IGNORE hairstyle, facial hair, makeup, filters, " +
  "lighting, and how old the photo looks.\n" +
  "Be conservative: if you cannot clearly confirm liveness, set live=false; if the faces are not " +
  "clearly the same person, set same_person=false.\n" +
  "Return STRICT JSON only, no prose, no markdown:\n" +
  '{"face_in_selfie": <true|false: a human face is clearly visible in the selfie>, ' +
  '"live": <true|false: passes the liveness/anti-spoof check>, ' +
  '"spoof_reason": <short reason if not live, e.g. "looks like a photo held to a screen", else null>, ' +
  '"face_in_photos": <true|false: at least one profile photo clearly shows a face>, ' +
  '"same_person": <true|false: the selfie is the same person as the profile photos>, ' +
  '"confidence": <number 0..1: your confidence in the same_person decision>, ' +
  '"feedback": <null or string with quick advice for perfect scanning, e.g. "low light", "face not in frame", "wearing sunglasses", "too far from camera", "shadowy environment", or null if the scan is perfectly clear>, ' +
  '"note": <one short human sentence, e.g. "Live selfie matches your 4 photos" or "This selfie doesn\'t match the uploaded photos">}';

// same_person is only trusted at/above this confidence.
const MATCH_MIN_CONFIDENCE = 0.6;

function clamp01(n) {
  n = Number(n);
  if (!isFinite(n)) return 0;
  return n < 0 ? 0 : n > 1 ? 1 : n;
}

function safeJson(raw, fallback) {
  try {
    const s = String(raw || '');
    return JSON.parse(s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1));
  } catch (e) { return fallback; }
}

/* Seam for a real biometric embedding ("FaceVector"). Returns null until a
   face-embedding model is wired; callers must treat null as "not available"
   and fall back to the vision verdict. */
function computeFaceVector(/* imageParts */) {
  return null;
}

/* A retained, non-reversible "Verification Data" signature. This is a salted
   SHA-256 over the selfie bytes — NOT a biometric template and NOT the raw
   video. It lets us prove a verification happened and dedupe obvious re-use,
   without storing anyone's face. */
function signature(selfieParts, salt) {
  try {
    const h = crypto.createHash('sha256');
    h.update(String(salt || ''));
    for (const p of selfieParts || []) {
      if (p && p.source && p.source.data) h.update(p.source.data.slice(0, 4096));
    }
    return 'fv1_' + h.digest('hex').slice(0, 32);
  } catch (e) { return null; }
}

/**
 * Run the verification.
 * @param anthropic  Anthropic client (or null → skipped verdict)
 * @param MODEL      model id
 * @param selfieImgs vision image parts from the live selfie frames
 * @param profileImgs vision image parts from the uploaded profile photos
 * @returns verdict object (see below)
 */
async function verify(anthropic, MODEL, selfieImgs, profileImgs) {
  const selfie = Array.isArray(selfieImgs) ? selfieImgs : [];
  const photos = Array.isArray(profileImgs) ? profileImgs : [];

  if (!selfie.length) {
    return { verified: false, skipped: false, reason: 'no_selfie', note: 'We didn\'t receive your video selfie — please try again.' };
  }
  if (!photos.length) {
    return { verified: false, skipped: false, reason: 'no_photos', note: 'Add your profile photos first, then verify.' };
  }
  // No vision model wired (offline/dev/tests, or LLM budget spent): we cannot
  // truthfully verify, so we do NOT claim a pass. The caller decides whether to
  // let the user continue as "unverified".
  if (!anthropic) {
    return { verified: false, skipped: true, reason: 'unavailable', note: 'Verification is unavailable right now — you can finish and verify later.' };
  }

  let parsed;
  try {
    const content = [
      { type: 'text', text: `LIVE VIDEO SELFIE — ${selfie.length} frame(s) follow:` },
      ...selfie,
      { type: 'text', text: `PROFILE PHOTOS — ${photos.length} photo(s) follow:` },
      ...photos,
      { type: 'text', text: VERIFY_PROMPT }
    ];
    const msg = await anthropic.messages.create({ model: MODEL, max_tokens: 512, messages: [{ role: 'user', content }] });
    const raw = (msg.content[0] && msg.content[0].text) || '';
    parsed = safeJson(raw, null);
  } catch (e) {
    return { verified: false, skipped: true, reason: 'vision_error', note: 'Couldn\'t complete verification — please try again in a moment.' };
  }

  if (!parsed) {
    return { verified: false, skipped: true, reason: 'unparsable', note: 'Couldn\'t read the verification result — please try again.' };
  }

  const faceInSelfie = parsed.face_in_selfie !== false;
  const live = parsed.live === true;
  const facePhotos = parsed.face_in_photos !== false;
  const confidence = clamp01(parsed.confidence);
  const samePerson = parsed.same_person === true && confidence >= MATCH_MIN_CONFIDENCE;
  const verified = faceInSelfie && live && facePhotos && samePerson;

  // A human-friendly reason the UI can act on with warn+retry.
  let reason = null;
  if (!faceInSelfie) reason = 'no_face_in_selfie';
  else if (!live) reason = 'liveness_failed';
  else if (!facePhotos) reason = 'no_face_in_photos';
  else if (!samePerson) reason = 'mismatch';

  return {
    verified,
    skipped: false,
    reason,
    live,
    face_in_selfie: faceInSelfie,
    face_in_photos: facePhotos,
    same_person: samePerson,
    confidence,
    spoof_reason: parsed.spoof_reason || null,
    feedback: parsed.feedback || null,
    note: String(parsed.note || (verified ? 'Verified — it\'s you.' : 'We couldn\'t confirm this is you.')).slice(0, 200),
    faceVector: computeFaceVector(selfie)   // null for now (seam)
  };
}

module.exports = { verify, signature, computeFaceVector, VERIFY_PROMPT, MATCH_MIN_CONFIDENCE };
