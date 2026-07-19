/* ============================================================
   Dateify — matched-user messaging tests (Stage 7)
   ------------------------------------------------------------
   Protects the gate (only matched pairs can chat) and the thread
   mechanics (send, read cursor, unread, listing).

   Run: npm test
   ============================================================ */
'use strict';

const os = require('os');
const path = require('path');
process.env.DATEIFY_DATA_DIR = path.join(os.tmpdir(), 'dateify-msg-test-' + process.pid);

const test = require('node:test');
const assert = require('node:assert');

const store = require('../store');
const mm = require('../matchmaking');
const msg = require('../messaging');

function reset() {
  for (const ns of ['matches', 'chatThreads', 'chatPartners', 'chatRead']) {
    for (const k of store.keys(ns)) store.del(ns, k);
  }
}

test('messaging: cannot chat without a match (no cold DMs)', () => {
  reset();
  assert.equal(msg.canChat('a', 'b'), false);
  const r = msg.sendMessage('a', 'b', 'hey');
  assert.equal(r.ok, false);
  assert.equal(r.error, 'NOT_MATCHED');
});

test('messaging: a match in either direction opens the chat', () => {
  reset();
  mm.recordMatch('a', { agentId: 'b', initial: 'B' }, 88, 'clicked'); // a matched b
  assert.equal(msg.canChat('a', 'b'), true);
  assert.equal(msg.canChat('b', 'a'), true, 'the other side can chat too');
  const r = msg.sendMessage('b', 'a', 'hi, our agents hit it off :)');
  assert.equal(r.ok, true);
  assert.equal(r.message.from, 'b');
});

test('messaging: shared thread id + ordered history', () => {
  reset();
  mm.recordMatch('a', { agentId: 'b', initial: 'B' }, 90, 'x');
  assert.equal(msg.threadId('a', 'b'), msg.threadId('b', 'a'));
  msg.sendMessage('a', 'b', 'first');
  msg.sendMessage('b', 'a', 'second');
  const t = msg.getThread('a', 'b');
  assert.equal(t.messages.length, 2);
  assert.equal(t.messages[0].text, 'first');
  assert.equal(t.messages[1].text, 'second');
});

test('messaging: unread count + read cursor', () => {
  reset();
  mm.recordMatch('a', { agentId: 'b', initial: 'B' }, 90, 'x');
  msg.sendMessage('b', 'a', 'you up?');
  assert.equal(msg.unreadCount('a', 'b'), 1, 'a has one unread from b');
  msg.getThread('a', 'b');                       // a opens the thread
  assert.equal(msg.unreadCount('a', 'b'), 0, 'reading clears unread');
});

test('messaging: empty/whitespace text is rejected', () => {
  reset();
  mm.recordMatch('a', { agentId: 'b', initial: 'B' }, 90, 'x');
  assert.equal(msg.sendMessage('a', 'b', '   ').ok, false);
});

test('messaging: listChats returns partners newest-first with unread', () => {
  reset();
  mm.recordMatch('a', { agentId: 'b', initial: 'B' }, 90, 'x');
  mm.recordMatch('a', { agentId: 'c', initial: 'C' }, 85, 'y');
  msg.sendMessage('a', 'b', 'hey b');
  msg.sendMessage('c', 'a', 'hey a');            // most recent
  const chats = msg.listChats('a');
  assert.equal(chats.length, 2);
  assert.equal(chats[0].otherId, 'c', 'newest thread first');
  assert.equal(chats[0].unread, 1);
});
