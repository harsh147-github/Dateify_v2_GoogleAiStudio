/* ============================================================
   Dateify — matching engine + SOUL tests (node:test, no deps)
   ------------------------------------------------------------
   Covers the core of what the app IS: the global matching pipeline
   and the per-user agent memory (SOUL). These protect "the app does
   what it's designed for" — and the privacy boundary between users.

   Run: npm test
   ============================================================ */
'use strict';

const os = require('os');
const path = require('path');
process.env.DATEIFY_DATA_DIR = path.join(os.tmpdir(), 'dateify-engine-test-' + process.pid);

const test = require('node:test');
const assert = require('node:assert');

const store = require('../store');
const mm = require('../matchmaking');
const soul = require('../agent-soul');

function resetAgents() { for (const k of store.keys('agents')) store.del('agents', k); }

const MALE = { userId: 'u_me', gender: 'male', traits: ['foodie', 'artsy', 'bookish'],
  preferredType: { hair: 'dark', build: 'athletic' }, appearance: { hair: 'brown', build: 'athletic', attractiveness_index: 0.7 } };
const FEMALE = { userId: 'u_her', gender: 'female', traits: ['foodie', 'artsy', 'bookish'],
  preferredType: { hair: 'brown', build: 'athletic' }, appearance: { hair: 'dark', build: 'athletic', attractiveness_index: 0.7 } };

/* ---------- scoreCompatibility ---------- */
test('compatibility: more shared traits scores higher, always within [20,99]', () => {
  const a = { traits: ['x', 'y', 'z'] };
  const near = mm.scoreCompatibility(a, { traits: ['x', 'y', 'z'] });
  const far = mm.scoreCompatibility(a, { traits: ['p', 'q'] });
  assert.ok(near > far, 'overlapping traits must beat disjoint');
  for (const s of [near, far]) { assert.ok(s >= 20 && s <= 99, 'score in range: ' + s); }
});

test('compatibility is deterministic (no RNG) — same inputs, same score', () => {
  const s1 = mm.scoreCompatibility(MALE, FEMALE);
  const s2 = mm.scoreCompatibility(MALE, FEMALE);
  assert.equal(s1, s2);
});

test('compatibility: a candidate matching "what they want in a partner" scores higher', () => {
  const seeker = { traits: ['calm'], lookingFor: { partner_traits: ['ambitious', 'funny', 'kind'] } };
  const onTarget = { traits: ['ambitious', 'funny', 'kind'] };
  const offTarget = { traits: ['lazy', 'blunt'] };
  assert.ok(mm.scoreCompatibility(seeker, onTarget) > mm.scoreCompatibility(seeker, offTarget),
    'a partner who is what the user wants must outscore one who is not');
});

test('compatibility: shared core values raise the score', () => {
  const a = { traits: ['x'], values: ['loyalty', 'ambition', 'family'] };
  const shared = { traits: ['x'], values: ['loyalty', 'ambition'] };
  const none = { traits: ['x'], values: ['status', 'novelty'] };
  assert.ok(mm.scoreCompatibility(a, shared) > mm.scoreCompatibility(a, none),
    'shared values must beat clashing values');
});

/* ---------- daily match(es) of the day (Stage 6) ---------- */
test('getDailyMatches: many dates → only the top N, deduped by candidate', () => {
  for (const k of store.keys('matches')) store.del('matches', k);
  const u = 'u_daily';
  // three candidates today; X dated twice (keep the stronger 91, not 60)
  mm.recordMatch(u, { agentId: 'X', initial: 'X' }, 60, 'ok');
  mm.recordMatch(u, { agentId: 'X', initial: 'X' }, 91, 'great');
  mm.recordMatch(u, { agentId: 'Y', initial: 'Y' }, 85, 'good');
  mm.recordMatch(u, { agentId: 'Z', initial: 'Z' }, 70, 'meh');
  const d = mm.getDailyMatches(u, 2);
  assert.equal(d.matches.length, 2, 'delivers at most the cap');
  assert.equal(d.matches[0].withAgentId, 'X', 'strongest first');
  assert.equal(d.matches[0].vibe, 91, 'keeps the best date with a repeat candidate');
  assert.equal(d.matches[1].withAgentId, 'Y', 'second strongest next');
  assert.ok(d.consideredToday >= 3);
});

/* ---------- human feedback loop (keystone) ---------- */
test('human feedback: re-credits the exact date and marks the episode', () => {
  const uid = 'u_feedback';
  soul.recordEpisode(uid, { agentId: 'M1', initial: 'M', traits: ['x'] },
    { compatibility: 82, reason: 'real spark', skillsUsed: ['genuine_curiosity', 'callback'] });
  const fb = soul.recordHumanFeedback(uid, 'M1', 'approve');
  assert.ok(fb, 'finds the date with that match');
  assert.deepEqual(fb.skills, ['genuine_curiosity', 'callback'], 'returns the deployed skills to re-credit');
  assert.equal(fb.approved, true);
  const ep = soul.getSoul(uid).episodes.find((e) => e.agentId === 'M1');
  assert.equal(ep.humanVerdict, 'approve', 'the episode records the human verdict');
  assert.equal(soul.recordHumanFeedback(uid, 'NOPE', 'pass'), null, 'unknown match → null');
});

