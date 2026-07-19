/* ============================================================
   Dateify — Global calibration chatbot brain
   ------------------------------------------------------------
   Every Screen 4 (vibe calibration) session feeds a shared voice
   model. We do NOT fine-tune Claude — we accumulate real exchange
   patterns and inject them into the system prompt (continual
   prompt learning), the same practical approach most prod apps use
   before they can afford custom fine-tunes.

   Flow:
     personality/chat  → reads brain context into system prompt
     personality/finalize → ingest transcript → maybe distill async
   ============================================================ */
'use strict';

const store = require('./store');

const BRAIN_KEY = 'global';
const SESSIONS_LIST = 'recent';
const DISTILL_EVERY = 3;
const MAX_SESSIONS = 80;
const MAX_GOLDEN = 28;
const MAX_OPENERS = 14;
const MAX_RULES = 18;
const MIN_SCORE = 18;

const DEFAULT_BRAIN = {
  version: 1,
  sessionsIngested: 0,
  distillCount: 0,
  lastDistilledAt: null,
  voiceRules: [],
  goldenExchanges: [],
  openers: [],
  antiPatterns: [],
};

let distillRunning = false;

function getBrain() {
  const brain = Object.assign({}, DEFAULT_BRAIN, store.get('chatbot', BRAIN_KEY) || {});
  if (Array.isArray(brain.openers) && brain.openers.length) {
    const filtered = brain.openers.filter((o) => {
      const low = String(o || '').toLowerCase();
      return !low.includes('pickup line') && !low.includes('profile did') && !low.includes('heavy lifting') && !low.includes('profile already');
    });
    if (filtered.length !== brain.openers.length) {
      brain.openers = filtered;
      saveBrain(brain);
    }
  }
  return brain;
}

function saveBrain(brain) {
  store.set('chatbot', BRAIN_KEY, brain);
}

function sanitize(text) {
  return String(text || '')
    .replace(/\b[\w.-]+@[\w.-]+\.\w+\b/gi, '[email]')
    .replace(/\b\+?\d[\d\s-]{8,}\d\b/g, '[phone]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 400);
}

function scoreSession(messages) {
  const users = (messages || []).filter((m) => m.role === 'user' && m.content);
  if (users.length < 3) return 0;
  const avg = users.reduce((s, m) => s + String(m.content).length, 0) / users.length;
  return Math.round(Math.min(100, users.length * 9 + avg * 0.35));
}

function extractGoldenPairs(messages) {
  const pairs = [];
  const list = messages || [];
  for (let i = 0; i < list.length - 1; i++) {
    const a = list[i];
    const u = list[i + 1];
    if (a.role !== 'assistant' || u.role !== 'user') continue;
    const userText = sanitize(u.content);
    const assistantText = sanitize(a.content);
    if (userText.length < 10 || assistantText.length < 8) continue;
    pairs.push({ assistant: assistantText, user: userText });
  }
  return pairs;
}

function dedupePairs(pairs) {
  const seen = new Set();
  const out = [];
  for (const p of pairs) {
    const key = p.assistant + '|' + p.user;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(p);
  }
  return out;
}

function ingestSession(messages, meta) {
  const brain = getBrain();
  const score = scoreSession(messages);
  const pairs = extractGoldenPairs(messages);
  const userTurns = (messages || []).filter((m) => m.role === 'user').length;

  if (score >= MIN_SCORE) {
    store.push('calibration_sessions', SESSIONS_LIST, {
      id: 'sess_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
      at: Date.now(),
      score,
      userTurns,
      pairs: pairs.slice(-6),
      personaGender: meta && meta.persona && meta.persona.gender,
    }, MAX_SESSIONS);
  }

  brain.sessionsIngested = (brain.sessionsIngested || 0) + 1;

  for (const p of pairs.filter((x) => x.user.length >= 16).slice(-4)) {
    brain.goldenExchanges.push(p);
  }
  brain.goldenExchanges = dedupePairs(brain.goldenExchanges).slice(-MAX_GOLDEN);

  const firstAssistant = (messages || []).find((m) => m.role === 'assistant');
  if (firstAssistant && score >= 24) {
    const opener = sanitize(firstAssistant.content);
    if (opener.length >= 12 && opener.length <= 140) {
      brain.openers.push(opener);
      brain.openers = [...new Set(brain.openers)].slice(-MAX_OPENERS);
    }
  }

  saveBrain(brain);
  return { score, sessionsTotal: brain.sessionsIngested, shouldDistill: brain.sessionsIngested % DISTILL_EVERY === 0 };
}

function buildGlobalContext() {
  const brain = getBrain();
  if (!brain.sessionsIngested) return '';

  const lines = [
    'GLOBAL CHATBOT BRAIN — shared across all users, trained from real calibration chats (' + brain.sessionsIngested + ' sessions).',
    'Use these learned patterns to sound human. Do NOT copy verbatim — match the rhythm and reactions.',
  ];

  if (brain.voiceRules.length) {
    lines.push('\nLearned voice rules:');
    brain.voiceRules.slice(-MAX_RULES).forEach((r) => lines.push('- ' + r));
  }

  if (brain.goldenExchanges.length) {
    lines.push('\nGolden exchanges (assistant line → user kept talking):');
    brain.goldenExchanges.slice(-6).forEach((p) => {
      lines.push('You: ' + p.assistant);
      lines.push('Them: ' + p.user);
    });
  }

  if (brain.openers.length) {
    lines.push('\nOpeners that worked (tone reference):');
    brain.openers.slice(-4).forEach((o) => lines.push('- ' + o));
  }

  if (brain.antiPatterns.length) {
    lines.push('\nAvoid these (users disengage):');
    brain.antiPatterns.slice(-6).forEach((a) => lines.push('- ' + a));
  }

  return lines.join('\n') + '\n';
}

function getStats() {
  const brain = getBrain();
  const sessions = store.get('calibration_sessions', SESSIONS_LIST) || [];
  return {
    sessionsIngested: brain.sessionsIngested || 0,
    distillCount: brain.distillCount || 0,
    lastDistilledAt: brain.lastDistilledAt,
    goldenExchanges: (brain.goldenExchanges || []).length,
    openers: (brain.openers || []).length,
    voiceRules: (brain.voiceRules || []).length,
    recentSessionsStored: Array.isArray(sessions) ? sessions.length : 0,
  };
}

function pickLearnedOpener() {
  const brain = getBrain();
  const pool = (brain.openers || []).filter((o) => {
    const low = String(o || '').toLowerCase();
    return !low.includes('pickup line') && !low.includes('profile did') && !low.includes('heavy lifting');
  });
  if (!pool.length) return null;
  return pool[Math.floor(Math.random() * pool.length)];
}

function safeJson(raw, fallback) {
  try {
    const s = String(raw || '');
    return JSON.parse(s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1));
  } catch (e) { return fallback; }
}

