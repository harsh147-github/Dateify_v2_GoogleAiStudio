/* ============================================================
   Dateify — flow + runtime config (loaded first on every screen)
   ------------------------------------------------------------
   Two jobs:
   1) NAVIGATION between the onboarding screens. Screens are plain
      pages; CTAs either carry a [data-next]/[data-back] attribute
      (auto-wired here) or call window.DateifyFlow.go(...).
   2) API BASE rewrite. The screens call the backend with same-origin
      relative paths ("/api/..."). That is perfect for the web build
      (Express serves this folder). For the packaged mobile app there
      is no same-origin server, so we transparently rewrite "/api/..."
      to an absolute backend URL when one is configured. With no base
      configured, fetch is untouched and relative paths just work.

   Configure the backend URL (mobile / hosted) in ANY of these ways:
     - set window.DATEIFY_API_BASE before this script loads, or
     - localStorage.setItem('dateify.apiBase', 'https://api.example.com')
   ============================================================ */
(function () {
  'use strict';

  /* ---------- API base ---------- */
  var BASE = '';
  try { BASE = window.DATEIFY_API_BASE || localStorage.getItem('dateify.apiBase') || ''; } catch (e) {}
  // Ignore an UNREPLACED build placeholder (e.g. "__DATEIFY_API_BASE__"). It is
  // only substituted with the real URL during the APK build; on the web (served
  // same-origin by the backend) it must fall back to relative "/api" paths,
  // otherwise every API call gets prefixed with the literal placeholder and 404s.
  if (typeof BASE !== 'string' || BASE.indexOf('__') !== -1) BASE = '';
  BASE = (BASE || '').replace(/\/+$/, ''); // trim trailing slash
  window.DATEIFY_API_BASE = BASE;

  /* ---------- stable device/agent id ----------
     The backend keys each user's agent + SOUL memory by this when the user
     isn't logged in. It MUST be stable across requests and sessions, otherwise
     the agent forgets past dates and repeats itself. IP is unreliable (proxies,
     NAT) so we mint a persistent UUID per install and send it on every /api call. */
  function deviceId() {
    try {
      var k = 'dateify.deviceId';
      var v = localStorage.getItem(k);
      if (!v) {
        v = (window.crypto && crypto.randomUUID) ? crypto.randomUUID()
          : 'dev-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
        v = v.replace(/[^a-z0-9_-]/gi, '').slice(0, 48);
        localStorage.setItem(k, v);
      }
      return v;
    } catch (e) { return ''; }
  }
  window.DATEIFY_DEVICE_ID = deviceId();

  if (typeof window.fetch === 'function') {
    var _fetch = window.fetch.bind(window);
    window.fetch = function (input, init) {
      try {
        var url = typeof input === 'string' ? input : (input && input.url) || '';
        var isApi = url.indexOf('/api/') === 0 || /\/api\//.test(url);
        if (BASE && typeof input === 'string' && input.charAt(0) === '/') {
          input = BASE + input;
        } else if (BASE && input && typeof input === 'object' && typeof input.url === 'string' && input.url.charAt(0) === '/') {
          input = new Request(BASE + input.url, input);
        }
        if (isApi) {
          init = init || {};
          var headers = new Headers(init.headers || (input && input.headers) || {});
          var session = JSON.parse(localStorage.getItem('dateify.session') || 'null');
          if (session && session.token && !headers.has('Authorization')) {
            headers.set('Authorization', 'Bearer ' + session.token);
          }
          // Always identify the device so anonymous agent memory stays stable.
          if (window.DATEIFY_DEVICE_ID && !headers.has('X-Dateify-Agent')) {
            headers.set('X-Dateify-Agent', window.DATEIFY_DEVICE_ID);
          }
          init.headers = headers;
        }
      } catch (e) { /* fall through with original input */ }
      return _fetch(input, init).then(function (res) {
        // Self-heal a revoked/stale session: if the server rejects our token as
        // no longer valid (e.g. server data reset, account deleted, token aged
        // out), drop it locally so the app degrades to logged-out instead of
        // hard-failing every call. Peek via a clone so the caller's body is intact.
        try {
          if (res && res.status === 401) {
            res.clone().json().then(function (j) {
              if (j && j.reason === 'SESSION_REVOKED') {
                try { localStorage.removeItem('dateify.session'); } catch (e) {}
              }
            }).catch(function () {});
          }
        } catch (e) {}
        return res;
      });
    };
  }

  /* ---------- onboarding flow ---------- */
  var ORDER = ['index.html', 'connect.html', 'import.html', 'calibrate.html', 'compile.html', 'match.html', 'live.html'];
  function currentFile() {
    var f = (location.pathname.split('/').pop() || '').toLowerCase();
    return f || 'index.html';
  }
  window.DateifyFlow = {
    order: ORDER,
    go: function (file) { if (file) location.href = file; },
    next: function () {
      var i = ORDER.indexOf(currentFile());
      if (i >= 0 && i < ORDER.length - 1) location.href = ORDER[i + 1];
    },
    back: function () {
      var i = ORDER.indexOf(currentFile());
      if (i > 0) location.href = ORDER[i - 1];
    }
  };

  /* ---------- returning-user "front door" router ----------
     A real app doesn't re-run signup/onboarding every launch. On the entry
     screen (index.html) we ask the server whether this user is already set up
     and, if so, send them straight into the app (live.html). Their data lives
     server-side, so this works even after a reinstall + re-login. Brand-new
     users (no session, no local hint) skip the check and see the welcome. */
  (function routeReturningUser() {
    if (currentFile() !== 'index.html') return;
    var hasSession = false, localOnboarded = false;
    try { var s = JSON.parse(localStorage.getItem('dateify.session') || 'null'); hasSession = !!(s && s.token); } catch (e) {}
    try { localOnboarded = localStorage.getItem('dateify.onboarded') === '1'; } catch (e) {}
    if (!hasSession && !localOnboarded) return; // truly new → normal welcome flow

    var done = false;
    var ctrl = ('AbortController' in window) ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) { try { ctrl.abort(); } catch (e) {} } }, 4500);
    var enter = function () { if (done) return; done = true; clearTimeout(timer); try { localStorage.setItem('dateify.onboarded', '1'); } catch (e) {} location.replace('live.html'); };

    fetch('/api/agent/state', ctrl ? { signal: ctrl.signal } : undefined)
      .then(function (r) { return r && r.ok ? r.json() : null; })
      .then(function (d) {
        clearTimeout(timer);
        if (d && d.onboarded) return enter();
        // Server says not onboarded → clear a stale local hint, show welcome.
        if (d) { try { localStorage.removeItem('dateify.onboarded'); } catch (e) {} }
      })
      .catch(function () {
        clearTimeout(timer);
        // Offline/timeout: trust the local hint so a returning user still lands
        // in the app instead of being stuck on the welcome screen.
        if (localOnboarded) enter();
      });
  })();

  /* ---------- haptics (premium tactile feedback) ----------
     Wraps the Web Vibration API (Android / Chrome — i.e. the Play Store
     target). A no-op on platforms without it (iOS Safari), so it never
     throws. Patterns are tuned to feel like native iOS-style taps. */
  var HAPTIC_OK = (function () {
    try { return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function'; }
    catch (e) { return false; }
  })();
  var PATTERNS = {
    light:    8,            // a subtle tick — taps, toggles
    medium:   16,           // a confirming press — primary buttons
    heavy:    28,           // a weighty press — major CTAs
    select:   [0, 6],       // selection change
    success:  [0, 14, 40, 22],
    warning:  [0, 22, 50, 22],
    error:    [0, 40, 60, 40],
    match:    [0, 18, 35, 18, 35, 45]   // celebratory triple-buzz
  };
  var lastHaptic = 0;
  function haptic(type) {
    if (!HAPTIC_OK) return;
    var now = Date.now();
    if (now - lastHaptic < 30) return;   // debounce machine-gun triggers
    lastHaptic = now;
    try { navigator.vibrate(PATTERNS[type] != null ? PATTERNS[type] : PATTERNS.light); }
    catch (e) {}
  }
  window.DateifyHaptic = haptic;

  /* ---------- auto-wire declarative nav + global tactile feedback ---------- */
  function wire() {
    document.querySelectorAll('[data-next]').forEach(function (el) {
      el.addEventListener('click', function (e) { e.preventDefault(); haptic('heavy'); window.DateifyFlow.go(el.getAttribute('data-next')); });
    });
    document.querySelectorAll('[data-back]').forEach(function (el) {
      el.addEventListener('click', function (e) { e.preventDefault(); haptic('light'); window.DateifyFlow.go(el.getAttribute('data-back')); });
    });

    // Global, capture-phase tap haptic for every interactive control. Using a
    // single delegated listener keeps it cheap and covers buttons/links/chips/
    // range inputs across all screens without per-screen wiring. Elements that
    // want a stronger buzz can carry data-haptic="heavy|success|error".
    document.addEventListener('pointerdown', function (e) {
      var t = e.target && e.target.closest && e.target.closest(
        'button, a, [role="button"], .chip, .fchip, .authtab, .otp-cell, input[type="range"], label.dropzone, .tbtn, .so-cta, .pc-btn');
      if (!t) return;
      if (t.disabled || t.getAttribute('aria-disabled') === 'true') return;
      haptic(t.getAttribute('data-haptic') || 'light');
    }, { passive: true, capture: true });

    updateHeaderLocation();
  }

  function updateHeaderLocation() {
    var rightHeaderEl = document.querySelector('.app-header .right');
    if (!rightHeaderEl || rightHeaderEl.textContent.indexOf('NYC_HQ') === -1) return;

    var cachedHq = sessionStorage.getItem('dateify.locationHq') || localStorage.getItem('dateify.locationHq');
    if (cachedHq && cachedHq !== 'NYC_HQ') {
      applyHqText(cachedHq);
      return;
    }

    var hqMappings = {
      'PUNE': 'PUN_HQ',
      'MUMBAI': 'BOM_HQ',
      'BOMBAY': 'BOM_HQ',
      'DELHI': 'DEL_HQ',
      'NEW DELHI': 'DEL_HQ',
      'BENGALURU': 'BLR_HQ',
      'BANGALORE': 'BLR_HQ',
      'HYDERABAD': 'HYD_HQ',
      'CHENNAI': 'MAA_HQ',
      'MADRAS': 'MAA_HQ',
      'KOLKATA': 'CCU_HQ',
      'CALCUTTA': 'CCU_HQ',
      'AHMEDABAD': 'AMD_HQ',
      'JAIPUR': 'JAI_HQ',
      'NEW YORK': 'NYC_HQ',
      'NEW YORK CITY': 'NYC_HQ',
      'SAN FRANCISCO': 'SFO_HQ',
      'LOS ANGELES': 'LAX_HQ',
      'CHICAGO': 'ORD_HQ',
      'LONDON': 'LDN_HQ',
      'PARIS': 'CDG_HQ',
      'TOKYO': 'NRT_HQ',
      'SINGAPORE': 'SIN_HQ',
      'SYDNEY': 'SYD_HQ',
      'DUBAI': 'DXB_HQ'
    };

    function applyHqText(hqText) {
      var dot = rightHeaderEl.querySelector('.dot-red') || rightHeaderEl.querySelector('.dot-green') || rightHeaderEl.querySelector('.dot');
      rightHeaderEl.innerHTML = '';
      if (dot) {
        rightHeaderEl.appendChild(dot);
      } else {
        var newDot = document.createElement('span');
        newDot.className = 'dot-red';
        rightHeaderEl.appendChild(newDot);
      }
      rightHeaderEl.appendChild(document.createTextNode(hqText));
    }

    function formatCityToHq(city) {
      if (!city || typeof city !== 'string') return 'NYC_HQ';
      var cleanCity = city.trim().toUpperCase();
      if (hqMappings[cleanCity]) {
        return hqMappings[cleanCity];
      }
      var alphabetic = cleanCity.replace(/[^A-Z]/g, '');
      if (alphabetic.length >= 3) {
        return alphabetic.slice(0, 3) + '_HQ';
      }
      return (alphabetic + 'XXX').slice(0, 3) + '_HQ';
    }

    fetch('/api/geo/ip')
      .then(function (res) { return res.json(); })
      .then(function (data) {
        var city = data && data.city;
        if (city) {
          var hq = formatCityToHq(city);
          sessionStorage.setItem('dateify.locationHq', hq);
          localStorage.setItem('dateify.locationHq', hq);
          applyHqText(hq);
        }
      })
      .catch(function () {});
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire);
  else wire();

  /* ---------- funnel analytics (best-effort, never blocks) ----------
     One helper on window so any screen can log a funnel step, plus an
     automatic screen_view on every page load. This gives a drop-off funnel
     (which screens users reach) with zero per-page wiring. Fire-and-forget;
     failures are swallowed so analytics never affects the user. */
  window.DateifyEvent = function (event, props) {
    try {
      fetch('/api/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event: event, props: props || {} })
      }).catch(function () {});
    } catch (e) {}
  };
  try { window.DateifyEvent('screen_view', { screen: currentFile() }); } catch (e) {}

  /* ---------- coarse location for proximity matching ----------
     Dating is local: once the user is in the app, ask (once) for a coarse
     location and send it so the match engine can prefer people they could
     actually meet. Best-effort and privacy-light — we only ever transmit
     ~1km-rounded coordinates (the server rounds again), never a precise fix,
     and a denial is silent and never re-nagged in the same session. */
  (function captureGeo() {
    try {
      var here = currentFile();
      if (here !== 'live.html' && here !== 'chats.html' && here !== 'match.html') return;
      if (!('geolocation' in navigator)) return;
      if (sessionStorage.getItem('dateify.geoTried') === '1') return;
      sessionStorage.setItem('dateify.geoTried', '1');
      navigator.geolocation.getCurrentPosition(function (pos) {
        var c = pos && pos.coords; if (!c) return;
        fetch('/api/agent/geo', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ lat: c.latitude, lng: c.longitude })
        }).catch(function () {});
      }, function () { /* denied/unavailable — fine, matching still works */ },
        { enableHighAccuracy: false, timeout: 8000, maximumAge: 3600000 });
    } catch (e) {}
  })();

  /* ---------- native app feel (Capacitor shell) ----------
     The APK loads the live site in a WebView, so it must not FEEL like a web
     page: no white flashes between screens, no text-selection/tap-highlight/
     long-press callouts, no rubber-band overscroll, and a real Android hardware
     BACK button. The native bridge (window.Capacitor.Plugins) is injected even
     on the remotely-loaded page, so we can drive it directly — no npm wrappers.
     Everything degrades to a harmless no-op on the plain web/PWA. */
  (function nativeFeel() {
    try {
      // 1) Kill the web tells with a stylesheet injected on every screen.
      var css =
        'html{background:#050505 !important;}' +
        '*{ -webkit-tap-highlight-color:transparent; -webkit-touch-callout:none; }' +
        'body{ overscroll-behavior:none; -webkit-user-select:none; user-select:none; }' +
        // text inputs must stay selectable/editable
        'input,textarea,[contenteditable]{ -webkit-user-select:text; user-select:text; }' +
        // a quick fade-in so multi-page navigation reads as one app, not links
        '@keyframes dfyPageIn{from{opacity:0}to{opacity:1}}' +
        'body{ animation:dfyPageIn .18s ease-out; }';
      var st = document.createElement('style'); st.textContent = css;
      (document.head || document.documentElement).appendChild(st);

      var Cap = window.Capacitor;
      var isNative = !!(Cap && (Cap.isNativePlatform ? Cap.isNativePlatform() : Cap.isNative));
      if (!isNative || !Cap.Plugins) return;
      var P = Cap.Plugins;

      // 2) Hide the native splash once the first screen is painted.
      if (P.SplashScreen && P.SplashScreen.hide) {
        setTimeout(function () { try { P.SplashScreen.hide(); } catch (e) {} }, 250);
      }

      // 3) Hardware BACK button: walk the onboarding flow backwards; on the
      //    home/entry screen, background the app instead of killing it (Android
      //    users expect back to minimize, not hard-exit).
      if (P.App && P.App.addListener) {
        P.App.addListener('backButton', function () {
          var here = currentFile();
          var i = ORDER.indexOf(here);
          var atRoot = (here === 'index.html' || here === 'live.html' || here === 'chats.html');
          // In a thread/sub-view a page may expose its own back handler.
          if (typeof window.DateifyBack === 'function' && window.DateifyBack() === true) return;
          if (!atRoot && i > 0) { window.DateifyFlow.back(); return; }
          if (here === 'chats.html') { location.href = 'live.html'; return; }
          try { P.App.minimizeApp ? P.App.minimizeApp() : P.App.exitApp(); } catch (e) {}
        });
      }
    } catch (e) { /* native feel is best-effort — never break the page */ }
  })();

  /* ---------- installable PWA ("Add to Home Screen") ----------
     Injects the manifest + iOS install meta on every web page and registers
     the service worker, so anyone can install Dateify to their phone's home
     screen and use it like a native app — no app store required. Skipped
     inside the Capacitor APK (which is already a native shell). */
  (function enablePwa() {
    try {
      var isNative = !!(window.Capacitor && window.Capacitor.isNativePlatform) ||
        location.protocol === 'capacitor:' || location.protocol === 'file:';
      if (isNative) return;
      function meta(name, content, prop) {
        var m = document.createElement('meta');
        m.setAttribute(prop ? 'property' : 'name', name); m.content = content;
        document.head.appendChild(m);
      }
      if (!document.querySelector('link[rel="manifest"]')) {
        var l = document.createElement('link'); l.rel = 'manifest'; l.href = 'manifest.webmanifest';
        document.head.appendChild(l);
      }
      if (!document.querySelector('meta[name="theme-color"]')) meta('theme-color', '#0d0f0d');
      if (!document.querySelector('link[rel="icon"]')) {
        var fav = document.createElement('link'); fav.rel = 'icon'; fav.href = 'icon-192.png';
        document.head.appendChild(fav);
      }
      meta('apple-mobile-web-app-capable', 'yes');
      meta('apple-mobile-web-app-status-bar-style', 'black-translucent');
      meta('apple-mobile-web-app-title', 'Dateify');
      var ai = document.createElement('link'); ai.rel = 'apple-touch-icon'; ai.href = 'apple-touch-icon.png';
      document.head.appendChild(ai);
      if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
        window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function () {}); });
      }
    } catch (e) {}
  })();

  /* ---------- in-app feedback widget ----------
     Loaded here (flow.js is on every screen) so the floating Feedback button
     appears app-wide — web and packaged APK — without editing each page. */
  (function loadFeedbackWidget() {
    try {
      if (document.querySelector('script[data-dateify-feedback]')) return;
      var fs = document.createElement('script');
      fs.src = 'feedback.js';
      fs.defer = true;
      fs.setAttribute('data-dateify-feedback', '1');
      (document.body || document.head || document.documentElement).appendChild(fs);
    } catch (e) {}
  })();
})();
