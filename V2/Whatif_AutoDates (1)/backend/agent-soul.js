/* ============================================================
   Dateify — Agent SOUL (per-user living memory)
   ------------------------------------------------------------
   Inspired by the Hermes / "AI Surfer" agent-memory pattern, adapted
   for a dating agent that must be a FAITHFUL, NON-REPETITIVE reflection
   of one real human on every virtual date.

   Three memory layers, mirroring Hermes:
     1. SOUL (frozen identity)  — who the user is: appearance, voice,
        personality, preferred type. Compiled at onboarding and stored
        in the `agents` record (see matchmaking.registerAgent + the
        compiled memory.md). This module READS that, never overwrites it.
     2. MEMORY (accumulating)   — durable facts the agent LEARNS about the
        user over time (`soul.learned`). Grows after every date/chat via
        the reflection "nudge" — this is what makes the agent get better.
     3. EPISODES (session log)  — every past date: who, what topics, which
        opener lines were used, the verdict. Powers anti-repetition and
        continuity so no two dates ever start or sound the same.

   Everything is keyed by the same bucketId the rest of the backend uses
   (real userId when authed, hashed-IP anon id otherwise), and persisted
   through the existing file/JSON store (swap for Postgres at scale with
   no call-site change).
   ============================================================ */
'use strict';

const store = require('./store');

const NS = 'soul';
const MAX_LEARNED = 40;
const MAX_EPISODES = 50;
const MAX_USED_OPENERS = 40;
const MAX_USED_TOPICS = 60;

const STOPWORDS = new Set((
  'the a an and or but if then so to of in on at for with your you i me my we us our they them their this that ' +
  'is are was were be been being do does did have has had will would can could should it its as not no yes ok okay ' +
  'hey hi hello haha lol just like really actually honestly maybe well what who when where why how about im dont ' +
  'cant wont gonna wanna got get gets a lot some any all one two too very much more most here there now today'
).split(/\s+/));

function now() { return Date.now(); }

function freshSoul(userId) {
  return { userId, learned: [], episodes: [], usedOpeners: [], usedTopics: [], createdAt: now(), updatedAt: now() };
}

function getSoul(userId) {
  const s = store.get(NS, userId);
  if (!s) return freshSoul(userId);
  return Object.assign(freshSoul(userId), s);
}

function saveSoul(soul) {
  soul.updatedAt = now();
  store.set(NS, soul.userId, soul);
  return soul;
}

/* ---------- topic / opener extraction (cheap + deterministic) ---------- */
function extractTopics(text) {
  const words = String(text || '').toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/);
  const out = [];
  for (const w of words) {
    if (w.length < 4 || STOPWORDS.has(w)) continue;
    if (!out.includes(w)) out.push(w);
  }
  return out;
}

function openerLinesOf(exchange) {
  // The first thing each side actually says — these are the lines that must
  // never repeat across dates (the "same opener" complaint).
  const lines = Array.isArray(exchange) ? exchange : [];
  const firstThem = lines.find(l => l && l.from === 'them');
  const firstYou = lines.find(l => l && l.from === 'you');
  return [firstThem && firstThem.text, firstYou && firstYou.text].filter(Boolean).map(t => String(t).trim());
}

function uniqCap(arr, cap) { return [...new Set(arr.filter(Boolean))].slice(-cap); }

/* ---------- episodic record (called after every date) ---------- */
function recordEpisode(userId, candidate, data) {
  const soul = getSoul(userId);
  const exchange = (data && data.exchange) || [];
  const openers = openerLinesOf(exchange);
  const allText = exchange.map(l => l && l.text).join(' ');
  const topics = extractTopics(allText).slice(0, 8);

  soul.episodes.push({
    with: (candidate && (candidate.initial || candidate.name)) || '?',
    agentId: (candidate && candidate.agentId) || null,   // real match id → feedback can credit this date
    withTraits: (candidate && candidate.traits) || [],
    topics,
    openers,
    skills: (data && data.skillsUsed) || [],             // skill ids deployed → re-credited on human verdict
    compatibility: (data && data.compatibility) || null,
    reason: (data && data.reason) || '',
    humanVerdict: null,                                  // 'approve' | 'pass' once the real user weighs in
    at: now(),
  });
  soul.episodes = soul.episodes.slice(-MAX_EPISODES);
  soul.usedOpeners = uniqCap([...soul.usedOpeners, ...openers], MAX_USED_OPENERS);
  soul.usedTopics = uniqCap([...soul.usedTopics, ...topics], MAX_USED_TOPICS);
  return saveSoul(soul);
}

