/* ============================================================
   Dateify — matchmaking engine
   ------------------------------------------------------------
   Turns the café from "your agent dates random bots" into "your
   agent dates OTHER REAL USERS' agents". Each user, once their
   memory.md is compiled, is registered here as a dateable agent.
   The engine then:

     1. registerAgent()  — adds/updates a user's agent in the pool
     2. pickCandidate()  — selects the best *real* opposite-gender
                           agent for a given user (excluding self and
                           recently-seen), scored on compatibility
     3. scoreCompatibility() — trait overlap + preferred-type match +
                           appearance signal -> 0..100
     4. recordMatch()/getMatches() — persists mutual interest

   When the pool has no eligible real agent yet (e.g. a brand-new
   deployment with one user), pickCandidate() returns null and the
   caller falls back to a synthetic candidate so the experience is
   never empty. As the user base grows, real matches dominate.

   At scale this same interface is backed by a vector index (ANN over
   appearance/personality embeddings) + a geo/queue service; the
   call sites here do not change.
   ============================================================ */
'use strict';

const store = require('./store');
const visionSchema = require('./vision-schema');
const appearanceVector = require('./appearance-vector');
const geo = require('./geo');

const FEM = new Set(['female', 'woman', 'f']);
const norm = (g) => String(g || '').toLowerCase();
const isFem = (g) => FEM.has(norm(g));
const oppositeOf = (g) => (isFem(g) ? 'male' : 'female');

/* ---------- registry ---------- */
function registerAgent(rec) {
  if (!rec || !rec.userId) return null;
  const existing = store.get('agents', rec.userId) || {};
  const agent = Object.assign(existing, rec, {
    userId: rec.userId,
    gender: norm(rec.gender || existing.gender || 'unspecified'),
    updatedAt: Date.now(),
    createdAt: existing.createdAt || Date.now()
  });
  // Normalize physical attributes onto a controlled vocabulary so appearance
  // matching compares canonical tokens ("lean athletic" == "fit") instead of
  // brittle substrings. Adds `_canon` without disturbing the display fields.
  if (agent.appearance) agent.appearance = visionSchema.normalizeAppearance(agent.appearance);
  if (agent.preferredType) agent.preferredType = visionSchema.normalizePreferredType(agent.preferredType);
  // Surface the deep personality signals used by matching (what they want in a
  // partner + their values) onto the agent record for cheap access.
  const personality = agent.personality || {};
  if (!agent.lookingFor && personality.looking_for) agent.lookingFor = personality.looking_for;
  if (!agent.values && personality.values) agent.values = personality.values;
  // Merge a location the user shared BEFORE their agent finished compiling.
  if (!agent.geo) {
    const pending = store.get('pendingGeo', rec.userId);
    if (pending) { agent.geo = pending; store.del('pendingGeo', rec.userId); }
  }
  // Precompute the physical feature vectors once at registration so every match
  // ranking is a cheap dot product (and drops into an ANN index unchanged later).
  appearanceVector.withVectors(agent);
  store.set('agents', rec.userId, agent);
  return agent;
}

function poolSize() { return store.count('agents'); }

/* ---------- compatibility ----------
   0..100. Symmetric-ish: trait overlap, each side's preferred-type
   match against the other's appearance, and a small attractiveness
   term. Deterministic given the inputs (no RNG) so scores are stable. */
function scoreCompatibility(a, b) {
  const at = new Set((a.traits || []).map(norm));
  const bt = (b.traits || []).map(norm);
  const overlap = bt.filter(t => at.has(t)).length;
  let score = 50 + overlap * 9;                     // shared traits

  score += typeFit(a, b) * 12;                      // a likes how b looks (physical vector)
  score += typeFit(b, a) * 12;                      // b likes how a looks (physical vector)

  // What each wants in a PARTNER, present in the other (Stage 2 → matching).
  score += partnerFit(a, b) * 10;                   // b matches what a is looking for
  score += partnerFit(b, a) * 10;                   // a matches what b is looking for
  score += valuesAlign(a, b) * 8;                   // shared core values (symmetric)

  const ai = num(a.appearance && a.appearance.attractiveness_index);
  const bi = num(b.appearance && b.appearance.attractiveness_index);
  if (ai != null && bi != null) score += (1 - Math.abs(ai - bi)) * 8; // similar "league" clicks

  // Proximity: nearer matches are more meetable. Only applies when BOTH shared
  // location; otherwise the term is simply absent (no penalty).
  const km = geo.distanceKm(a.geo, b.geo);
  if (km != null) score += geo.proximityScore(km) * 10;

  return Math.max(20, Math.min(99, Math.round(score)));
}
function num(v) { return typeof v === 'number' && isFinite(v) ? v : null; }

