/* ============================================================
   Dateify — paywall + Razorpay Checkout (frontend)
   ------------------------------------------------------------
   Exposes window.DateifyPaywall.show(upgrade) — a glass modal that
   pitches Premium (weekly/monthly/annual ladder) and runs the Razorpay subscription flow.

   Flow:
     1. user hits the free daily-date limit -> backend returns 402 with
        { upgrade } -> date.js calls DateifyPaywall.show(upgrade).
     2. "Upgrade" -> POST /api/billing/subscribe (auth header is added by
        flow.js) -> { subscriptionId, keyId } -> open Razorpay Checkout.
     3. on success Razorpay fires the webhook server-side, which is what
        actually grants Premium. We poll /api/billing/status to reflect it.

   Auth + device headers are injected by the flow.js fetch wrapper, so we
   just call fetch('/api/...') normally.
   ============================================================ */
(function () {
  'use strict';
  if (window.DateifyPaywall) return;

  var CHECKOUT_SRC = 'https://checkout.razorpay.com/v1/checkout.js';
  var loadingCheckout = null;

  function isLoggedIn() {
    try {
      var s = JSON.parse(localStorage.getItem('dateify.session') || 'null');
      return !!(s && s.token);
    } catch (e) { return false; }
  }

  function loadRazorpay() {
    if (window.Razorpay) return Promise.resolve(true);
    if (loadingCheckout) return loadingCheckout;
    loadingCheckout = new Promise(function (resolve) {
      var s = document.createElement('script');
      s.src = CHECKOUT_SRC; s.async = true;
      s.onload = function () { resolve(!!window.Razorpay); };
      s.onerror = function () { resolve(false); };
      document.head.appendChild(s);
    });
    return loadingCheckout;
  }

  function injectStyle() {
    if (document.getElementById('dfy-paywall-style')) return;
    var css =
      '.dfy-pw-ov{position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;' +
      'background:rgba(6,6,6,.72);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);padding:20px;' +
      'font-family:"JetBrains Mono",ui-monospace,monospace;animation:dfyfade .2s ease}' +
      '@keyframes dfyfade{from{opacity:0}to{opacity:1}}' +
      '.dfy-pw{max-width:380px;width:100%;background:#0c0c0c;border:1px solid #2a2a2a;border-radius:18px;' +
      'padding:26px 24px;color:#f4f1ea;box-shadow:0 24px 80px rgba(0,0,0,.6)}' +
      '.dfy-pw h2{font-family:"Pixelify Sans",monospace;font-size:24px;margin:0 0 4px;letter-spacing:.5px}' +
      '.dfy-pw .sub{color:#9a9a96;font-size:12px;margin:0 0 18px;line-height:1.5}' +
      '.dfy-pw .price{font-size:34px;font-weight:700;color:#fff;margin:0 0 2px}' +
      '.dfy-pw .price span{font-size:13px;color:#9a9a96;font-weight:400}' +
      '.dfy-pw ul{list-style:none;padding:0;margin:16px 0 22px;font-size:13px;line-height:1.9;color:#e7e3da}' +
      '.dfy-pw li:before{content:"✦ ";color:#ff6a3d}' +
      '.dfy-pw .cta{display:block;width:100%;padding:14px;border:0;border-radius:12px;cursor:pointer;' +
      'background:#ff6a3d;color:#160a06;font-weight:700;font-size:15px;font-family:inherit}' +
      '.dfy-pw .cta:disabled{opacity:.6;cursor:default}' +
      '.dfy-pw .ghost{display:block;width:100%;margin-top:10px;padding:11px;border:1px solid #2a2a2a;' +
      'border-radius:12px;background:transparent;color:#9a9a96;cursor:pointer;font-family:inherit;font-size:12px}' +
      '.dfy-pw .note{font-size:11px;color:#7b7b78;margin-top:14px;text-align:center;line-height:1.5}' +
      '.dfy-pw .err{color:#ff7a5c}' +
      '.dfy-pw .plans{display:flex;flex-direction:column;gap:9px;margin:14px 0 18px}' +
      '.dfy-pw .plan{position:relative;display:flex;align-items:center;justify-content:space-between;' +
      'padding:12px 14px;border:1.5px solid #262626;border-radius:12px;cursor:pointer;transition:border-color .15s,background .15s}' +
      '.dfy-pw .plan.sel{border-color:#ff6a3d;background:rgba(255,106,61,.07)}' +
      '.dfy-pw .plan .l{font-size:13px;color:#fff;font-weight:600}' +
      '.dfy-pw .plan .l small{display:block;color:#8f8f8b;font-size:10px;font-weight:400;margin-top:2px}' +
      '.dfy-pw .plan .r{text-align:right;white-space:nowrap}' +
      '.dfy-pw .plan .r b{font-size:15px;color:#fff}' +
      '.dfy-pw .plan .r .anc{color:#7b7b78;text-decoration:line-through;font-size:11px;margin-right:5px;font-weight:400}' +
      '.dfy-pw .plan .r small{display:block;color:#8f8f8b;font-size:10px}' +
      '.dfy-pw .plan .badge{position:absolute;top:-8px;right:12px;background:#ff6a3d;color:#160a06;' +
      'font-size:8px;font-weight:700;letter-spacing:.5px;padding:2px 7px;border-radius:8px}';
    var el = document.createElement('style');
    el.id = 'dfy-paywall-style'; el.textContent = css;
    document.head.appendChild(el);
  }

  function close() {
    var ov = document.getElementById('dfy-pw-ov');
    if (ov && ov.parentNode) ov.parentNode.removeChild(ov);
  }

  // Testing/feedback phase kill-switch. Callers already check server-reported
  // showPaywall before calling show(), but this is a second, independent guard
  // so a future call site can never accidentally surface Razorpay early.
  var paywallEnabled = null;
  function checkPaywallEnabled() {
    if (paywallEnabled !== null) return Promise.resolve(paywallEnabled);
    return fetch('/api/billing/status').then(function (r) { return r.json(); })
      .then(function (d) { paywallEnabled = !!(d && d.showPaywall); return paywallEnabled; })
      .catch(function () { return false; }); // unknown → stay hidden, never guess open
  }

  function show(upgrade) {
    checkPaywallEnabled().then(function (enabled) {
      if (enabled) renderModal(upgrade);
    });
  }

  var selectedPlan = null;   // the plan the user picked in the ladder

  function renderModal(upgrade) {
    injectStyle();
    close();
    upgrade = upgrade || {};
    var cur = (!upgrade.currency || upgrade.currency === 'INR') ? '₹' : upgrade.currency;
    var plans = (upgrade.plans && upgrade.plans.length) ? upgrade.plans
      : [{ id: 'monthly', label: 'Monthly', price: 249, interval: 'month', perDay: 8 }];
    // Default to the badged ("POPULAR") plan, else the middle option — the
    // anchor most people pick.
    var def = plans.filter(function (p) { return p.badge === 'POPULAR'; })[0] || plans[Math.min(1, plans.length - 1)];
    selectedPlan = def;

    var planHtml = plans.map(function (p) {
      var anc = p.anchor ? '<span class="anc">' + cur + p.anchor + '</span>' : '';
      var extras = (p.perDay ? cur + p.perDay + '/day' : '') + (p.save ? ' · save ' + p.save + '%' : '');
      var badge = p.badge ? '<span class="badge">' + p.badge + '</span>' : '';
      return '<div class="plan' + (p.id === def.id ? ' sel' : '') + '" data-plan="' + p.id + '">' + badge +
        '<span class="l">' + p.label + '<small>' + (p.tagline || '') + '</small></span>' +
        '<span class="r"><b>' + anc + cur + p.price + '</b><small>/' + p.interval + (extras ? ' · ' + extras : '') + '</small></span>' +
      '</div>';
    }).join('');

    var trialLine = upgrade.trialDays
      ? '<p class="sub" style="color:#5fd97a">Free for ' + upgrade.trialDays + ' days — cancel before it ends and pay nothing.</p>' : '';
    var ctaLabel = upgrade.trialDays ? ('Start my ' + upgrade.trialDays + '-day free trial') : 'Go Premium';

    var ov = document.createElement('div');
    ov.className = 'dfy-pw-ov'; ov.id = 'dfy-pw-ov';
    ov.innerHTML =
      '<div class="dfy-pw" role="dialog" aria-modal="true">' +
        '<h2>Keep the spark going</h2>' +
        '<p class="sub">Your agent found someone. Go Premium to keep it dating for you — around the clock.</p>' +
        '<ul>' +
          '<li>2 curated matches a day — not endless swiping</li>' +
          '<li>"Works while you sleep" 24/7 auto-matching</li>' +
          '<li>See who your agent matched first</li>' +
          '<li>Priority in the global match pool</li>' +
        '</ul>' +
        trialLine +
        '<div class="plans">' + planHtml + '</div>' +
        '<button class="cta" id="dfy-pw-go">' + ctaLabel + '</button>' +
        '<button class="ghost" id="dfy-pw-x">Maybe later</button>' +
        '<p class="note" id="dfy-pw-note">Cancel anytime · secured by Razorpay</p>' +
      '</div>';
    document.body.appendChild(ov);

    ov.addEventListener('click', function (e) { if (e.target === ov) close(); });
    document.getElementById('dfy-pw-x').addEventListener('click', close);
    document.getElementById('dfy-pw-go').addEventListener('click', startCheckout);
    // Plan selection.
    var cards = ov.querySelectorAll('.plan');
    cards.forEach(function (el) {
      el.addEventListener('click', function () {
        cards.forEach(function (x) { x.classList.remove('sel'); });
        el.classList.add('sel');
        var id = el.getAttribute('data-plan');
        selectedPlan = plans.filter(function (p) { return p.id === id; })[0] || selectedPlan;
      });
    });
  }

  function setNote(html, isErr) {
    var n = document.getElementById('dfy-pw-note');
    if (n) { n.innerHTML = html; n.className = 'note' + (isErr ? ' err' : ''); }
  }
  function setBusy(busy, label) {
    var b = document.getElementById('dfy-pw-go');
    if (b) { b.disabled = !!busy; if (label) b.textContent = label; }
  }

  async function startCheckout() {
    if (!isLoggedIn()) {
      setNote('Please <a href="connect.html" style="color:#ff6a3d">log in</a> to upgrade — Premium is tied to your account.', false);
      return;
    }
    setBusy(true, 'Starting…');
    setNote('Cancel anytime · secured by Razorpay');
    var sub;
    try {
      var res = await fetch('/api/billing/subscribe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ plan: selectedPlan && selectedPlan.id }) });
      if (res.status === 503) { setBusy(false, 'Upgrade'); setNote('Premium is launching soon — payments are not live yet.', true); return; }
      if (!res.ok) throw new Error('subscribe ' + res.status);
      sub = await res.json();
    } catch (e) {
      setBusy(false, 'Try again'); setNote('Could not start checkout. Please try again.', true); return;
    }

    var ok = await loadRazorpay();
    if (!ok || !window.Razorpay) {
      // Fall back to Razorpay's hosted page if the inline SDK won't load.
      if (sub.shortUrl) { window.location.href = sub.shortUrl; return; }
      setBusy(false, 'Try again'); setNote('Could not load the payment widget.', true); return;
    }

    setBusy(false, 'Upgrade');
    var rzp = new window.Razorpay({
      key: sub.keyId,
      subscription_id: sub.subscriptionId,
      name: 'Dateify Premium',
      description: (selectedPlan ? selectedPlan.label + ' — ₹' + selectedPlan.price + '/' + selectedPlan.interval : 'Premium') + ' · 2 curated matches a day',
      theme: { color: '#ff6a3d' },
      handler: function () { onPaid(); },
      modal: { ondismiss: function () { setNote('Checkout closed. You can upgrade anytime.', false); } }
    });
    rzp.on('payment.failed', function () { setNote('Payment failed — no charge was made. Try again?', true); });
    rzp.open();
  }

  // Premium is granted by the server webhook, not the client. Poll status so the
  // UI flips to Premium as soon as the webhook lands.
  async function onPaid() {
    setBusy(true, 'Activating…');
    setNote('Payment received — activating Premium…');
    for (var i = 0; i < 10; i++) {
      try {
        var r = await fetch('/api/billing/status');
        var d = await r.json();
        if (d && d.premium) {
          setNote('✦ You\'re Premium! Enjoy unlimited dates.');
          setBusy(false, 'Done');
          setTimeout(function () { close(); try { location.reload(); } catch (e) {} }, 1400);
          return;
        }
      } catch (e) {}
      await new Promise(function (r) { setTimeout(r, 1500); });
    }
    setNote('Payment received. Premium will activate shortly — refresh in a minute.');
    setBusy(false, 'Done');
  }

  window.DateifyPaywall = { show: show, close: close };
})();