/* Human-in-the-loop: the real user approved or passed a delivered match. Mark
   the matching episode with the verdict and return { skills, approved, reason }
   so the caller can re-credit the skills that were actually deployed on that
   date with the REAL outcome (instead of the agent's self-scored guess).
   Returns null if no episode for that match is found. */
function recordHumanFeedback(userId, matchAgentId, verdict) {
  if (!userId || !matchAgentId) return null;
  const approved = verdict === 'approve' || verdict === 'like' || verdict === true;
  const soul = getSoul(userId);
  // Most recent date with this match wins (episodes are chronological).
  let ep = null;
  for (let i = soul.episodes.length - 1; i >= 0; i--) {
    if (soul.episodes[i].agentId === matchAgentId) { ep = soul.episodes[i]; break; }
  }
  if (!ep) return null;
  ep.humanVerdict = approved ? 'approve' : 'pass';
  saveSoul(soul);
  return { skills: ep.skills || [], approved, reason: ep.reason || '', with: ep.with };
}

/* Seed durable facts from the calibration-chat personality profile so the agent
   is grounded from its FIRST date, not only after dates accumulate. */
function seedFromProfile(userId, profile) {
  if (!profile || typeof profile !== 'object') return getSoul(userId);
  const facts = [];
  const clean = (x) => String(x || '').trim();
  for (const topic of (profile.talks_about || []).slice(0, 5)) {
    const t = clean(topic); if (t) facts.push('lights up talking about ' + t);
  }
  if (profile.voice) facts.push('conversational voice: ' + clean(profile.voice));
  for (const trait of (profile.traits || []).slice(0, 5)) {
    const t = clean(trait); if (t) facts.push('comes across as ' + t);
  }
  // Deeper absorption: values, style, dealbreakers, and — critically — what
  // they want in a partner, so the agent screens matches for the real person.
  for (const v of (profile.values || []).slice(0, 5)) {
    const t = clean(v); if (t) facts.push('deeply values ' + t);
  }
  if (profile.communication_style) facts.push('communicates in a ' + clean(profile.communication_style) + ' way');
  if (profile.emotional_style) facts.push('emotionally: ' + clean(profile.emotional_style));
  if (profile.lifestyle) facts.push('lifestyle: ' + clean(profile.lifestyle));
  for (const d of (profile.dealbreakers || []).slice(0, 4)) {
    const t = clean(d); if (t) facts.push('dealbreaker: ' + t);
  }
  const lf = (profile.looking_for && typeof profile.looking_for === 'object') ? profile.looking_for : {};
  if (lf.intent) facts.push('looking for: ' + clean(lf.intent));
  if (Array.isArray(lf.partner_traits) && lf.partner_traits.length) facts.push('wants a partner who is ' + lf.partner_traits.map(clean).filter(Boolean).join(', '));
  if (Array.isArray(lf.partner_values) && lf.partner_values.length) facts.push('wants a partner who values ' + lf.partner_values.map(clean).filter(Boolean).join(', '));
  if (lf.dynamic) facts.push('wants a relationship that is ' + clean(lf.dynamic));
  return addLearned(userId, facts);
}

function addLearned(userId, facts) {
  if (!Array.isArray(facts) || !facts.length) return getSoul(userId);
  const soul = getSoul(userId);
  const have = new Set(soul.learned.map(f => String(f.fact || '').toLowerCase()));
  for (const raw of facts) {
    const fact = String(raw || '').trim().slice(0, 160);
    if (fact.length < 6 || have.has(fact.toLowerCase())) continue;
    have.add(fact.toLowerCase());
    soul.learned.push({ fact, at: now() });
  }
  soul.learned = soul.learned.slice(-MAX_LEARNED);
  return saveSoul(soul);
}

/* ---------- prompt context builders ---------- */

/* The rich, grounded picture of the user, merged from the compiled agent
   record (server source of truth) + whatever the client passed. The agent
   record always wins for the stable signals; the client `you` fills gaps. */
function loadAgentContext(userId, clientYou) {
  const agent = store.get('agents', userId) || {};
  const you = (clientYou && typeof clientYou === 'object') ? clientYou : {};
  const personality = agent.personality || {};
  return {
    summary: you.summary || personality.summary || agent.summary || '',
    voice: agent.voice || you.voice || '',
    traits: (agent.traits && agent.traits.length ? agent.traits : you.traits) || [],
    talks_about: you.talks_about || personality.talks_about || [],
    appearance: agent.appearance || null,
    preferredType: agent.preferredType || null,
    gender: agent.gender || null,
    hasMemory: !!agent.memory,
  };
}

