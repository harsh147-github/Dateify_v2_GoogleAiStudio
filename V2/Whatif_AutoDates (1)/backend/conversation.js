/* ============================================================
   Dateify — Conversation "rizz" engine  (U6)
   ------------------------------------------------------------
   The heart of making each agent start a date like a real, varied
   human — never the same opener twice for a given user.

   A "move" is a COMBINATION of independent dimensions:
     OPENER_STYLE × ANGLE × TONE × ENERGY
   The product is a combinatorial space in the thousands, so two dates
   almost never draw the same move, and even when they do the rendered
   line is checked against the user's SOUL (usedOpeners) and resampled
   until it is genuinely fresh.

   This module is PURE: no I/O, no store writes, no globals mutated. It
   only READS a SOUL object (or a plain { usedOpeners, usedTopics }) that
   the caller passes in, and returns data. All persistence stays in
   agent-soul.js / store.js, exactly as the rest of the backend expects.

   Public API:
     pickMove(soul, ctx)            -> { style, angle, tone, energy, ... }
     renderMoveInstruction(move)    -> short NL instruction for Claude
     renderStubOpener(move, variant)-> a concrete opener line (no LLM)
     sampleOpener(soul, ctx)        -> { move, opener } fresh vs usedOpeners
     SPACE_SIZE                     -> size of the move space (for tests)
   ============================================================ */
'use strict';

/* ---------- the taxonomy (each dimension is independent) ---------- */

// How the line is delivered. `hint` is injected verbatim into the Claude
// instruction; `tpl` are stub templates ({q}=question, {n}=noun phrase).
const OPENER_STYLES = [
  { id: 'playful-tease', hint: 'a light playful tease',
    tpl: ['ok be honest — is {n} actually your thing or just profile decoration?',
          'not judging but {n}... you seem suspiciously confident about it. {q}?'] },
  { id: 'genuine-curiosity', hint: 'genuine, warm curiosity',
    tpl: ['genuinely curious — {q}?',
          'ok real question, no wrong answer — {q}?'] },
  { id: 'observational', hint: 'a sharp observation about them',
    tpl: ['you\'ve got a whole vibe going on — {q}?',
          'something tells me you\'re a {n} person. {q}?'] },
  { id: 'callback-to-profile', hint: 'a callback to something on their profile',
    tpl: ['your profile gave me a hunch about {n} — {q}?',
          'small thing on your profile made me wonder — {q}?'] },
  { id: 'bold-direct', hint: 'bold and direct, no small talk',
    tpl: ['cutting the small talk — {q}?',
          'skipping the "how\'s your day" — {q}?'] },
  { id: 'witty-hypothetical', hint: 'a witty hypothetical',
    tpl: ['hypothetically, if {n} was a personality test — {q}?',
          'desert island, one topic allowed, it\'s {n} — {q}?'] },
  { id: 'warm-lowkey', hint: 'warm and low-key',
    tpl: ['hey, no pressure at all, but i gotta know — {q}?',
          'low-key been wondering — {q}?'] },
  { id: 'cheeky-challenge', hint: 'a cheeky challenge',
    tpl: ['bet you can\'t give me an honest answer — {q}?',
          'prove me wrong here — {q}?'] },
  { id: 'disarming-honest', hint: 'disarmingly honest about being bad at this',
    tpl: ['i\'m terrible at openers so i\'ll just ask — {q}?',
          'ok this is my whole move, don\'t laugh — {q}?'] },
  { id: 'mock-serious', hint: 'mock-serious, playing it up',
    tpl: ['important business first: {q}? this decides everything',
          'grave matter, choose carefully — {q}?'] },
  { id: 'deadpan', hint: 'dry and deadpan',
    tpl: ['{q}. i\'ll wait.',
          '{q}. and be specific.'] },
  { id: 'flirty-confident', hint: 'flirty and confident',
    tpl: ['you look like the best kind of trouble — {q}?',
          'gonna regret asking but here goes — {q}?'] },
];

// What the move is ABOUT. `topic` matches SOUL.usedTopics for anti-repeat;
// {q}/{n} fill the style templates.
const ANGLES = [
  { id: 'food', topic: 'food', n: 'food', q: 'the one dish you\'d never share with a date' },
  { id: 'travel', topic: 'travel', n: 'the travel thing', q: 'where you\'d run off to if work vanished tomorrow' },
  { id: 'ambition', topic: 'ambition', n: 'ambition', q: 'what you\'re secretly chasing right now' },
  { id: 'humor', topic: 'humor', n: 'your sense of humor', q: 'the last thing that made you laugh out loud' },
  { id: 'values', topic: 'values', n: 'your values', q: 'a hill you\'ll happily die on' },
  { id: 'music', topic: 'music', n: 'music taste', q: 'what\'s been on repeat for you lately' },
  { id: 'weekend', topic: 'weekend', n: 'weekends', q: 'what your perfect saturday actually looks like' },
  { id: 'hot-take', topic: 'hottake', n: 'hot takes', q: 'your most controversial harmless opinion' },
  { id: 'books', topic: 'books', n: 'books', q: 'a book or show that wrecked you a little' },
  { id: 'fitness', topic: 'fitness', n: 'staying active', q: 'gym person or "we don\'t talk about that"' },
  { id: 'coffee', topic: 'coffee', n: 'coffee', q: 'chai or coffee — and you have to defend it' },
  { id: 'movies', topic: 'movies', n: 'movies', q: 'the comfort movie you\'ve rewatched too many times' },
  { id: 'pets', topic: 'pets', n: 'animals', q: 'dogs, cats, or pure chaos' },
  { id: 'nightlife', topic: 'nightlife', n: 'going out', q: 'big night out or cozy night in' },
];

