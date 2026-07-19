/* ============================================================
   Dateify — appearance feature vectors  (physical-type matching)
   ------------------------------------------------------------
   Stage 1 + 4 of the product vision: turn the messy free-text look
   that Claude vision extracts from a user's photos (and from the
   "type photos" they upload of who they're attracted to) into a
   FIXED-LENGTH NUMERIC VECTOR. Two agents' looks — and one agent's
   *preferred type* vs another's look — are then compared by cosine
   similarity instead of brittle substring/token overlap.

   Why a vector and not just tokens:
     • Physical-type matching becomes one cheap dot product, so the
       server matchmaker can rank the entire global agent pool on
       looks FIRST, fast, and later drop this straight into an ANN
       index (FAISS / pgvector) with the SAME interface.
     • Similar categories stay *near* each other: "athletic" is closer
       to "muscular" than to "heavy" because build/complexion also
       carry a smooth ordinal axis, not only one-hot flags.

   PURE + deterministic: no I/O, no LLM, no globals. Same input →
   same vector, so it is unit-testable and reproducible. Built on the
   canonical vocabulary in vision-schema.js (India-relevant), so the
   two modules always agree on what a token means.

   Public API:
     appearanceVector(appearance)      -> number[DIM]   (how someone LOOKS)
     preferenceVector(preferredType)   -> number[DIM]   (their TYPE)
     cosine(a, b)                      -> -1..1
     physicalMatch(prefVec, lookVec)   -> 0..1          (type fit)
     lookSimilarity(aVec, bVec)        -> 0..1          (same-look-ness)
     DIM, FIELDS                       (for tests / introspection)
   ============================================================ */
'use strict';

const visionSchema = require('./vision-schema');

/* Ordered categories per canonical field. The ORDER matters twice:
   (1) it fixes the one-hot slot layout so every vector is comparable, and
   (2) for the fields that live on a real spectrum (build size, complexion
       depth) the index doubles as an ordinal position for the smooth axis. */
const FIELDS = [
  // field,        categories (ordered),                               weight, ordinal?
  ['build',        ['slim', 'athletic', 'average', 'curvy', 'muscular', 'heavy'], 1.3, true],
  ['complexion',   ['fair', 'wheatish', 'medium', 'dusky', 'dark'],               1.1, true],
  ['hair_color',   ['black', 'brown', 'blonde', 'red', 'grey'],                   0.7, false],
  ['hair_texture', ['coily', 'curly', 'wavy', 'straight'],                        0.6, false],
  ['style',        ['ethnic', 'streetwear', 'formal', 'sporty', 'smart-casual', 'casual'], 1.0, false],
  ['facial_hair',  ['clean-shaven', 'stubble', 'moustache', 'beard'],             0.7, false],
];

// Continuous dims appended after the categorical blocks: age + attractiveness.
const CONT = [
  ['age', 0.6],
  ['attractiveness', 0.9],
];

// Precompute the fixed layout: each field owns `cats.length` slots. Continuous
// dims are 1 slot each and appended after all categorical blocks.
const LAYOUT = (() => {
  let offset = 0;
  const blocks = [];
  for (const [field, cats, weight, ordinal] of FIELDS) {
    blocks.push({ field, start: offset, cats, weight, ordinal });
    offset += cats.length;
  }
  const cont = CONT.map(([name, weight]) => { const b = { name, index: offset, weight }; offset += 1; return b; });
  return { blocks, cont, dim: offset };
})();

const DIM = LAYOUT.dim;

function num(v) { return typeof v === 'number' && isFinite(v) ? v : null; }
function clamp01(x) { return x < 0 ? 0 : x > 1 ? 1 : x; }

/* Resolve a look/preference object to its canonical token view. Accepts an
   object that already carries `_canon` (registerAgent normalizes it) or a raw
   free-text object (we canonicalize it here so callers never have to). */
function canonOf(obj) {
  if (!obj || typeof obj !== 'object') return {};
  if (obj._canon && typeof obj._canon === 'object') return obj._canon;
  return visionSchema.canonFromLook(obj);
}

/* Build the fixed-length vector from a canonical token view + continuous extras.
   Spectrum fields (build size, complexion depth) use a linear-decay "blurred"
   one-hot: full weight on the exact token, tapering to adjacent categories, so
   under cosine "athletic" sits nearer "muscular" than "heavy". Non-spectrum
   fields use a plain one-hot (an exact-token-or-nothing match). */
function encode(canon, extra) {
  const v = new Array(DIM).fill(0);
  for (const blk of LAYOUT.blocks) {
    const token = canon[blk.field];
    const idx = token != null ? blk.cats.indexOf(token) : -1;
    if (idx < 0) continue;
    const n = blk.cats.length;
    if (blk.ordinal && n > 1) {
      for (let j = 0; j < n; j++) {
        const decay = 1 - Math.abs(idx - j) / (n - 1);       // 1 at idx → 0 at the far end
        if (decay > 0) v[blk.start + j] = decay * blk.weight;
      }
    } else {
      v[blk.start + idx] = blk.weight;                       // plain one-hot
    }
  }
  const e = extra || {};
  const age = num(e.age);
  if (age != null) v[LAYOUT.cont[0].index] = clamp01((age - 18) / 40) * LAYOUT.cont[0].weight;
  const attr = num(e.attractiveness_index);
  if (attr != null) v[LAYOUT.cont[1].index] = clamp01(attr) * LAYOUT.cont[1].weight;
  return v;
}

function appearanceVector(appearance) {
  if (!appearance || typeof appearance !== 'object') return new Array(DIM).fill(0);
  return encode(canonOf(appearance), {
    age: num(appearance.age),
    attractiveness_index: num(appearance.attractiveness_index),
  });
}

function preferenceVector(preferredType) {
  if (!preferredType || typeof preferredType !== 'object') return new Array(DIM).fill(0);
  // A "type" rarely specifies age/attractiveness; encode only what's given.
  return encode(canonOf(preferredType), {
    age: num(preferredType.age),
    attractiveness_index: num(preferredType.attractiveness_index),
  });
}

function cosine(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return 0;
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  if (na === 0 || nb === 0) return 0;                        // an all-zero (unknown) vector matches nothing
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

// Type fit: how well a candidate's LOOK matches an agent's preferred TYPE, 0..1.
function physicalMatch(prefVec, lookVec) { return clamp01(cosine(prefVec, lookVec)); }

// Same-look-ness of two people (used for "similar league / vibe" without the
// appearance-bias of comparing raw attractiveness scores). 0..1.
function lookSimilarity(aVec, bVec) { return clamp01(cosine(aVec, bVec)); }

// Convenience: attach both vectors to an agent record in place (idempotent).
// Kept here so matchmaking + the compile step share one source of truth.
function withVectors(agent) {
  if (!agent || typeof agent !== 'object') return agent;
  if (agent.appearance) agent.lookVec = appearanceVector(agent.appearance);
  if (agent.preferredType) agent.prefVec = preferenceVector(agent.preferredType);
  return agent;
}

module.exports = {
  DIM, FIELDS,
  appearanceVector, preferenceVector,
  cosine, physicalMatch, lookSimilarity, withVectors,
};