/* Block injected into every agent prompt: who the user really is. This is what
   stops the agent being "dumb" — it now speaks from the full onboarding signal,
   not a one-line summary. */
function identityBlock(ctx, soul) {
  const lines = ["WHO YOU ARE (speak and react exactly as this real person — represent, never embellish):"];
  if (ctx.summary) lines.push('- Summary: ' + ctx.summary);
  if (ctx.voice) lines.push('- Voice/tone: ' + ctx.voice + ' (mirror this exactly)');
  if (ctx.traits && ctx.traits.length) lines.push('- Traits: ' + ctx.traits.join(', '));
  if (ctx.talks_about && ctx.talks_about.length) lines.push('- Lights up about: ' + ctx.talks_about.join(', '));
  if (ctx.appearance) {
    const a = ctx.appearance;
    const look = [a.hair && ('hair ' + a.hair), a.build && ('build ' + a.build), a.style && ('style ' + a.style), a.complexion && ('complexion ' + a.complexion)].filter(Boolean).join('; ');
    if (look) lines.push('- Appearance: ' + look);
  }
  if (ctx.preferredType) {
    const t = ctx.preferredType;
    const pref = [t.hair && ('hair ' + t.hair), t.build && ('build ' + t.build), t.vibe && ('vibe ' + t.vibe), t.style && ('style ' + t.style)].filter(Boolean).join('; ');
    if (pref) lines.push('- Attracted to (preferred type): ' + pref);
  }
  const learned = (soul && soul.learned) || [];
  if (learned.length) {
    lines.push('\nLEARNED ABOUT YOU (from past dates — stay consistent with these):');
    learned.slice(-12).forEach(f => lines.push('- ' + f.fact));
  }
  return lines.join('\n');
}

/* Block that enforces variety: the agent is told exactly what it has already
   said / talked about so it never repeats an opener or rehashes a topic. */
function antiRepeatBlock(soul) {
  if (!soul) return '';
  const openers = (soul.usedOpeners || []).slice(-12);
  const topics = (soul.usedTopics || []).slice(-18);
  if (!openers.length && !topics.length) return '';
  const lines = ['\nDO NOT REPEAT YOURSELF — this user has dated before:'];
  if (openers.length) {
    lines.push('- Already-used opening lines (find a COMPLETELY different way to start, new angle, new wording):');
    openers.forEach(o => lines.push('   · "' + o + '"'));
  }
  if (topics.length) {
    lines.push('- Topics already covered (lead with something fresh; only revisit if it deepens naturally): ' + topics.join(', '));
  }
  return lines.join('\n');
}

/* Recent episodes for continuity ("last time you clicked with someone bookish"). */
function continuityBlock(soul) {
  const eps = (soul && soul.episodes) || [];
  if (!eps.length) return '';
  const recent = eps.slice(-3).map(e =>
    '- met ' + e.with + ' (' + (e.withTraits || []).slice(0, 2).join('/') + '): ' + (e.compatibility != null ? e.compatibility + '% — ' : '') + (e.reason || ''));
  return '\nRECENT DATES (for your continuity, do not mention these to the new person):\n' + recent.join('\n');
}

/* The full system addition for a café date: identity + anti-repeat + continuity. */
function dateContext(userId, clientYou) {
  const soul = getSoul(userId);
  const ctx = loadAgentContext(userId, clientYou);
  return [identityBlock(ctx, soul), antiRepeatBlock(soul), continuityBlock(soul)].filter(Boolean).join('\n');
}

/* Person B grounding for a two-agent date: the MATCH's real identity, built
   from THEIR stored agent record + what their agent has learned about them.
   Phrased in the second person because, in the simulation, Person B must speak
   AS themselves — so the date is two real reflections talking, not one side
   improvising the other from a thin trait list. Returns '' for a synthetic
   candidate (no real userId), so the caller falls back to the trait sketch. */
function partnerBlock(matchUserId) {
  if (!matchUserId) return '';
  const agent = store.get('agents', matchUserId);
  if (!agent) return '';
  const soul = getSoul(matchUserId);
  const ctx = loadAgentContext(matchUserId, null);
  const lines = ['PERSON B — the match (speak and react exactly as this real person; you are a faithful reflection of them, never a generic date):'];
  if (ctx.summary) lines.push('- Summary: ' + ctx.summary);
  if (ctx.voice) lines.push('- Voice/tone: ' + ctx.voice + ' (mirror this exactly)');
  if (ctx.traits && ctx.traits.length) lines.push('- Traits: ' + ctx.traits.join(', '));
  if (ctx.talks_about && ctx.talks_about.length) lines.push('- Lights up about: ' + ctx.talks_about.join(', '));
  if (ctx.appearance) {
    const a = ctx.appearance;
    const look = [a.hair && ('hair ' + a.hair), a.build && ('build ' + a.build), a.style && ('style ' + a.style)].filter(Boolean).join('; ');
    if (look) lines.push('- Appearance: ' + look);
  }
  const learned = (soul && soul.learned) || [];
  if (learned.length) {
    lines.push('- Known about them (from their own past dates): ' + learned.slice(-6).map(f => f.fact).join('; '));
  }
  return lines.join('\n');
}