/* ---------- runMatchPipeline ---------- */
test('pipeline: surfaces a compatible opposite-gender real agent, 3 stages', () => {
  resetAgents();
  mm.registerAgent(MALE);
  mm.registerAgent(FEMALE);
  const res = mm.runMatchPipeline('u_me');
  assert.equal(res.stages.length, 3, 'Hinge-style 3-stage funnel');
  assert.ok(res.queue.length >= 1);
  assert.equal(res.queue[0].agentId, 'u_her', 'the highly-compatible real agent leads the queue');
  assert.equal(res.queue[0].real, true);
});

test('pipeline: same-gender agents are filtered out (opposite-gender only)', () => {
  resetAgents();
  mm.registerAgent(MALE);
  mm.registerAgent({ userId: 'u_dude', gender: 'male', traits: ['foodie'], appearance: { hair: 'dark' } });
  const res = mm.runMatchPipeline('u_me');
  // no real male should appear for a male user; only the synthetic fallback
  assert.ok(res.queue.every(c => c.agentId !== 'u_dude'));
});

test('pipeline: empty opposite-gender pool falls back to synthetic (never empty)', () => {
  resetAgents();
  mm.registerAgent({ userId: 'u_solo', gender: 'male', traits: ['foodie'], appearance: { hair: 'dark' } });
  const res = mm.runMatchPipeline('u_solo');
  assert.ok(res.queue.length >= 1, 'experience is never empty');
  assert.ok(res.queue.some(c => c.real === false), 'fallback candidates are flagged synthetic');
});

/* ---------- pickCandidate + privacy boundary ---------- */
test('pickCandidate: returns an opposite-gender real agent, excludes self', () => {
  resetAgents();
  mm.registerAgent(MALE);
  mm.registerAgent(FEMALE);
  const c = mm.pickCandidate('u_me', {});
  assert.ok(c, 'a candidate exists');
  assert.equal(c.agentId, 'u_her');
  assert.equal(c.gender, 'female');
});

test('PRIVACY: a candidate exposed to another user leaks no contact/identity', () => {
  resetAgents();
  mm.registerAgent(MALE);
  mm.registerAgent(Object.assign({}, FEMALE, { identifier: 'her@example.com', phone: '+15550000', memory: 'secret notes', personality: { summary: 'private' } }));
  const c = mm.pickCandidate('u_me', {});
  for (const leak of ['identifier', 'phone', 'email', 'name', 'memory', 'personality']) {
    assert.ok(!(leak in c), 'public candidate must NOT expose ' + leak);
  }
});

test('pickCandidate: returns null when no opposite-gender agent exists', () => {
  resetAgents();
  mm.registerAgent({ userId: 'u_only', gender: 'female', traits: ['x'] });
  assert.equal(mm.pickCandidate('u_only', {}), null);
});

/* ---------- SOUL: anti-repetition + learning ---------- */
test('SOUL: records episode openers/topics and enforces anti-repetition', () => {
  const uid = 'soul_user_' + Date.now();
  const data = { compatibility: 80, reason: 'easy banter',
    exchange: [{ from: 'them', text: 'hey you actually showed up' }, { from: 'you', text: 'guilty, better in person' },
               { from: 'them', text: 'what is your ideal sunday' }] };
  soul.recordEpisode(uid, { initial: 'M', traits: ['bookish'] }, data);
  const ctx = soul.dateContext(uid, {});
  assert.match(ctx, /DO NOT REPEAT/, 'anti-repeat block is injected once a date has happened');
  assert.ok(ctx.includes('hey you actually showed up'), 'used opener is remembered to avoid reuse');
  const stats = soul.getStats(uid);
  assert.equal(stats.episodes, 1);
  assert.ok(stats.usedOpeners >= 1);
});

test('SOUL: learned facts dedupe and cap, and feed the identity block', () => {
  const uid = 'soul_learn_' + Date.now();
  soul.addLearned(uid, ['values consistency over excitement', 'values consistency over excitement', 'loves cooking']);
  const s = soul.getSoul(uid);
  const facts = s.learned.map(f => f.fact);
  assert.equal(facts.filter(f => f === 'values consistency over excitement').length, 1, 'duplicate facts are deduped');
  assert.ok(facts.includes('loves cooking'));
  // overflow many facts -> capped at MAX_LEARNED (40)
  soul.addLearned(uid, Array.from({ length: 60 }, (_, i) => 'fact number ' + i));
  assert.ok(soul.getSoul(uid).learned.length <= 40, 'learned memory is bounded');
});
