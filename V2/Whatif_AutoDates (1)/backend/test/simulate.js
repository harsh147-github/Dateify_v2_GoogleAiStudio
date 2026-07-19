/* ============================================================
   Dateify — multi-user global simulation / stress harness
   ------------------------------------------------------------
   Simulates N real users (default 30) all living on the SAME global
   server: each compiles an agent into the shared pool, runs the real
   3-stage match pipeline, and their agent goes on café dates with OTHER
   users' agents. Exercises exactly what a single phone cannot:

     • the shared global pool (matchmaking registry)
     • the plan-based 3-stage match engine (physical → personality → elite)
     • per-user SOUL (episodes, learning, anti-repetition) across many agents
     • cross-user integrity (no self-match, no same-gender, mutual matches)
     • the privacy boundary at scale (no identity leaks between users)

   Uses the REAL engine (matchmaking.scoreCompatibility / runMatchPipeline)
   and the REAL SOUL module. The conversation text is the deterministic
   mock (no Claude cost) — but every score, filter, match decision, and
   memory write is the real production code path.

   Run:  node test/simulate.js [N] [datesPerUser]
   ============================================================ */
'use strict';

const os = require('os');
const path = require('path');
process.env.DATEIFY_DATA_DIR = path.join(os.tmpdir(), 'dateify-sim-' + process.pid);

const mm = require('./../matchmaking');
const soul = require('./../agent-soul');

const N = Math.max(2, Number(process.argv[2]) || 30);
const DATES_PER_USER = Math.max(1, Number(process.argv[3]) || 6);
const MATCH_THRESHOLD = 78; // same as server.js generateDate

const TRAITS = ['adventurous', 'bookish', 'foodie', 'gym-rat', 'artsy', 'sarcastic', 'ambitious', 'goofy', 'chill', 'creative', 'introverted', 'spontaneous'];
const HAIR = ['dark', 'brown', 'black', 'blonde', 'auburn'];
const BUILD = ['athletic', 'slim', 'average', 'curvy', 'stocky'];
const STYLE = ['smart-casual', 'streetwear', 'classic', 'sporty', 'artsy'];
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const pickN = (a, n) => { const s = new Set(); while (s.size < n) s.add(pick(a)); return [...s]; };

function makeUser(i) {
  const gender = i % 2 === 0 ? 'male' : 'female';
  return {
    userId: 'sim_u' + i,
    identifier: 'user' + i + '@sim.test',      // PII that must NEVER leak to a candidate
    phone: '+15550' + String(1000 + i),
    gender,
    age: 22 + (i % 12),
    traits: pickN(TRAITS, 3 + (i % 2)),
    voice: pick(['warm', 'playful', 'dry', 'earnest']),
    appearance: { hair: pick(HAIR), build: pick(BUILD), style: pick(STYLE), attractiveness_index: 0.4 + (i % 6) / 10 },
    preferredType: { hair: pick(HAIR), build: pick(BUILD), vibe: pick(['warm', 'confident', 'funny']) },
    persona: { initial: String.fromCharCode(65 + (i % 26)) },
  };
}

// Deterministic "date" using the REAL compatibility score; produces the same
// exchange shape server.js records, so SOUL anti-repetition is exercised.
function simulateDate(me, cand) {
  const compatibility = mm.scoreCompatibility(me, cand);
  const exchange = [
    { from: 'them', text: 'hey ' + (cand.persona ? '' : '') + 'you actually showed up, round ' + Math.floor(Math.random() * 1000) },
    { from: 'you', text: 'guilty — ' + pick(me.traits) + ' energy today, ' + Math.floor(Math.random() * 1000) },
    { from: 'them', text: 'what do you do for fun, ' + pick(TRAITS) + '?' },
    { from: 'you', text: 'mostly ' + pick(me.traits) + ' stuff, you?' },
  ];
  return { exchange, compatibility, reason: 'sim ' + pick(['spark', 'clicked', 'meh', 'aligned']), verdict: compatibility >= MATCH_THRESHOLD ? 'match' : 'pass' };
}