/* Lighter context for the calibration chat (identity + anti-repeat openers). */
function chatContext(userId, clientPersona) {
  const soul = getSoul(userId);
  const ctx = loadAgentContext(userId, clientPersona);
  return [identityBlock(ctx, soul), antiRepeatBlock(soul)].filter(Boolean).join('\n');
}

/* ---------- reflection "nudge" (continual learning) ---------- */
/* After a date, extract durable new facts about the USER from how their agent
   spoke + how the date went, and persist them. Mirrors Hermes' periodic nudge:
   the agent decides what is worth remembering. Async + best-effort. */
async function reflect(anthropic, model, userId, candidate, data) {
  if (!anthropic) return;
  const exchange = (data && data.exchange) || [];
  const youLines = exchange.filter(l => l && l.from === 'you').map(l => l.text).join('\n');
  if (!youLines.trim()) return;
  try {
    const msg = await anthropic.messages.create({
      model,
      max_tokens: 220,
      system: 'You maintain a durable memory of ONE dating-app user, learning from what their AI agent said on a date. ' +
        'Extract only NEW, durable, specific facts about the USER (preferences, values, humor, dealbreakers, interests) — ' +
        'not about the date or the other person, not generic fluff. Return STRICT JSON only.',
      messages: [{ role: 'user', content:
        'The user\'s agent said these lines on a date (verdict: ' + ((data && data.compatibility) || '?') + '%, ' + ((data && data.reason) || '') + '):\n' +
        youLines + '\n\nReturn JSON: {"facts": string[0-3 short durable facts about the user, e.g. "values consistency over excitement", "lights up talking about cooking"]}' }]
    });
    const raw = (msg.content[0] && msg.content[0].text) || '';
    const parsed = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1));
    if (parsed && Array.isArray(parsed.facts)) addLearned(userId, parsed.facts);
  } catch (e) { /* best-effort; never block the response */ }
}

function scheduleReflect(anthropic, model, userId, candidate, data) {
  if (!anthropic) return;
  setImmediate(() => { reflect(anthropic, model, userId, candidate, data).catch(() => {}); });
}

/* ---------- SOUL.md render (for a "your agent's brain" view / graphify) ---------- */
function buildSoulMarkdown(userId, clientYou) {
  const soul = getSoul(userId);
  const ctx = loadAgentContext(userId, clientYou);
  const a = ctx.appearance || {};
  const t = ctx.preferredType || {};
  const ts = new Date().toISOString().slice(0, 10);
  return `# SOUL.md — ${userId}
_Living memory. Compiled identity + everything the agent has learned. Updated ${ts}._

## Identity
- voice: ${ctx.voice || '—'}
- traits: ${(ctx.traits || []).join(', ') || '—'}
- lights up about: ${(ctx.talks_about || []).join(', ') || '—'}

## Appearance
${Object.entries(a).map(([k, v]) => `- ${k}: ${v}`).join('\n') || '- (none)'}

## Preferred type
${Object.entries(t).map(([k, v]) => `- ${k}: ${v}`).join('\n') || '- (none)'}

## Learned (grows over time)
${(soul.learned || []).map(f => `- ${f.fact}`).join('\n') || '- (nothing yet)'}

## Date history
${(soul.episodes || []).slice(-10).map(e => `- ${e.with}: ${e.compatibility != null ? e.compatibility + '% — ' : ''}${e.reason || ''}`).join('\n') || '- (no dates yet)'}
`;
}

function getStats(userId) {
  const soul = getSoul(userId);
  return {
    learned: (soul.learned || []).length,
    episodes: (soul.episodes || []).length,
    usedOpeners: (soul.usedOpeners || []).length,
    usedTopics: (soul.usedTopics || []).length,
    updatedAt: soul.updatedAt,
  };
}

module.exports = {
  getSoul, recordEpisode, recordHumanFeedback, addLearned, seedFromProfile, loadAgentContext,
  dateContext, chatContext, partnerBlock, antiRepeatBlock, identityBlock,
  reflect, scheduleReflect, buildSoulMarkdown, getStats,
};
