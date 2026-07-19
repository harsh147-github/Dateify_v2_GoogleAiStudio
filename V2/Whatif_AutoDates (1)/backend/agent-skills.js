/* ============================================================
   Dateify — Agent SKILLS (the missing Hermes pillar, for dating)
   ------------------------------------------------------------
   The agent already has SOUL (identity), MEMORY (learned facts), and
   EPISODES (date history). Hermes' other pillar is SKILLS: portable,
   named capability modules the agent deploys contextually.

   Here each skill is a small dating "move with intent" — genuine
   curiosity, a callback, earned vulnerability, respecting a dealbreaker,
   escalating when it clicks, closing gracefully. A date has an ARC
   (open -> deepen -> resolve); we pick a few skills that fit that arc,
   feed their intent into the Claude prompt so the written conversation
   actually uses them, and expose deterministic stub lines so the no-key
   fallback is richer too.

   This makes the agent behave like a thoughtful dater with a repertoire,
   not a single-move chatbot — and it's the seam where "self-improvement"
   plugs in later (track which skills correlate with matches, favour them).
   ============================================================ */
'use strict';

const store = require('./store');
const STATS_NS = 'skillStats';       // skillId -> { uses, matches }  (GLOBAL: collective craft)
const USTATS_NS = 'userSkillStats';  // `${uid}::${skillId}` -> { uses, matches }  (PER-USER — drives behaviour)
function ukey(uid, id) { return uid + '::' + id; }

// Each skill: id, human name, the phase of the date it belongs to,
// `intent` (injected into the prompt), and `stub` (deterministic fallback line).
const SKILLS = [
  // --- OPEN: establish warmth + real interest ---
  { id: 'genuine_curiosity', name: 'Genuine curiosity', phase: 'open',
    intent: 'Ask one specific, non-generic question that shows real listening — no interview energy.',
    stub: "okay real question — what's something you could talk about for hours?" },
  { id: 'observational_open', name: 'Observational opener', phase: 'open',
    intent: 'Open by reacting to something concrete about them or the moment, not a canned line.',
    stub: "you're already funnier than your profile, that's a good sign" },
  { id: 'common_ground', name: 'Find common ground', phase: 'open',
    intent: 'Name a shared interest or value and build a small bit of momentum on it.',
    stub: "wait, we might be the same person — i'm way too into that too" },

  // --- DEEPEN: build trust + let chemistry show ---
  { id: 'callback', name: 'Callback', phase: 'deepen',
    intent: 'Reference something they said earlier to prove you were paying attention.',
    stub: "going back to what you said earlier — that actually stuck with me" },
  { id: 'earned_vulnerability', name: 'Earned vulnerability', phase: 'deepen',
    intent: 'Share one small genuine thing about yourself to deepen trust — not oversharing.',
    stub: "honestly? i don't usually admit this on a first date, but…" },
  { id: 'playful_tease', name: 'Playful tease', phase: 'deepen',
    intent: 'Land a light, warm tease that flirts without ever being mean.',
    stub: "oh you're trouble — i can already tell, and i'm not mad about it" },
  { id: 'values_probe', name: 'Values probe', phase: 'deepen',
    intent: 'Gently surface what they actually want (consistency vs excitement, etc.) without an interrogation.',
    stub: "what are you actually looking for here — like, honestly?" },

  // --- RESOLVE: read the room and land it ---
  { id: 'respect_dealbreaker', name: 'Respect a dealbreaker', phase: 'resolve',
    intent: 'If a genuine values mismatch surfaces, name it honestly and kindly instead of steamrolling.',
    stub: "that's fair — we might just want different things, and that's okay" },
  { id: 'escalate_interest', name: 'Escalate interest', phase: 'resolve',
    intent: "If it's genuinely clicking, make one light, concrete bid toward seeing them again.",
    stub: "i'd actually want to do this again — same time next week?" },
  { id: 'graceful_close', name: 'Graceful close', phase: 'resolve',
    intent: 'End warmly and cleanly whether or not there was a spark — zero ghosting energy.',
    stub: "this was genuinely nice — really glad we did this" },
];

const BY_PHASE = SKILLS.reduce((m, s) => { (m[s.phase] = m[s.phase] || []).push(s); return m; }, {});