function main() {
  const t0 = Date.now();
  const users = Array.from({ length: N }, (_, i) => makeUser(i));

  // ---- Phase 1: everyone compiles into the global pool ----
  for (const u of users) mm.registerAgent(u);
  const poolSize = mm.poolSize();
  const males = users.filter(u => u.gender === 'male').length;

  // ---- Phase 2: run the real match pipeline for each user ----
  let realCandTotal = 0, usersWithRealCand = 0, syntheticFallbacks = 0, queueTotal = 0;
  for (const u of users) {
    const res = mm.runMatchPipeline(u.userId);
    queueTotal += res.queue.length;
    const reals = res.queue.filter(c => c.real).length;
    realCandTotal += reals;
    if (reals > 0) usersWithRealCand++;
    if (res.queue.some(c => c.real === false)) syntheticFallbacks++;
  }

  // ---- Phase 3: everyone goes on DATES_PER_USER dates ----
  const problems = [];
  let dates = 0, matches = 0, selfMatch = 0, sameGender = 0, privacyLeaks = 0;
  const compats = [];
  const matchedPairs = new Set();
  for (const u of users) {
    for (let d = 0; d < DATES_PER_USER; d++) {
      const cand = mm.pickCandidate(u.userId, {});
      if (!cand) { problems.push('no candidate for ' + u.userId + ' (pool too small for gender)'); continue; }

      // privacy boundary: the candidate view must never carry PII
      for (const leak of ['identifier', 'phone', 'email']) if (leak in cand) privacyLeaks++;
      if (cand.agentId === u.userId) selfMatch++;
      const candUser = users.find(x => x.userId === cand.agentId);
      if (candUser && candUser.gender === u.gender) sameGender++;

      const data = simulateDate(u, cand);
      dates++;
      compats.push(data.compatibility);
      if (data.verdict === 'match') {
        matches++;
        mm.recordMatch(u.userId, cand, data.compatibility, data.reason);
        matchedPairs.add([u.userId, cand.agentId].sort().join('~'));
      }
      soul.recordEpisode(u.userId, cand, data);   // real SOUL write
    }
  }

  // ---- Phase 4: inspect SOUL health across all agents ----
  let epTotal = 0, openerTotal = 0, unboundedSoul = 0;
  for (const u of users) {
    const s = soul.getStats(u.userId);
    epTotal += s.episodes;
    openerTotal += s.usedOpeners;
    const full = soul.getSoul(u.userId);
    if (full.episodes.length > 50 || full.usedOpeners.length > 40) unboundedSoul++; // caps must hold
    const ctx = soul.dateContext(u.userId, {});
    if (s.episodes > 0 && !/DO NOT REPEAT/.test(ctx)) problems.push('anti-repeat missing for ' + u.userId);
  }

  const ms = Date.now() - t0;
  const avg = (a) => a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : 0;
  const hist = {};
  for (const c of compats) { const b = Math.floor(c / 10) * 10; hist[b] = (hist[b] || 0) + 1; }

  // ---- Report ----
  const R = [];
  R.push('================ DATEIFY GLOBAL SIMULATION ================');
  R.push(`Users: ${N}  (male ${males} / female ${N - males})   dates/user: ${DATES_PER_USER}`);
  R.push('');
  R.push('GLOBAL POOL');
  R.push(`  registered agents in shared pool: ${poolSize}  ${poolSize === N ? '✓' : '✗ EXPECTED ' + N}`);
  R.push('');
  R.push('MATCH ENGINE (3-stage pipeline)');
  R.push(`  avg shortlist size / user:        ${(queueTotal / N).toFixed(2)}`);
  R.push(`  users with ≥1 REAL candidate:     ${usersWithRealCand}/${N}  (${Math.round(usersWithRealCand / N * 100)}%)`);
  R.push(`  users needing synthetic fallback: ${syntheticFallbacks}/${N}`);
  R.push('');
  R.push('DATES & MATCHES');
  R.push(`  dates simulated:                  ${dates}`);
  R.push(`  matches (compat ≥ ${MATCH_THRESHOLD}):            ${matches}  (${dates ? Math.round(matches / dates * 100) : 0}% match rate)`);
  R.push(`  unique matched pairs:             ${matchedPairs.size}`);
  R.push(`  compatibility min/avg/max:        ${Math.min(...compats)} / ${avg(compats)} / ${Math.max(...compats)}`);
  R.push('  compatibility histogram:');
  for (const b of Object.keys(hist).sort((a, c) => a - c)) R.push(`     ${b}-${+b + 9}: ${'█'.repeat(Math.ceil(hist[b] / Math.max(1, dates / 40)))} ${hist[b]}`);
  R.push('');
  R.push('INTEGRITY (must all be 0)');
  R.push(`  self-matches:                     ${selfMatch}  ${selfMatch === 0 ? '✓' : '✗ BUG'}`);
  R.push(`  same-gender matches:              ${sameGender}  ${sameGender === 0 ? '✓' : '✗ BUG'}`);
  R.push(`  PRIVACY leaks (PII in candidate): ${privacyLeaks}  ${privacyLeaks === 0 ? '✓' : '✗ CRITICAL BUG'}`);
  R.push('');
  R.push('PER-USER AI AGENT (SOUL)');
  R.push(`  avg episodes / agent:             ${(epTotal / N).toFixed(1)}`);
  R.push(`  avg remembered openers / agent:   ${(openerTotal / N).toFixed(1)}  (anti-repetition memory)`);
  R.push(`  agents with unbounded memory:     ${unboundedSoul}  ${unboundedSoul === 0 ? '✓ caps hold' : '✗ LEAK'}`);
  R.push('');
  R.push('PERFORMANCE');
  R.push(`  total wall time:                  ${ms} ms`);
  R.push(`  throughput:                       ${Math.round(dates / (ms / 1000))} dates/sec (in-process, mock convo)`);
  R.push('');
  if (problems.length) {
    R.push('⚠ PROBLEMS FOUND (' + problems.length + '):');
    for (const p of problems.slice(0, 15)) R.push('  - ' + p);
  } else {
    R.push('✓ No integrity/logic problems detected across ' + N + ' users and ' + dates + ' dates.');
  }
  R.push('==========================================================');
  console.log(R.join('\n'));
  process.exit(problems.length || selfMatch || sameGender || privacyLeaks || unboundedSoul ? 1 : 0);
}

main();
