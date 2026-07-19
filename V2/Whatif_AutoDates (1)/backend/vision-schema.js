/* ============================================================
   Dateify — vision attribute normalization (controlled vocabulary)
   ------------------------------------------------------------
   Claude vision (and the deterministic stub) emit free-text physical
   attributes: "lean athletic", "fit", "gym body" all mean the same
   thing, but the match engine compared them with substring checks and
   missed the overlap. This module maps messy free text onto a small
   CANONICAL vocabulary so appearance matching is consistent and,
   downstream (U7), so embeddings/scoring compare like with like.

   normalizeAppearance(app) / normalizePreferredType(pref) return the
   input unchanged PLUS a `_canon` object of canonical tokens. Originals
   are preserved for display; matching reads `_canon` when present.
   India-relevant vocab (e.g. "wheatish", "ethnic wear").
   ============================================================ */
'use strict';

// field -> [ [canonicalToken, [synonym substrings...]], ... ]
// First matching synonym (substring, case-insensitive) wins, in order.
const VOCAB = {
  build: [
    ['muscular', ['muscular', 'broad', 'buff', 'jacked', 'gym', 'bodybuild', 'ripped', 'brawny']],
    ['athletic', ['athletic', 'fit', 'toned', 'lean athletic', 'sporty', 'in shape']],
    ['slim',     ['slim', 'lean', 'thin', 'skinny', 'slender', 'petite']],
    ['curvy',    ['curvy', 'curvaceous', 'thick', 'hourglass']],
    ['heavy',    ['heavy', 'plus', 'plus-size', 'chubby', 'stocky', 'big', 'large', 'overweight']],
    ['average',  ['average', 'medium', 'normal', 'regular']],
  ],
  complexion: [
    ['fair',     ['fair', 'light', 'pale', 'white', 'porcelain']],
    ['wheatish', ['wheatish', 'wheat']],
    ['dark',     ['dark', 'deep', 'ebony']],
    ['dusky',    ['dusky', 'olive', 'tan', 'bronze']],
    ['medium',   ['medium', 'brown', 'warm', 'caramel', 'honey']],
  ],
  hair_color: [
    ['black',  ['black', 'jet']],
    ['brown',  ['brown', 'brunette', 'chestnut', 'auburn']],
    ['blonde', ['blonde', 'blond', 'golden']],
    ['red',    ['red', 'ginger']],
    ['grey',   ['grey', 'gray', 'silver', 'salt and pepper', 'white hair']],
  ],
  hair_texture: [
    ['coily',    ['coily', 'kinky', 'afro']],
    ['curly',    ['curly', 'curls']],
    ['wavy',     ['wavy', 'waves']],
    ['straight', ['straight', 'sleek', 'silky']],
  ],
  style: [
    ['ethnic',       ['ethnic', 'traditional', 'kurta', 'saree', 'sari', 'desi', 'indian wear']],
    ['streetwear',   ['street', 'streetwear', 'hypebeast', 'urban', 'baggy']],
    ['formal',       ['formal', 'suit', 'business', 'corporate', 'blazer']],
    ['sporty',       ['sporty', 'athleisure', 'gym wear', 'sportswear', 'activewear']],
    ['smart-casual', ['smart-casual', 'smart casual', 'preppy', 'neat']],
    ['casual',       ['casual', 'relaxed', 'laid-back', 'tshirt', 'jeans', 'everyday']],
  ],
  facial_hair: [
    ['clean-shaven', ['clean-shaven', 'clean shaven', 'no facial', 'shaved']],
    ['stubble',      ['stubble', 'scruff', 'short stubble']],
    ['moustache',    ['moustache', 'mustache']],
    ['beard',        ['beard', 'bearded', 'goatee', 'full beard']],
  ],
};

function canonicalToken(field, text) {
  const table = VOCAB[field];
  if (!table || text == null) return null;
  const low = String(text).toLowerCase();
  if (!low.trim()) return null;
  for (const [canon, syns] of table) {
    for (const s of syns) if (low.includes(s)) return canon;
  }
  return null;
}

// Build the canonical view from a free-text appearance/look object. `hair`
// yields both a color and a texture token (they're described together).
function canonFromLook(look) {
  if (!look || typeof look !== 'object') return {};
  const hairText = [look.hair, look.hair_texture].filter(Boolean).join(' ');
  const canon = {
    build: canonicalToken('build', look.build),
    complexion: canonicalToken('complexion', look.complexion),
    hair_color: canonicalToken('hair_color', hairText),
    hair_texture: canonicalToken('hair_texture', hairText),
    style: canonicalToken('style', look.style),
    facial_hair: canonicalToken('facial_hair', look.facial_hair),
  };
  // drop nulls so callers can `Object.keys(canon).length` meaningfully
  for (const k of Object.keys(canon)) if (canon[k] == null) delete canon[k];
  return canon;
}

function normalizeAppearance(app) {
  if (!app || typeof app !== 'object') return app;
  return Object.assign({}, app, { _canon: canonFromLook(app) });
}

// Preferred-type objects use the same field names (hair/build/style/vibe...).
function normalizePreferredType(pref) {
  if (!pref || typeof pref !== 'object') return pref;
  return Object.assign({}, pref, { _canon: canonFromLook(pref) });
}

// How many canonical fields two _canon views agree on, and how many were
// comparable — lets the match engine score type fit on normalized tokens
// instead of brittle substrings. Returns { hits, checks }.
function canonMatch(prefCanon, lookCanon) {
  let hits = 0, checks = 0;
  if (!prefCanon || !lookCanon) return { hits, checks };
  for (const k of Object.keys(prefCanon)) {
    if (lookCanon[k] == null) continue;
    checks++;
    if (prefCanon[k] === lookCanon[k]) hits++;
  }
  return { hits, checks };
}

module.exports = {
  VOCAB, canonicalToken, canonFromLook,
  normalizeAppearance, normalizePreferredType, canonMatch,
};