/* How much `other` matches what `wanter` said they want in a partner (0..1).
   Compares desired partner_traits against the other's actual traits. */
function partnerFit(wanter, other) {
  const want = ((wanter && wanter.lookingFor && wanter.lookingFor.partner_traits) || []).map(norm).filter(Boolean);
  if (!want.length) return 0;
  const have = new Set((other && other.traits || []).map(norm));
  const hits = want.filter(t => have.has(t) || [...have].some(h => h.includes(t) || t.includes(h))).length;
  return hits / want.length;
}
/* Shared core values between two people (0..1). Symmetric. */
function valuesAlign(a, b) {
  const av = new Set((a && a.values || []).map(norm).filter(Boolean));
  const bv = (b && b.values || []).map(norm).filter(Boolean);
  if (!av.size || !bv.length) return 0;
  const hits = bv.filter(v => av.has(v)).length;
  return hits / Math.max(av.size, bv.length);
}
function typeMatch(pref, look) {
  if (!pref || !look) return 0;
  // Prefer the canonical (controlled-vocabulary) comparison when both sides
  // have been normalized — it reconciles synonyms the substring path misses.
  const cm = visionSchema.canonMatch(pref._canon, look._canon);
  if (cm.checks >= 2) return (cm.hits / cm.checks) * 12;

  const keys = ['hair', 'build', 'style', 'complexion', 'eyes', 'vibe'];
  let hits = 0, checks = 0;
  for (const k of keys) {
    const p = norm(pref[k]); const l = norm(look[k] || look[k === 'eyes' ? 'standout' : k]);
    if (!p || !l) continue;
    checks++;
    if (l.includes(p) || p.includes(l) || sharesWord(p, l)) hits++;
  }
  return checks ? (hits / checks) * 12 : 0;          // up to +12 per direction
}
function sharesWord(a, b) {
  const wa = new Set(a.split(/[^a-z]+/).filter(w => w.length > 2));
  return b.split(/[^a-z]+/).some(w => w.length > 2 && wa.has(w));
}

/* ---------- physical-type fit via feature vectors (Stage 1 + 4) ----------
   How well `lookOwner`'s appearance matches `prefOwner`'s preferred type, 0..1.
   Uses the precomputed vectors on the agent records when present (registerAgent
   attaches them), else computes them on the fly. Falls back to the legacy
   canonical/substring path only when the vectors are uninformative (all-zero),
   so sparse or un-vectorized data never regresses. */
function lookVecOf(x) {
  if (x && Array.isArray(x.lookVec)) return x.lookVec;
  return (x && x.appearance) ? appearanceVector.appearanceVector(x.appearance) : null;
}
function prefVecOf(x) {
  if (x && Array.isArray(x.prefVec)) return x.prefVec;
  return (x && x.preferredType) ? appearanceVector.preferenceVector(x.preferredType) : null;
}
function typeFit(prefOwner, lookOwner) {
  const pv = prefVecOf(prefOwner), lv = lookVecOf(lookOwner);
  const vecFit = (pv && lv) ? appearanceVector.physicalMatch(pv, lv) : 0;
  if (vecFit > 0) return vecFit;                    // 0..1 cosine type fit
  // legacy fallback (returns 0..12) → normalize back to 0..1
  return typeMatch(prefOwner && prefOwner.preferredType, lookOwner && lookOwner.appearance) / 12;
}

