/* ============================================================
   Dateify — geo proximity tests (node:test, no deps)
   ------------------------------------------------------------
   Run: npm test
   ============================================================ */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const geo = require('../geo');

// Reference points (approx): Mumbai, Pune (~120km), Delhi (~1150km).
const MUMBAI = { lat: 19.076, lng: 72.877 };
const PUNE = { lat: 18.520, lng: 73.856 };
const DELHI = { lat: 28.644, lng: 77.216 };

test('distanceKm: known city pairs are in the right ballpark', () => {
  const mp = geo.distanceKm(MUMBAI, PUNE);
  const md = geo.distanceKm(MUMBAI, DELHI);
  assert.ok(mp > 100 && mp < 170, 'Mumbai–Pune ~120km, got ' + mp);
  assert.ok(md > 1000 && md < 1300, 'Mumbai–Delhi ~1150km, got ' + md);
  assert.ok(mp < md, 'Pune must be nearer than Delhi');
});

test('distanceKm: null for missing/invalid points', () => {
  assert.equal(geo.distanceKm(null, MUMBAI), null);
  assert.equal(geo.distanceKm({ lat: 999, lng: 0 }, MUMBAI), null);
});

test('proximityScore: closer scores higher, bounded 0..1', () => {
  assert.equal(geo.proximityScore(0), 1);
  const near = geo.proximityScore(10);
  const mid = geo.proximityScore(120);
  const far = geo.proximityScore(500);
  assert.ok(near > mid && mid > far, 'monotonic decay: ' + [near, mid, far]);
  assert.equal(far, 0, 'beyond hard cap → 0');
  for (const s of [near, mid, far]) assert.ok(s >= 0 && s <= 1);
  assert.equal(geo.proximityScore(null), 0, 'unknown distance is neutral 0');
});

test('coarsen: rounds to ~1km and rejects invalid', () => {
  const c = geo.coarsen({ lat: 19.07658, lng: 72.87766 });
  assert.deepEqual(c, { lat: 19.08, lng: 72.88 });
  assert.equal(geo.coarsen({ lat: 'x', lng: 1 }), null);
});

test('withinRadius', () => {
  assert.equal(geo.withinRadius(MUMBAI, PUNE, 200), true);
  assert.equal(geo.withinRadius(MUMBAI, DELHI, 200), false);
});
