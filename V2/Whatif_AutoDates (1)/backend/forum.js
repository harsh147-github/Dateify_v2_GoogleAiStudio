/* ============================================================
   Dateify — community forum (store-backed, dependency-free)
   ------------------------------------------------------------
   A lightweight Hinge-style community forum for the marketing site.
   Threads + replies persist through the existing `store` (file or
   Postgres), so it scales with the rest of the backend and needs no
   new infrastructure.

   Public read; posting is open but defensive: inputs are length-capped
   and sanitized, and posting is rate-limited per caller bucket so it
   can't be flooded. Identity is a display name (default "anon") plus the
   caller bucket for rate limiting — no account required to participate.

   Namespaces:
     forumThreads : threadId -> { id, title, body, name, bucket, createdAt,
                                  lastAt, replies:Number }
     forumReplies : threadId -> [ { id, body, name, bucket, createdAt } ]
   ============================================================ */
'use strict';

const store = require('./store');
const THREADS = 'forumThreads';
const REPLIES = 'forumReplies';

const MAX_TITLE = 140;
const MAX_BODY = 4000;
const MAX_NAME = 40;
const MAX_REPLIES = 500;            // per thread
const POST_COOLDOWN_MS = 20 * 1000; // per bucket, per write
const lastPostAt = new Map();       // bucket -> ts (best-effort, in-memory)

// Strip ASCII control chars except tab/newline; keep all printable + unicode.
function stripControl(s) {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 9 || c === 10 || c >= 32) out += s[i];
  }
  return out;
}
function clean(s, max) {
  return stripControl(String(s == null ? '' : s)).replace(/\s+/g, ' ').trim().slice(0, max);
}
function cleanBody(s, max) {
  // preserve line breaks in bodies; collapse 3+ blank lines; strip control chars
  return stripControl(String(s == null ? '' : s)).replace(/\n{3,}/g, '\n\n').trim().slice(0, max);
}
function id(p) { return p + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
function displayName(n) { const v = clean(n, MAX_NAME); return v || 'anon'; }

function cooldownLeft(bucket) {
  const last = lastPostAt.get(bucket) || 0;
  const left = POST_COOLDOWN_MS - (Date.now() - last);
  return left > 0 ? Math.ceil(left / 1000) : 0;
}
function markPost(bucket) { if (bucket) lastPostAt.set(bucket, Date.now()); }

/* ---------- reads ---------- */
function listThreads(limit) {
  const all = store.all(THREADS) || [];
  return all
    .sort((a, b) => (b.lastAt || b.createdAt || 0) - (a.lastAt || a.createdAt || 0))
    .slice(0, Math.max(1, Math.min(200, limit || 100)))
    .map(t => ({ id: t.id, title: t.title, name: t.name, replies: t.replies || 0, createdAt: t.createdAt, lastAt: t.lastAt || t.createdAt }));
}
function getThread(threadId) {
  const t = store.get(THREADS, threadId);
  if (!t) return null;
  const replies = store.get(REPLIES, threadId) || [];
  return { thread: t, replies };
}

/* ---------- writes ---------- */
function createThread({ title, body, name, bucket }) {
  const t = clean(title, MAX_TITLE);
  const b = cleanBody(body, MAX_BODY);
  if (t.length < 3) return { error: 'TITLE_TOO_SHORT', status: 422 };
  const wait = cooldownLeft(bucket);
  if (wait) return { error: 'SLOW_DOWN', retryIn: wait, status: 429 };
  const thread = { id: id('th'), title: t, body: b, name: displayName(name), bucket: bucket || null, createdAt: Date.now(), lastAt: Date.now(), replies: 0 };
  store.set(THREADS, thread.id, thread);
  store.set(REPLIES, thread.id, []);
  markPost(bucket);
  return { thread };
}
function addReply(threadId, { body, name, bucket }) {
  const t = store.get(THREADS, threadId);
  if (!t) return { error: 'NOT_FOUND', status: 404 };
  const b = cleanBody(body, MAX_BODY);
  if (b.length < 1) return { error: 'EMPTY_REPLY', status: 422 };
  const wait = cooldownLeft(bucket);
  if (wait) return { error: 'SLOW_DOWN', retryIn: wait, status: 429 };
  const replies = store.get(REPLIES, threadId) || [];
  if (replies.length >= MAX_REPLIES) return { error: 'THREAD_FULL', status: 409 };
  const reply = { id: id('re'), body: b, name: displayName(name), bucket: bucket || null, createdAt: Date.now() };
  replies.push(reply);
  store.set(REPLIES, threadId, replies);
  t.replies = replies.length; t.lastAt = Date.now();
  store.set(THREADS, threadId, t);
  markPost(bucket);
  return { reply, replies: t.replies };
}

module.exports = { listThreads, getThread, createThread, addReply };