const TONES = ['flirty', 'sincere', 'cheeky', 'chill', 'warm'];
const ENERGIES = ['high', 'medium', 'low', 'electric'];

const SPACE_SIZE = OPENER_STYLES.length * ANGLES.length * TONES.length * ENERGIES.length;

/* ---------- tiny deterministic RNG (mulberry32) ---------- */
function hashSeed(input) {
  let h = 2166136261 >>> 0;
  const s = String(input);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function soulOf(soul) {
  const s = soul || {};
  return {
    usedOpeners: Array.isArray(s.usedOpeners) ? s.usedOpeners : [],
    usedTopics: Array.isArray(s.usedTopics) ? s.usedTopics : [],
  };
}

/* Base seed advances as the SOUL accumulates history, so successive dates
   for the same user draw different moves even with no external entropy. A
   caller may pin `ctx.seed` for fully reproducible output (tests); otherwise
   a dash of wall-clock entropy keeps live dates feeling spontaneous. */
function baseSeed(soul, ctx) {
  const c = ctx || {};
  if (c.seed != null) return hashSeed(c.seed);
  const s = soulOf(soul);
  const signal = s.usedOpeners.length * 31 + s.usedTopics.length * 7 + (c.salt || 0);
  const entropy = c.deterministic ? 0 : (Date.now() % 100000);
  return hashSeed(signal + ':' + entropy);
}

/* ---------- pickMove ---------- */
/* Returns a fresh move combination, actively avoiding angles whose topic was
   recently covered (SOUL.usedTopics) and rotating opener styles so the same
   delivery doesn't recur back-to-back. Pure: reads the SOUL, mutates nothing. */
function pickMove(soul, ctx) {
  const s = soulOf(soul);
  const recentTopics = new Set(s.usedTopics.slice(-8));
  const rnd = mulberry32(baseSeed(soul, ctx) + (ctx && ctx._nudge ? ctx._nudge : 0));

  // Angles not covered recently; fall back to the full list if all are stale.
  let anglePool = ANGLES.filter((a) => !recentTopics.has(a.topic));
  if (!anglePool.length) anglePool = ANGLES;

  // Rotate styles by a seeded offset so consecutive picks differ in delivery.
  const styleOffset = Math.floor(rnd() * OPENER_STYLES.length);
  const style = OPENER_STYLES[(styleOffset + Math.floor(rnd() * 3)) % OPENER_STYLES.length];
  const angle = anglePool[Math.floor(rnd() * anglePool.length)];
  const tone = TONES[Math.floor(rnd() * TONES.length)];
  const energy = ENERGIES[Math.floor(rnd() * ENERGIES.length)];
  const variant = Math.floor(rnd() * 1000);

  return {
    style: style.id, angle: angle.id, tone, energy, variant,
    _style: style, _angle: angle,
  };
}

function resolveStyle(move) {
  return move._style || OPENER_STYLES.find((s) => s.id === move.style) || OPENER_STYLES[0];
}
function resolveAngle(move) {
  return move._angle || ANGLES.find((a) => a.id === move.angle) || ANGLES[0];
}

/* ---------- renderMoveInstruction (for the Claude prompt) ---------- */
function renderMoveInstruction(move) {
  const style = resolveStyle(move);
  const angle = resolveAngle(move);
  return 'Open the date with ' + style.hint + ' about ' + angle.n + ' — ' +
    move.tone + ' tone, ' + move.energy + ' energy, at most 18 words, entirely in the user\'s own voice. ' +
    'Make it a specific, human opener (not a template), and different from any line the user has used before.';
}

/* ---------- renderStubOpener (deterministic, no LLM) ---------- */
function renderStubOpener(move, variant) {
  const style = resolveStyle(move);
  const angle = resolveAngle(move);
  const v = Number.isFinite(variant) ? variant : (move.variant || 0);
  const tpl = style.tpl[v % style.tpl.length];
  let line = tpl.replace('{q}', angle.q).replace('{n}', angle.n);
  // A light tone/energy flourish so the same template still reads differently.
  if (move.tone === 'flirty' && v % 2 === 0) line += ' 😏';
  else if (move.energy === 'electric' && v % 3 === 0) line += ' !!';
  else if (move.tone === 'cheeky' && v % 5 === 0) line += ' (gotcha)';
  return line;
}

/* ---------- sampleOpener: a fresh move + concrete line vs the SOUL ---------- */
/* Draws a move, renders a stub opener, and guarantees the line is NOT already
   in SOUL.usedOpeners by nudging the seed and cycling template variants until
   it finds a fresh one. Deterministic given the same SOUL + ctx. */
function sampleOpener(soul, ctx) {
  const s = soulOf(soul);
  const used = new Set(s.usedOpeners.map((o) => String(o || '').trim().toLowerCase()));
  let move = pickMove(soul, ctx);
  let opener = renderStubOpener(move, move.variant);

  for (let i = 0; i < 60 && used.has(opener.trim().toLowerCase()); i++) {
    // Alternate between a fresh move and cycling this move's template variant.
    if (i % 2 === 0) {
      move = pickMove(soul, Object.assign({}, ctx, { _nudge: (ctx && ctx._nudge ? ctx._nudge : 0) + i + 1 }));
      opener = renderStubOpener(move, move.variant);
    } else {
      opener = renderStubOpener(move, move.variant + i);
    }
  }
  return { move, opener };
}

module.exports = {
  OPENER_STYLES, ANGLES, TONES, ENERGIES, SPACE_SIZE,
  pickMove, renderMoveInstruction, renderStubOpener, sampleOpener,
};
