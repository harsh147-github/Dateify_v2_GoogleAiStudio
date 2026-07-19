/* ============================================================
   Dateify — matched-user messaging  (Stage 7)
   ------------------------------------------------------------
   Once two users' agents have vetted each other on a virtual date and a
   match is surfaced, the two REAL people get a direct chat to arrange the
   actual date — skipping the endless "talking stage" of normal apps,
   because the scrutiny already happened.

   A chat is gated: you can only message someone your agent (or theirs)
   actually matched with — so this is never a cold-DM surface. Messages
   are stored per deterministic thread id (sorted user pair) through the
   same file/Postgres store as everything else.

   Public API:
     canChat(a, b)                 -> bool   (a match links the two)
     threadId(a, b)                -> string
     sendMessage(from, to, text)   -> { ok, message } | { ok:false, error }
     getThread(userId, otherId)    -> { otherId, messages } (marks read)
     listChats(userId)             -> [{ otherId, last, unread }]
   ============================================================ */
'use strict';

const store = require('./store');
const matchmaking = require('./matchmaking');

const THREADS = 'chatThreads';     // threadId -> [message]
const PARTNERS = 'chatPartners';   // userId   -> [otherId]
const READ = 'chatRead';           // `${userId}::${threadId}` -> lastReadAt

const MSG_MAX = 2000;
const THREAD_CAP = 500;            // most recent messages retained per thread

function threadId(a, b) { return [String(a), String(b)].sort().join('::'); }

// Strictly-increasing timestamps so two messages in the same millisecond still
// order deterministically (send order preserved) instead of tying.
let lastTs = 0;
function nextTs() { const n = Date.now(); lastTs = n > lastTs ? n : lastTs + 1; return lastTs; }

// Sanitize a message: drop control chars, collapse whitespace, cap length.
function clean(text) {
  return String(text || '')
    .split('').filter((ch) => { const c = ch.charCodeAt(0); return c >= 32 || c === 9; }).join('')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MSG_MAX);
}

// A chat is allowed only when a match links the two, in EITHER direction — the
// agent-to-agent date already validated mutual chemistry, so one recorded match
// is enough to open the human conversation.
function canChat(a, b) {
  if (!a || !b || a === b) return false;
  const has = (from, to) => (matchmaking.getMatches(from) || []).some((m) => m.withAgentId === to);
  return has(a, b) || has(b, a);
}

function addPartner(userId, otherId) {
  const cur = store.get(PARTNERS, userId) || [];
  if (!cur.includes(otherId)) { cur.push(otherId); store.set(PARTNERS, userId, cur); }
}

function sendMessage(from, to, text) {
  if (!from || !to || from === to) return { ok: false, error: 'BAD_PARTICIPANTS' };
  if (!canChat(from, to)) return { ok: false, error: 'NOT_MATCHED' };
  const body = clean(text);
  if (!body) return { ok: false, error: 'EMPTY' };
  const id = threadId(from, to);
  const message = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), from, to, text: body, at: nextTs() };
  store.push(THREADS, id, message, THREAD_CAP);
  addPartner(from, to);
  addPartner(to, from);
  // Sender has implicitly read up to their own message.
  store.set(READ, from + '::' + id, message.at);
  return { ok: true, message };
}

function getThread(userId, otherId) {
  const id = threadId(userId, otherId);
  const messages = store.get(THREADS, id) || [];
  const last = messages.length ? messages[messages.length - 1].at : Date.now();
  store.set(READ, userId + '::' + id, last);   // mark read up to the latest message
  return { otherId, messages, matched: canChat(userId, otherId) };
}

function unreadCount(userId, otherId) {
  const id = threadId(userId, otherId);
  const messages = store.get(THREADS, id) || [];
  const cursor = store.get(READ, userId + '::' + id) || 0;
  return messages.filter((m) => m.from === otherId && (m.at || 0) > cursor).length;
}

function listChats(userId) {
  const partners = store.get(PARTNERS, userId) || [];
  return partners.map((otherId) => {
    const messages = store.get(THREADS, threadId(userId, otherId)) || [];
    const last = messages.length ? messages[messages.length - 1] : null;
    return { otherId, last, unread: unreadCount(userId, otherId), matched: canChat(userId, otherId) };
  }).sort((a, b) => ((b.last && b.last.at) || 0) - ((a.last && a.last.at) || 0));
}

function totalUnread(userId) {
  return (store.get(PARTNERS, userId) || []).reduce((n, o) => n + unreadCount(userId, o), 0);
}

module.exports = { threadId, canChat, sendMessage, getThread, listChats, unreadCount, totalUnread };
