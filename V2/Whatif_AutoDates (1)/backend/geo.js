/* ============================================================
   Dateify — geo proximity  (location-aware matching)
   ------------------------------------------------------------
   Dating is local. Once a user shares their coarse location, the global
   match engine can prefer nearby agents so a "match of the day" is
   someone they could actually meet. Pure + dependency-free:

     distanceKm(a, b)        -> great-circle km between two {lat,lng}
     proximityScore(km, opts)-> 1 (very near) .. 0 (far/unknown)
     withinRadius(a, b, km)  -> bool

   We store only coarse coordinates (rounded ~1km) — enough to rank by
   closeness, never a precise fix. `null` inputs score 0 so a user who
   hasn't shared location is simply ranked on the other signals.
   ============================================================ */
'use strict';

const R_KM = 6371; // Earth mean radius
const toRad = (d) => (d * Math.PI) / 180;

function validPoint(p) {
  return p && typeof p === 'object' &&
    typeof p.lat === 'number' && isFinite(p.lat) && Math.abs(p.lat) <= 90 &&
    typeof p.lng === 'number' && isFinite(p.lng) && Math.abs(p.lng) <= 180;
}

// Round to ~1km (3 decimal places ≈ 111m; 2 dp ≈ 1.1km). We keep 2dp so stored
// coordinates never pinpoint a home address.
function coarsen(p) {
  if (!validPoint(p)) return null;
  return { lat: Math.round(p.lat * 100) / 100, lng: Math.round(p.lng * 100) / 100 };
}

function distanceKm(a, b) {
  if (!validPoint(a) || !validPoint(b)) return null;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s = Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R_KM * Math.asin(Math.min(1, Math.sqrt(s)));
}

// 1 at 0km, tapering to ~0 by `soft` km (default 60km metro radius). Beyond
// `hard` (default 300km) it's 0. Unknown distance → 0 (neutral, not penalized
// by the caller which simply omits the term when there's no location).
function proximityScore(km, opts) {
  if (km == null || !isFinite(km)) return 0;
  const o = opts || {};
  const soft = o.soft || 60;
  const hard = o.hard || 300;
  if (km <= 0) return 1;
  if (km >= hard) return 0;
  if (km <= soft) return 1 - 0.5 * (km / soft);           // 1 → 0.5 across the metro
  return 0.5 * (1 - (km - soft) / (hard - soft));          // 0.5 → 0 out to the hard cap
}

function withinRadius(a, b, km) {
  const d = distanceKm(a, b);
  return d != null && d <= km;
}

module.exports = { distanceKm, proximityScore, withinRadius, coarsen, validPoint };
