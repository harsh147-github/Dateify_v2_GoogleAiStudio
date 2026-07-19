/* Dateify service worker — makes the web app installable + resilient.
   Strategy:
     • /api/*        -> ALWAYS network, never cached (dating data must be fresh + private).
     • navigations   -> network-first, fall back to cached shell when offline.
     • app logic (.js/.css/.html) -> network-first, so a deploy is live on the
       very next open (the app now loads from the live server; stale-while-
       revalidate would show yesterday's code for one extra load). Cache is only
       an offline fallback.
     • fonts/images  -> stale-while-revalidate for instant loads (rarely change).
   Bump CACHE to invalidate old assets on deploy. */
'use strict';
var CACHE = 'dateify-v3';
var SHELL = [
  './', './index.html', './flow.js', './mobile-env.js', './feedback.js',
  // Self-hosted fonts: precache the stylesheet so text renders in the right
  // typeface instantly and offline; the woff2 files it references are same-
  // origin and get cached on first fetch by the stale-while-revalidate rule.
  './fonts.css'
];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) {
    // best-effort; a missing optional file must not fail the install
    return Promise.allSettled(SHELL.map(function (u) { return c.add(u); }));
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);

  // Never cache API — always go to network, fail cleanly if offline.
  if (url.pathname.indexOf('/api/') !== -1) return;

  // Navigations: network-first so users get fresh HTML, cached shell offline.
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req).then(function (res) {
        var copy = res.clone(); caches.open(CACHE).then(function (c) { c.put(req, copy); });
        return res;
      }).catch(function () { return caches.match(req).then(function (m) { return m || caches.match('./index.html'); }); })
    );
    return;
  }

  if (url.origin !== self.location.origin) return;

  // App logic (.js/.css/.html): NETWORK-FIRST so a deploy is live on the next
  // open. Cache the fresh copy for offline; fall back to cache only if the
  // network fails.
  if (/\.(js|css|html)(\?|$)/i.test(url.pathname)) {
    e.respondWith(
      fetch(req).then(function (res) {
        if (res && res.status === 200) { var copy = res.clone(); caches.open(CACHE).then(function (c) { c.put(req, copy); }); }
        return res;
      }).catch(function () { return caches.match(req); })
    );
    return;
  }

  // Fonts / images / other static: stale-while-revalidate (fast, rarely change).
  e.respondWith(caches.match(req).then(function (cached) {
    var net = fetch(req).then(function (res) {
      if (res && res.status === 200) { var copy = res.clone(); caches.open(CACHE).then(function (c) { c.put(req, copy); }); }
      return res;
    }).catch(function () { return cached; });
    return cached || net;
  }));
});