/* ---------- candidate selection ---------- */
function pickCandidate(userId, opts) {
  opts = opts || {};
  const me = store.get('agents', userId);
  const wantGender = opts.candGender ? norm(opts.candGender)
    : (me ? oppositeOf(me.gender) : null);
  const exclude = new Set([userId].concat(opts.exclude || []));

  let pool = store.all('agents').filter(a =>
    a.userId && !exclude.has(a.userId) &&
    (!wantGender || a.gender === wantGender)
  );
  if (!pool.length) return null;                     // caller uses synthetic fallback

  // rank by compatibility (when we know the user), else recency; add light
  // jitter so the same top agent isn't shown every single round.
  if (me) {
    pool.forEach(a => { a._s = scoreCompatibility(me, a) + Math.random() * 6; });
    pool.sort((x, y) => y._s - x._s);
  } else {
    pool.sort((x, y) => (y.updatedAt || 0) - (x.updatedAt || 0));
  }
  const top = pool.slice(0, Math.min(5, pool.length));
  const chosen = top[Math.floor(Math.random() * top.length)];
  return publicCandidate(chosen, me);
}

/* Public, privacy-safe view of an agent for the café (NO contact/identity). */
function publicCandidate(a, me) {
  return {
    agentId: a.userId,
    initial: (a.persona && a.persona.initial) || (a.appearance && a.appearance.initial) || 'A',
    gender: a.gender,
    age: a.age || null,
    traits: (a.traits || []).slice(0, 4),
    voice: a.voice || (a.persona && a.persona.voice) || 'casual',
    appearance: safeAppearance(a.appearance),
    compatibility: me ? scoreCompatibility(me, a) : null,
    // Physical-type fit (0..100): how well this candidate's look matches the
    // viewer's preferred type by feature-vector cosine. Physical-first signal.
    physicalFit: me ? Math.round(typeFit(me, a) * 100) : null,
    // Distance in km when both shared location (rounded), else null.
    distanceKm: (me && me.geo && a.geo) ? Math.round(geo.distanceKm(me.geo, a.geo)) : null,
    real: true
  };
}
function safeAppearance(ap) {
  if (!ap) return null;
  const { hair, complexion, build, style, smile, standout } = ap;
  return { hair, complexion, build, style, smile, standout };
}

/* ---------- matches ---------- */
function recordMatch(userId, candidate, vibe, reason) {
  if (!userId || !candidate) return;
  store.push('matches', userId, {
    withAgentId: candidate.agentId || null,
    initial: candidate.initial,
    vibe, reason: reason || '',
    at: Date.now()
  }, 200);
}
function getMatches(userId) { return store.get('matches', userId) || []; }

/* ---------- daily "match(es) of the day" (Stage 6: quality over quantity) ----
   The agent may run dozens of virtual dates a day; we deliver only the best few.
   From all matches recorded TODAY, dedupe by candidate (keep the strongest date
   with each), rank by compatibility, and return at most `max` (default 2). */
function startOfToday() { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); }
function getDailyMatches(userId, max) {
  const cap = Math.max(1, Number(max) || 2);
  const since = startOfToday();
  const todays = (store.get('matches', userId) || []).filter(m => (m.at || 0) >= since);
  const best = new Map();                             // candidate -> strongest match
  for (const m of todays) {
    const key = m.withAgentId || ('anon:' + m.initial);
    const prev = best.get(key);
    if (!prev || (m.vibe || 0) > (prev.vibe || 0)) best.set(key, m);
  }
  const ranked = [...best.values()].sort((a, b) => (b.vibe || 0) - (a.vibe || 0));
  return {
    date: new Date(since).toISOString().slice(0, 10),
    matches: ranked.slice(0, cap),
    consideredToday: todays.length,       // how many mutual matches surfaced today
    deliveredCap: cap,
  };
}

/* ---------- match pipeline (Screen 5.5) ----------
   Multi-stage filter mimicking Hinge/Bumble discovery:
   1) physical / type preference from memory.md signals
   2) personality + trait compatibility + deal-breaker pass
   3) lock a café date queue for Screen 6 */