async function distillBrain(anthropic, model) {
  if (!anthropic || distillRunning) return false;
  const brain = getBrain();
  const sessions = store.get('calibration_sessions', SESSIONS_LIST) || [];
  if (!Array.isArray(sessions) || sessions.length < 2) return false;

  distillRunning = true;
  try {
    const recent = sessions.slice(-12);
    const sample = recent.map((s) =>
      'Session (score ' + s.score + ', ' + s.userTurns + ' user turns):\n' +
      (s.pairs || []).map((p) => 'A: ' + p.assistant + '\nU: ' + p.user).join('\n')
    ).join('\n\n');

    const msg = await anthropic.messages.create({
      model: model,
      max_tokens: 1024,
      system: 'You distill dating-app chat patterns for a global persona brain. Output STRICT JSON only.',
      messages: [{ role: 'user', content:
        'Analyze these real calibration chats between an AI match persona (A) and users (U). ' +
        'Extract what makes A sound human and what makes users keep replying. ' +
        'Return JSON: {"voiceRules": string[up to 12 short rules], "goldenExchanges": [{"assistant":"...","user":"..."} up to 8], ' +
        '"openers": string[up to 6 strong first messages], "antiPatterns": string[up to 6 things that feel robotic]}.\n\n' +
        'Current brain rules: ' + JSON.stringify(brain.voiceRules || []) + '\n\n' +
        'New sessions:\n' + sample }]
    });

    const raw = (msg.content[0] && msg.content[0].text) || '';
    const parsed = safeJson(raw, null);
    if (!parsed) return false;

    if (Array.isArray(parsed.voiceRules)) {
      brain.voiceRules = [...new Set([...(brain.voiceRules || []), ...parsed.voiceRules])].slice(-MAX_RULES);
    }
    if (Array.isArray(parsed.goldenExchanges)) {
      const merged = dedupePairs([...(brain.goldenExchanges || []), ...parsed.goldenExchanges.map((p) => ({
        assistant: sanitize(p.assistant),
        user: sanitize(p.user),
      })).filter((p) => p.assistant && p.user)]);
      brain.goldenExchanges = merged.slice(-MAX_GOLDEN);
    }
    if (Array.isArray(parsed.openers)) {
      brain.openers = [...new Set([...(brain.openers || []), ...parsed.openers.map(sanitize)])].slice(-MAX_OPENERS);
    }
    if (Array.isArray(parsed.antiPatterns)) {
      brain.antiPatterns = [...new Set([...(brain.antiPatterns || []), ...parsed.antiPatterns])].slice(-10);
    }

    brain.distillCount = (brain.distillCount || 0) + 1;
    brain.lastDistilledAt = Date.now();
    saveBrain(brain);
    console.log('[global-chatbot] distilled brain v' + brain.distillCount + ' — ' + brain.sessionsIngested + ' sessions');
    return true;
  } catch (e) {
    console.error('[global-chatbot] distill failed:', e.message || e);
    return false;
  } finally {
    distillRunning = false;
  }
}

function scheduleDistill(anthropic, model, shouldDistill) {
  if (!shouldDistill || !anthropic) return;
  setImmediate(() => { distillBrain(anthropic, model).catch(() => {}); });
}

module.exports = {
  ingestSession,
  buildGlobalContext,
  getStats,
  pickLearnedOpener,
  distillBrain,
  scheduleDistill,
};