// Small deterministic RNG so selection varies per user/candidate but stays testable.
function seedFrom(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function pickOne(arr, r) { return arr[Math.floor(r() * arr.length)]; }

/* ---------- self-improvement: learn which skills lead to matches ----------
   A global signal across ALL agents (so it works even before any single user
   has much history). Smoothed match-rate (Bayesian) so a skill used once with
   a lucky match doesn't dominate: score = (matches + 1) / (uses + 2). */
// Aggregate match-rate across ALL users — used ONLY for the owner dashboard's
// analytics view. It never influences how any agent picks skills, so agents
// never converge to a common style.
function globalRate(id) {
  const s = store.get(STATS_NS, id) || { uses: 0, matches: 0 };
  return (s.matches + 1) / (s.uses + 2);
}
// PER-USER score: an agent learns PURELY from its own person's dates. No global
// blend — so each agent develops its own unique style (like a real person), and
// two agents never drift toward the same moves. A brand-new agent scores every
// skill ~0.5 (it explores), then personalizes as its own history accumulates.
function skillScore(id, uid) {
  if (!uid) return globalRate(id); // dashboard-only aggregate; not used for selection
  const u = store.get(USTATS_NS, ukey(uid, id)) || { uses: 0, matches: 0 };
  return (u.matches + 1) / (u.uses + 2);
}
// After a date, credit the deployed skills with the outcome. Per-user stats
// drive that agent's future picks (uniqueness); the global tally is kept only
// so the OWNER can see aggregate trends on the dashboard — it steers nothing.
function recordOutcome(uid, skills, matched) {
  for (const sk of (skills || [])) {
    const id = sk && sk.id; if (!id) continue;
    if (uid) {
      const u = store.get(USTATS_NS, ukey(uid, id)) || { uses: 0, matches: 0 };
      u.uses += 1; if (matched) u.matches += 1;
      store.set(USTATS_NS, ukey(uid, id), u);
    }
    const g = store.get(STATS_NS, id) || { uses: 0, matches: 0 }; // owner analytics only
    g.uses += 1; if (matched) g.matches += 1;
    store.set(STATS_NS, id, g);
  }
}
// Weighted pick: better skills are likelier, but every skill keeps a real
// chance (exploration) so the agent never stops trying the full repertoire.
function weightedPick(pool, r, uid) {
  if (!pool.length) return null;
  const weights = pool.map((s) => 0.15 + skillScore(s.id, uid)); // floor keeps exploration alive
  const total = weights.reduce((a, b) => a + b, 0);
  let t = r() * total;
  for (let i = 0; i < pool.length; i++) { t -= weights[i]; if (t <= 0) return pool[i]; }
  return pool[pool.length - 1];
}
// Observability (for a dashboard): skills ranked by learned match-rate.
function statsSummary() {
  return SKILLS.map((s) => {
    const st = store.get(STATS_NS, s.id) || { uses: 0, matches: 0 };
    return { id: s.id, name: s.name, phase: s.phase, uses: st.uses, matches: st.matches, score: Number(skillScore(s.id).toFixed(3)) };
  }).sort((a, b) => b.score - a.score);
}

/* Choose a skill for each phase of the date's arc, biased away from skills the
   agent has recently leaned on (light anti-repetition via the SOUL memory).
   ctx: { candidate } optional. Returns an ordered array [open, deepen, resolve]. */
function pickSkills(soul, ctx) {
  ctx = ctx || {};
  const uid = (soul && soul.userId) || 'anon';
  const candKey = (ctx.candidate && (ctx.candidate.agentId || ctx.candidate.initial)) || '';
  const recent = new Set(((soul && soul.usedSkills) || []).slice(-4));
  const r = rng(seedFrom(uid + '|' + candKey + '|' + (((soul && soul.episodes) || []).length)));

  return ['open', 'deepen', 'resolve'].map((phase) => {
    const pool = BY_PHASE[phase] || [];
    const fresh = pool.filter((s) => !recent.has(s.id));
    // Bias toward skills that have worked for THIS agent's own person before,
    // while keeping exploration so it never stops developing its own style.
    return weightedPick(fresh.length ? fresh : pool, r, uid);
  });
}

/* Prompt block: tells the writer to actually deploy these moves across the arc. */
function renderSkillKit(skills) {
  if (!skills || !skills.length) return '';
  const lines = skills.map((s) => '- ' + s.name + ': ' + s.intent);
  return 'DEPLOY THESE MOVES naturally across the date (open -> deepen -> resolve), never announcing them:\n' + lines.join('\n');
}

/* Deterministic stub lines (used when Claude is unavailable) so even the free
   path shows the skills in action. */
function stubLinesFor(skills) {
  return (skills || []).map((s) => s.stub).filter(Boolean);
}

/* Record which skills were deployed so future dates vary + so we can later
   learn which skills correlate with matches. Best-effort; never throws. */
function recordUsed(soul, skills) {
  if (!soul || !Array.isArray(skills)) return soul;
  soul.usedSkills = [...((soul.usedSkills) || []), ...skills.map((s) => s.id)].slice(-24);
  return soul;
}

module.exports = { SKILLS, pickSkills, renderSkillKit, stubLinesFor, recordUsed, recordOutcome, skillScore, statsSummary };