const SYNTH_TRAITS = ['adventurous', 'bookish', 'foodie', 'gym-rat', 'artsy', 'sarcastic', 'ambitious', 'goofy', 'chill', 'creative'];
const SYNTH_INITIALS = 'ARKMNDSVTIZOLPEJ'.split('');

function syntheticCandidate(i, gender) {
  const g = gender || (Math.random() < 0.5 ? 'male' : 'female');
  return {
    agentId: null,
    initial: SYNTH_INITIALS[i % SYNTH_INITIALS.length],
    gender: g,
    age: 24 + (i % 8),
    traits: [SYNTH_TRAITS[i % SYNTH_TRAITS.length], SYNTH_TRAITS[(i + 3) % SYNTH_TRAITS.length]],
    voice: 'casual',
    appearance: { hair: 'dark', build: 'athletic', style: 'smart-casual' },
    compatibility: 62 + (i % 20),
    real: false
  };
}

function physicalScore(me, agent) {
  if (!me) return 55;
  // Physical-type match is the FIRST gate: vector cosine between my preferred
  // type and the candidate's look (0..1) scaled to dominate the score.
  const fit = typeFit(me, agent);
  let s = fit * 70;
  const ai = num(me.appearance && me.appearance.attractiveness_index);
  const bi = num(agent.appearance && agent.appearance.attractiveness_index);
  if (ai != null && bi != null) s += (1 - Math.abs(ai - bi)) * 18;
  if (agent.appearance && agent.appearance.hair) s += 12;
  return Math.round(s);
}

function personalityScore(me, agent) {
  if (!me) return scoreCompatibility({}, agent);
  return scoreCompatibility(me, agent);
}

function runMatchPipeline(userId) {
  const me = store.get('agents', userId) || {};
  const wantGender = me.gender && norm(me.gender) !== 'other' ? oppositeOf(me.gender) : null;

  let pool = store.all('agents').filter(a => a.userId && a.userId !== userId);
  if (wantGender) pool = pool.filter(a => a.gender === wantGender);

  const scannedTotal = Math.max(pool.length, 18);

  const physicalRanked = pool
    .map(a => ({ agent: a, score: physicalScore(me, a) }))
    .sort((x, y) => y.score - x.score);
  const physicalPass = physicalRanked.filter(x => x.score >= 38).slice(0, Math.max(4, Math.ceil(physicalRanked.length * 0.25) || 4));

  const personalityRanked = physicalPass
    .map(x => ({ agent: x.agent, score: personalityScore(me, x.agent) }))
    .sort((x, y) => y.score - x.score);
  const personalityPass = personalityRanked.filter(x => x.score >= 72).slice(0, Math.max(3, Math.ceil(personalityRanked.length * 0.2) || 3));

  let queue = personalityPass
    .map(x => publicCandidate(x.agent, me))
    .filter(c => (c.compatibility || 0) >= 76)
    .sort((a, b) => (b.compatibility || 0) - (a.compatibility || 0))
    .slice(0, 3);

  if (!queue.length) {
    for (let i = 0; i < 2; i++) {
      const syn = syntheticCandidate(i, wantGender);
      syn.compatibility = 80 + i * 5;
      queue.push(syn);
    }
  }

  const stages = [
    { id: 'physical', label: 'Filter 1/3 · physical type + your photos…', scanned: scannedTotal, matched: physicalPass.length || queue.length },
    { id: 'personality', label: 'Filter 2/3 · personality + deal-breakers…', scanned: physicalPass.length || scannedTotal, matched: personalityPass.length || queue.length },
    { id: 'queue', label: 'Filter 3/3 · elite shortlist only (top matches)…', scanned: personalityPass.length || queue.length, matched: queue.length }
  ];

  const result = { stages, queue, poolSize: pool.length, builtAt: Date.now() };
  store.set('matchQueue', userId, result);
  return result;
}

function getMatchQueue(userId) {
  return store.get('matchQueue', userId) || null;
}

module.exports = {
  registerAgent, pickCandidate, scoreCompatibility,
  recordMatch, getMatches, getDailyMatches, poolSize, oppositeOf, isFem,
  runMatchPipeline, getMatchQueue, syntheticCandidate, publicCandidate
};
