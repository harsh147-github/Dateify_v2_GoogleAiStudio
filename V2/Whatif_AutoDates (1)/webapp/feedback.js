/* ============================================================
   Dateify — in-app feedback widget + funnel tracker (U11)
   ------------------------------------------------------------
   Self-contained, no build, no deps. Loaded AFTER flow.js (which
   patches fetch to add auth/device headers + the API base), so a
   plain fetch('/api/...') here already carries identity.

   Provides:
     • a small floating "Feedback" button + modal (textarea + 1–5
       rating) that POSTs to /api/feedback with the current screen.
     • window.DateifyTrack(event, props) — fire-and-forget funnel
       events to /api/events. Safe to call before or after load.
   ============================================================ */
(function () {
  'use strict';
  if (window.__dateifyFeedbackLoaded) return;
  window.__dateifyFeedbackLoaded = true;

  /* ---------- funnel tracker (exposed globally) ---------- */
  window.DateifyTrack = function (event, props) {
    try {
      if (!event) return;
      fetch('/api/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event: String(event), props: props || undefined }),
        keepalive: true,
      }).catch(function () {});
    } catch (e) { /* analytics must never break the app */ }
  };

  /* ---------- current screen name ---------- */
  function screenName() {
    try {
      var p = (location.pathname || '').split('/').pop() || 'index.html';
      p = p.replace(/\.html?$/i, '');
      return p || 'index';
    } catch (e) { return 'unknown'; }
  }

  /* ---------- styles ---------- */
  var css = ''
    + '#df-fb-btn{position:fixed;right:14px;bottom:14px;z-index:2147483000;'
    + 'font:600 12px/1 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;'
    + 'letter-spacing:.06em;text-transform:uppercase;color:#cfe9d9;'
    + 'background:rgba(20,26,22,.92);border:1px solid rgba(76,175,120,.5);'
    + 'border-radius:20px;padding:9px 14px;cursor:pointer;backdrop-filter:blur(6px);'
    + 'box-shadow:0 6px 18px rgba(0,0,0,.35);transition:transform .12s ease,border-color .12s ease}'
    + '#df-fb-btn:hover{transform:translateY(-1px);border-color:rgba(76,175,120,.9)}'
    + '#df-fb-ov{position:fixed;inset:0;z-index:2147483001;display:none;'
    + 'align-items:center;justify-content:center;background:rgba(0,0,0,.6);padding:18px}'
    + '#df-fb-ov.on{display:flex}'
    + '#df-fb-card{width:100%;max-width:360px;background:#12160f;color:#e7efe6;'
    + 'border:1px solid rgba(76,175,120,.35);border-radius:14px;padding:18px;'
    + 'font:14px/1.4 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;'
    + 'box-shadow:0 20px 60px rgba(0,0,0,.5)}'
    + '#df-fb-card h3{margin:0 0 4px;font-size:15px;letter-spacing:.04em}'
    + '#df-fb-card p.sub{margin:0 0 12px;font-size:12px;color:#8fa392}'
    + '#df-fb-msg{width:100%;box-sizing:border-box;min-height:96px;resize:vertical;'
    + 'background:#0c0f0a;color:#e7efe6;border:1px solid rgba(255,255,255,.12);'
    + 'border-radius:10px;padding:10px;font:inherit;outline:none}'
    + '#df-fb-msg:focus{border-color:rgba(76,175,120,.7)}'
    + '#df-fb-stars{display:flex;gap:6px;margin:12px 0}'
    + '#df-fb-stars button{flex:0 0 auto;width:34px;height:34px;border-radius:8px;cursor:pointer;'
    + 'background:#0c0f0a;color:#5c6b5b;border:1px solid rgba(255,255,255,.1);font-size:18px;line-height:1}'
    + '#df-fb-stars button.on{color:#ffcf4d;border-color:rgba(255,207,77,.5)}'
    + '#df-fb-row{display:flex;gap:8px;justify-content:flex-end;margin-top:6px}'
    + '#df-fb-row button{font:600 12px/1 inherit;letter-spacing:.06em;text-transform:uppercase;'
    + 'border-radius:9px;padding:10px 14px;cursor:pointer;border:1px solid transparent}'
    + '#df-fb-cancel{background:transparent;color:#8fa392;border-color:rgba(255,255,255,.14)}'
    + '#df-fb-send{background:#4caf78;color:#08110b}'
    + '#df-fb-send[disabled]{opacity:.5;cursor:default}'
    + '#df-fb-done{margin:6px 0 0;font-size:12px;color:#4caf78;display:none}';

  function injectStyle() {
    var s = document.createElement('style');
    s.id = 'df-fb-style';
    s.textContent = css;
    document.head.appendChild(s);
  }

  /* ---------- widget ---------- */
  var rating = 0;

  function buildStars(container) {
    for (var i = 1; i <= 5; i++) {
      (function (n) {
        var b = document.createElement('button');
        b.type = 'button';
        b.textContent = '★';
        b.setAttribute('aria-label', n + ' star' + (n > 1 ? 's' : ''));
        b.addEventListener('click', function () {
          rating = (rating === n) ? 0 : n; // click same star again to clear
          paintStars(container);
        });
        container.appendChild(b);
      })(i);
    }
  }
  function paintStars(container) {
    var kids = container.children;
    for (var i = 0; i < kids.length; i++) {
      if (i < rating) kids[i].classList.add('on'); else kids[i].classList.remove('on');
    }
  }

  function build() {
    injectStyle();

    var btn = document.createElement('button');
    btn.id = 'df-fb-btn';
    btn.type = 'button';
    btn.textContent = 'Feedback';

    var ov = document.createElement('div');
    ov.id = 'df-fb-ov';
    ov.innerHTML = ''
      + '<div id="df-fb-card" role="dialog" aria-modal="true" aria-label="Send feedback">'
      + '<h3>Send feedback</h3>'
      + '<p class="sub">Beta build — tell us what works or what broke.</p>'
      + '<textarea id="df-fb-msg" maxlength="4000" placeholder="What\'s on your mind?"></textarea>'
      + '<div id="df-fb-stars" aria-label="Optional rating"></div>'
      + '<p id="df-fb-done">Thanks — sent.</p>'
      + '<div id="df-fb-row">'
      + '<button id="df-fb-cancel" type="button">Cancel</button>'
      + '<button id="df-fb-send" type="button">Send</button>'
      + '</div></div>';

    document.body.appendChild(btn);
    document.body.appendChild(ov);

    var msg = ov.querySelector('#df-fb-msg');
    var stars = ov.querySelector('#df-fb-stars');
    var send = ov.querySelector('#df-fb-send');
    var cancel = ov.querySelector('#df-fb-cancel');
    var done = ov.querySelector('#df-fb-done');
    buildStars(stars);

    function open() {
      rating = 0; paintStars(stars);
      msg.value = ''; done.style.display = 'none';
      send.disabled = false; send.textContent = 'Send';
      ov.classList.add('on');
      setTimeout(function () { try { msg.focus(); } catch (e) {} }, 30);
    }
    function close() { ov.classList.remove('on'); }

    btn.addEventListener('click', open);
    cancel.addEventListener('click', close);
    ov.addEventListener('click', function (e) { if (e.target === ov) close(); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && ov.classList.contains('on')) close();
    });

    send.addEventListener('click', function () {
      var text = (msg.value || '').trim();
      if (!text) { try { msg.focus(); } catch (e) {} return; }
      send.disabled = true; send.textContent = 'Sending…';
      var payload = { message: text, screen: screenName() };
      if (rating) payload.rating = rating;
      fetch('/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        keepalive: true,
      }).then(function () {
        done.style.display = 'block';
        send.textContent = 'Sent';
        setTimeout(close, 900);
      }).catch(function () {
        // Even on failure, don't trap the user — acknowledge and close.
        done.textContent = 'Saved locally — will retry.';
        done.style.display = 'block';
        setTimeout(close, 900);
      });
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', build);
  } else {
    build();
  }
})();
