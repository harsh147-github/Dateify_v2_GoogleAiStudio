/* ============================================================
   Dateify — appearance feature vector tests (node:test, no deps)
   ------------------------------------------------------------
   Protects Stage 1 + 4 of the vision: photos -> canonical look ->
   fixed-length numeric vector -> physical-type match by cosine.

   Run: npm test
   ============================================================ */
'use strict';

const test = require('node:test');
const assert = require('node:assert');

const av = require('../appearance-vector');

test('vector: fixed dimension + deterministic', () => {
  const look = { hair: 'jet black straight', build: 'lean athletic', complexion: 'wheatish', style: 'streetwear' };
  const v1 = av.appearanceVector(look);
  const v2 = av.appearanceVector(look);
  assert.equal(v1.length, av.DIM);
  assert.deepEqual(v1, v2, 'same input must yield the same vector');
  assert.ok(v1.some((x) => x !== 0), 'a described look must not be an all-zero vector');
});

test('vector: unknown/empty look is all-zero and matches nothing', () => {
  const v = av.appearanceVector({});
  assert.equal(v.length, av.DIM);
  assert.ok(v.every((x) => x === 0));
  // an all-zero vector must score 0 (never a spurious match)
  assert.equal(av.physicalMatch(v, av.appearanceVector({ build: 'athletic' })), 0);
});

test('physicalMatch: preferred type that matches a look scores high', () => {
  const pref = av.preferenceVector({ build: 'athletic', complexion: 'wheatish', style: 'streetwear' });
  const onType = av.appearanceVector({ build: 'lean athletic', complexion: 'wheatish', style: 'streetwear' });
  const offType = av.appearanceVector({ build: 'heavy', complexion: 'fair', style: 'formal' });
  const hi = av.physicalMatch(pref, onType);
  const lo = av.physicalMatch(pref, offType);
  assert.ok(hi > 0.6, 'on-type look should score > 0.6, got ' + hi);
  assert.ok(hi > lo, 'on-type (' + hi + ') must beat off-type (' + lo + ')');
});

test('vector: ordinal axis keeps adjacent builds closer than distant ones', () => {
  const athletic = av.appearanceVector({ build: 'athletic' });
  const muscular = av.appearanceVector({ build: 'muscular' });
  const heavy = av.appearanceVector({ build: 'heavy' });
  const near = av.lookSimilarity(athletic, muscular);
  const far = av.lookSimilarity(athletic, heavy);
  assert.ok(near > far, 'athletic~muscular (' + near + ') should exceed athletic~heavy (' + far + ')');
});

test('physicalMatch is bounded 0..1', () => {
  const a = av.preferenceVector({ build: 'athletic', complexion: 'dark', style: 'casual', hair: 'black curly' });
  const b = av.appearanceVector({ build: 'athletic', complexion: 'dark', style: 'casual', hair: 'black curly', attractiveness_index: 0.9, age: 27 });
  const m = av.physicalMatch(a, b);
  assert.ok(m >= 0 && m <= 1, 'match must be within [0,1], got ' + m);
  assert.ok(m > 0.5, 'identical canonical look/type should be a strong match');
});

test('withVectors attaches lookVec + prefVec to an agent record', () => {
  const agent = { userId: 'x', appearance: { build: 'slim', complexion: 'fair' }, preferredType: { build: 'athletic' } };
  av.withVectors(agent);
  assert.ok(Array.isArray(agent.lookVec) && agent.lookVec.length === av.DIM);
  assert.ok(Array.isArray(agent.prefVec) && agent.prefVec.length === av.DIM);
});
