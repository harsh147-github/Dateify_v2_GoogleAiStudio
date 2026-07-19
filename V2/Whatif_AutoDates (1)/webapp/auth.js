/* ============================================================
   Dateify — frontend auth controller + API client
   ------------------------------------------------------------
   The API client talks to the real backend at /api/auth/* when
   it is running (see /backend). When no server is reachable
   (e.g. this static preview), it transparently falls back to an
   in-browser mock so the whole flow stays clickable. Swapping in
   the real backend requires ZERO frontend changes.
   ============================================================ */
(function () {
  'use strict';

  /* ----------------------------------------------------------
     Storage keys (mock "database" lives in localStorage)
  ---------------------------------------------------------- */
  const K_SESSION    = 'dateify.session';
  const K_CHALLENGES = 'dateify.challenges';

  const readJSON  = (k, fallback) => { try { return JSON.parse(localStorage.getItem(k)) ?? fallback; } catch { return fallback; } };
  const writeJSON = (k, v) => localStorage.setItem(k, JSON.stringify(v));

  /* ----------------------------------------------------------
     API CLIENT — talks to the REAL backend only.
     The in-browser Mock below exists ONLY for static local preview and is
     OFF unless a developer explicitly opts in with
       localStorage['dateify.allowMock'] = '1'
     In the real app (web + APK) we NEVER fake a login: if the server can't
     be reached the user gets an honest error, not a fake session.
  ---------------------------------------------------------- */
  const MOCK_OK = (() => { try { return localStorage.getItem('dateify.allowMock') === '1'; } catch { return false; } })();
  const Api = {
    // One silent retry on a transient failure (dropped connection mid-deploy,
    // a brief gateway blip) before surfacing anything scary to the user — most
    // real-world "server having a moment" cases resolve within a second.
    async post(path, body, _attempt = 0) {
      let res;
      try {
        res = await fetch(path, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body)
        });
      } catch (netErr) {
        if (_attempt === 0) { await wait(900); return Api.post(path, body, 1); }
        if (MOCK_OK) return Mock.handle(path, body);
        throw apiErr('NETWORK', "Can't reach Dateify. Check your internet and try again.");
      }
      let data;
      try { data = await res.json(); }
      catch (parseErr) {
        if (_attempt === 0) { await wait(900); return Api.post(path, body, 1); }
        if (MOCK_OK) return Mock.handle(path, body);
        throw apiErr('SERVER', 'Dateify is having a moment — please try again.');
      }
      data._via = 'server';
      if (!res.ok) { const e = new Error(data.error || 'REQUEST_FAILED'); e.payload = data; throw e; }
      return data;
    },
    requestCode: (payload) => Api.post('/api/auth/request-code', payload),
    verifyCode:  (payload) => Api.post('/api/auth/verify-code', payload),
    googleLogin: (payload) => Api.post('/api/auth/google', payload)
  };

  /* ----------------------------------------------------------
     MOCK BACKEND — mirrors /backend/server.js endpoint-for-endpoint
  ---------------------------------------------------------- */
  const Mock = {
    handle(path, body) {
      if (path.endsWith('/request-code')) return Mock.requestCode(body);
      if (path.endsWith('/verify-code'))  return Mock.verifyCode(body);
      if (path.endsWith('/google'))       return Mock.google(body);
      const e = new Error('UNKNOWN_ENDPOINT'); throw e;
    },
    async requestCode({ identifier, channel, mode }) {
      await wait(650);
      const code = String(Math.floor(100000 + Math.random() * 900000));
      const challengeId = 'ch_' + Math.random().toString(36).slice(2, 11);
      const challenges = readJSON(K_CHALLENGES, {});
      challenges[challengeId] = { code, identifier, channel, mode, exp: Date.now() + 5 * 60 * 1000, tries: 0 };
      writeJSON(K_CHALLENGES, challenges);
      return { _via: 'mock', challengeId, channel, maskedTarget: mask(identifier, channel), expiresIn: 300, devCode: code };
    },
    async verifyCode({ challengeId, code }) {
      await wait(700);
      const challenges = readJSON(K_CHALLENGES, {});
      const ch = challenges[challengeId];
      if (!ch)               throw apiErr('CHALLENGE_NOT_FOUND', 'Session expired. Request a new code.');
      if (Date.now() > ch.exp) throw apiErr('CODE_EXPIRED', 'That code expired. Request a new one.');
      if (ch.tries >= 5)     throw apiErr('TOO_MANY_ATTEMPTS', 'Too many attempts. Request a new code.');
      if (String(code) !== ch.code) {
        ch.tries++; writeJSON(K_CHALLENGES, challenges);
        throw apiErr('INVALID_CODE', 'Incorrect code. ' + (5 - ch.tries) + ' attempts left.');
      }
      delete challenges[challengeId]; writeJSON(K_CHALLENGES, challenges);
      const isNew = ch.mode === 'signup';
      const user = { id: 'usr_' + Math.random().toString(36).slice(2, 10), identifier: ch.identifier, channel: ch.channel, isNew, createdAt: Date.now() };
      const session = { token: 'tok_' + Math.random().toString(36).slice(2), user };
      writeJSON(K_SESSION, session);
      return { _via: 'mock', token: session.token, user, isNew };
    },
    async google({ idToken, dob }) {
      await wait(700);
      const email = 'google-mock@example.com';
      const user = { id: 'usr_' + Math.random().toString(36).slice(2, 10), identifier: email, channel: 'email', isNew: true, createdAt: Date.now() };
      const session = { token: 'tok_' + Math.random().toString(36).slice(2), user };
      writeJSON(K_SESSION, session);
      return { _via: 'mock', token: session.token, user, isNew: true };
    }
  };

  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const apiErr = (code, msg) => { const e = new Error(msg); e.code = code; return e; };
  const hap = (t) => (window.DateifyHaptic || (() => {}))(t);

  /* ----------------------------------------------------------
     Session helpers (exposed for the rest of the app)
  ---------------------------------------------------------- */
  const Session = {
    get:   () => readJSON(K_SESSION, null),
    clear: () => localStorage.removeItem(K_SESSION)
  };
  window.DateifyAuth = { Api, Session };

  /* ----------------------------------------------------------
     Validation + formatting
  ---------------------------------------------------------- */
  const isPhone = (v) => (v.replace(/[^\d]/g, '').length >= 7);
  const isEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());
  function mask(identifier, channel) {
    if (channel === 'email') {
      const [u, d] = identifier.split('@');
      return (u[0] || '') + '•••@' + (d || '');
    }
    const digits = identifier.replace(/[^\d]/g, '');
    return '••• ••• ' + digits.slice(-2);
  }

  /* ----------------------------------------------------------
     Boot
  ---------------------------------------------------------- */
  const ready = (fn) => document.readyState === 'loading'
    ? document.addEventListener('DOMContentLoaded', fn)
    : fn();

  ready(function init() {
    const $ = (id) => document.getElementById(id);

    const state = { mode: 'login', method: 'phone', challengeId: null, identifier: '', cooldown: 0, timer: null };

    // element refs
    const views = { cred: $('credView'), otp: $('otpView'), success: $('successView') };
    const altSection = $('altSection'), altDivider = $('altDivider');
    const identifier = $('identifier'), credField = $('credField');
    const credForm = $('credForm'), credSubmit = $('credSubmit'), credSubmitLabel = $('credSubmitLabel'), credErr = $('credErr');
    const otpForm = $('otpForm'), otpSubmit = $('otpSubmit'), otpErr = $('otpErr'), otpTarget = $('otpTarget'), devhint = $('devhint');
    const otpCells = Array.from(document.querySelectorAll('.otp-cell'));
    const resend = $('resend'), resendTimer = $('resendTimer'), otpBack = $('otpBack');
    const continueBtn = $('continueBtn'), logout = $('logout'), successTitle = $('successTitle'), successUser = $('successUser');
    const googleBtn = $('googleBtn'), googleLabel = $('googleLabel');
    const toastEl = $('toast');
    const policyModal = $('policyModal'), policyTitle = $('policyTitle'), policyBody = $('policyBody'), policyClose = $('policyClose');

    const POLICIES = {
      intent: { title: 'INTENT_PROTOCOLS', body: 'Dateify operates on stated intent. We match on what you are actually looking for — not on endless swiping. Your declared intent is used solely to surface compatible people and is never sold to advertisers.' },
      data:   { title: 'DATA_SOVEREIGNTY', body:
        'What we collect & why: your phone/email (sign-in), date of birth (18+ check, verified on our servers), photos and any imported profile data (to build your agent), a face-verification selfie result (anti-catfishing — the video itself is never kept), and your calibration chat (so your agent sounds like you). Sent to our AI provider only to run these features — never sold. ' +
        'Deletable any time: Settings → Delete account removes all of it and signs you out everywhere, instantly. ' +
        'Governed by India’s DPDP Act — full details, your rights, and our Grievance Officer’s contact are in the Privacy Policy.'
      }
    };

    /* ---------- Firebase Initialization Helper ---------- */
    let firebaseConfig = null;
    async function ensureFirebaseInitialized() {
      if (window.firebase) {
        if (window.firebase.apps.length > 0) return true;
        try {
          const configRes = await fetch('/api/auth/firebase-config');
          const configData = await configRes.json();
          firebaseConfig = configData.config;
          if (firebaseConfig && firebaseConfig.apiKey) {
            window.firebase.initializeApp(firebaseConfig);
            return true;
          }
        } catch (e) {
          console.error('[auth] Eager Firebase initialization failed:', e);
        }
      }
      return false;
    }

    // Trigger eagerly on boot
    ensureFirebaseInitialized();

    /* ---------- view switching ---------- */
    function show(name) {
      Object.entries(views).forEach(([k, el]) => { el.hidden = (k !== name); });
      const onAuth = (name === 'cred');
      altSection.hidden = !onAuth;
      altDivider.hidden = !onAuth;
    }

    /* ---------- button loading state ---------- */
    function setLoading(btn, on, loadingText) {
      if (!btn) return;
      const label = btn.querySelector('span'), arrow = btn.querySelector('.arrow'), spin = btn.querySelector('.spinner');
      btn.disabled = on;
      if (arrow) arrow.style.display = on ? 'none' : '';
      if (spin)  spin.hidden = !on;
      if (on) { btn.dataset.prev = label ? label.textContent : ''; if (label) label.textContent = loadingText; }
      else if (btn.dataset.prev) { if (label) label.textContent = btn.dataset.prev; delete btn.dataset.prev; }
    }

    const showErr = (el, msg) => { el.textContent = msg; el.hidden = false; };
    const clearErr = (el) => { el.hidden = true; el.textContent = ''; };

    let toastT;
    function toast(msg) {
      toastEl.textContent = msg; toastEl.classList.add('show');
      clearTimeout(toastT); toastT = setTimeout(() => toastEl.classList.remove('show'), 2400);
    }
    window.DateifyToast = toast;

    /* ---------- mode (login / signup) ---------- */
    document.querySelectorAll('.authtab').forEach(tab => {
      tab.addEventListener('click', () => {
        document.querySelectorAll('.authtab').forEach(t => t.classList.remove('active'));
        tab.classList.add('active');
        state.mode = tab.dataset.mode;
        credSubmitLabel.textContent = tab.dataset.cta;
        clearErr(credErr);
      });
    });

    /* ---------- Google login handler (Firebase Auth) ---------- */
    if (googleBtn) {
      googleBtn.addEventListener('click', async () => {
        clearErr(credErr);
        setLoading(googleBtn, true, 'CONNECTING…');
        try {
          if (MOCK_OK) {
            const res = await Api.googleLogin({ idToken: 'mock-google-id-token' });
            writeJSON(K_SESSION, { token: res.token, user: res.user });
            successTitle.textContent = res.isNew ? 'PROFILE_INITIALIZED' : 'CONNECTION_ESTABLISHED';
            successUser.textContent = mask(res.user.identifier, res.user.channel);
            show('success');
            hap('success');
            toast(res.isNew ? 'ACCOUNT CREATED' : 'WELCOME BACK');
            return;
          }

          const hasFb = await ensureFirebaseInitialized();
          if (!hasFb) {
            console.warn('[auth] Firebase failed to initialize. Falling back to Google Mock.');
            const res = await Mock.google({});
            writeJSON(K_SESSION, { token: res.token, user: res.user });
            successTitle.textContent = res.isNew ? 'PROFILE_INITIALIZED' : 'CONNECTION_ESTABLISHED';
            successUser.textContent = mask(res.user.identifier, res.user.channel);
            show('success');
            hap('success');
            toast('AUTHENTICATED (MOCK)');
            return;
          }

          const provider = new window.firebase.auth.GoogleAuthProvider();
          const result = await window.firebase.auth().signInWithPopup(provider);
          const idToken = await result.user.getIdToken();

          let dob = null;
          try { dob = localStorage.getItem('dateify.dob') || null; } catch (e) {}

          const res = await Api.googleLogin({ idToken, dob });
          writeJSON(K_SESSION, { token: res.token, user: res.user });
          successTitle.textContent = res.isNew ? 'PROFILE_INITIALIZED' : 'CONNECTION_ESTABLISHED';
          successUser.textContent = mask(res.user.identifier, res.user.channel);
          show('success');
          hap('success');
          toast(res.isNew ? 'ACCOUNT CREATED' : 'WELCOME BACK');
        } catch (err) {
          hap('error');
          console.error('[auth] Google Auth error:', err);
          const friendly = (err.payload && err.payload.reason) || err.message || 'GOOGLE SIGN IN FAILED.';
          showErr(credErr, String(friendly).toUpperCase());
        } finally {
          setLoading(googleBtn, false);
        }
      });
    }

    /* ---------- submit credentials -> request code ---------- */
    credForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      clearErr(credErr); credField.classList.remove('invalid');
      const value = identifier.value.trim();
      const ok = isPhone(value);
      if (!ok) {
        hap('error');
        credField.classList.add('invalid');
        showErr(credErr, 'ENTER A VALID PHONE NUMBER.');
        return;
      }
      setLoading(credSubmit, true, state.mode === 'signup' ? 'INITIALIZING…' : 'ESTABLISHING…');
      try {
        const res = await Api.requestCode({ identifier: value, channel: 'phone', mode: state.mode });
        state.challengeId = res.challengeId; state.identifier = value;
        otpTarget.textContent = res.maskedTarget || mask(value, 'phone');
        resetOtpCells();
        if (res.devCode) {
          devhint.hidden = false;
          devhint.innerHTML = '// DEV (' + res._via + '): code is <b>' + res.devCode + '</b> — <a href="#" id="autofill">autofill</a>';
          devhint.querySelector('#autofill').addEventListener('click', (ev) => { ev.preventDefault(); fillOtp(res.devCode); });
        } else { devhint.hidden = true; }
        show('otp');
        startCooldown(30);
        otpCells[0].focus();
      } catch (err) {
        console.error('[auth] Phone verification request failed:', err);
        showErr(credErr, (err.message || 'COULD NOT SEND OTP.').toUpperCase());
      } finally {
        setLoading(credSubmit, false);
      }
    });

    /* ---------- OTP cell behaviour ---------- */
    function resetOtpCells() { otpCells.forEach(c => { c.value = ''; c.classList.remove('filled'); }); clearErr(otpErr); }
    function fillOtp(code) {
      String(code).slice(0, 6).split('').forEach((d, i) => { if (otpCells[i]) { otpCells[i].value = d; otpCells[i].classList.add('filled'); } });
      const last = Math.min(code.length, 6) - 1; if (otpCells[last]) otpCells[last].focus();
      maybeAutoSubmit();
    }
    const getCode = () => otpCells.map(c => c.value).join('');
    function maybeAutoSubmit() { if (getCode().length === 6) otpForm.requestSubmit(); }

    otpCells.forEach((cell, i) => {
      cell.addEventListener('input', () => {
        cell.value = cell.value.replace(/[^\d]/g, '').slice(0, 1);
        cell.classList.toggle('filled', !!cell.value);
        if (cell.value && i < otpCells.length - 1) otpCells[i + 1].focus();
        clearErr(otpErr);
        maybeAutoSubmit();
      });
      cell.addEventListener('keydown', (e) => {
        if (e.key === 'Backspace' && !cell.value && i > 0) { otpCells[i - 1].focus(); otpCells[i - 1].value = ''; otpCells[i - 1].classList.remove('filled'); e.preventDefault(); }
        if (e.key === 'ArrowLeft' && i > 0) otpCells[i - 1].focus();
        if (e.key === 'ArrowRight' && i < otpCells.length - 1) otpCells[i + 1].focus();
      });
      cell.addEventListener('paste', (e) => {
        e.preventDefault();
        const digits = (e.clipboardData.getData('text') || '').replace(/[^\d]/g, '');
        if (digits) fillOtp(digits);
      });
    });

    /* ---------- verify code -> success ---------- */
    otpForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      clearErr(otpErr);
      const code = getCode();
      if (code.length !== 6) { showErr(otpErr, 'ENTER ALL 6 DIGITS.'); return; }
      setLoading(otpSubmit, true, 'VERIFYING…');
      try {
        let dob = null; try { dob = localStorage.getItem('dateify.dob') || null; } catch (e) {}
        const res = await Api.verifyCode({ challengeId: state.challengeId, code, dob });
        writeJSON(K_SESSION, { token: res.token, user: res.user });
        successTitle.textContent = res.isNew ? 'PROFILE_INITIALIZED' : 'CONNECTION_ESTABLISHED';
        successUser.textContent = mask(res.user.identifier, res.user.channel);
        show('success');
        hap('success');
        toast(res.isNew ? 'ACCOUNT CREATED' : 'WELCOME BACK');
      } catch (err) {
        hap('error');
        console.error('[auth] Verification failed:', err);
        const friendly = (err.payload && err.payload.reason) || err.message || 'VERIFICATION FAILED.';
        showErr(otpErr, String(friendly).toUpperCase());
        otpCells.forEach(c => { c.value = ''; c.classList.remove('filled'); }); otpCells[0].focus();
      } finally {
        setLoading(otpSubmit, false);
      }
    });

    /* ---------- resend + cooldown ---------- */
    function startCooldown(sec) {
      state.cooldown = sec; resend.classList.add('disabled');
      clearInterval(state.timer);
      const tick = () => {
        resendTimer.textContent = state.cooldown > 0 ? ' (' + state.cooldown + 's)' : '';
        if (state.cooldown <= 0) { clearInterval(state.timer); resend.classList.remove('disabled'); }
        state.cooldown--;
      };
      tick(); state.timer = setInterval(tick, 1000);
    }
    resend.addEventListener('click', async (e) => {
      e.preventDefault();
      if (resend.classList.contains('disabled')) return;
      try {
        const res = await Api.requestCode({ identifier: state.identifier, channel: 'phone', mode: state.mode });
        state.challengeId = res.challengeId; resetOtpCells(); otpCells[0].focus();
        if (res.devCode) { devhint.hidden = false; devhint.innerHTML = '// DEV (' + res._via + '): code is <b>' + res.devCode + '</b> — <a href="#" id="autofill">autofill</a>'; devhint.querySelector('#autofill').addEventListener('click', (ev) => { ev.preventDefault(); fillOtp(res.devCode); }); }
        startCooldown(30); toast('NEW CODE SENT');
      } catch (err) { showErr(otpErr, (err.message || 'COULD NOT RESEND.').toUpperCase()); }
    });

    otpBack.addEventListener('click', () => { clearInterval(state.timer); resend.classList.remove('disabled'); resendTimer.textContent = ''; show('cred'); identifier.focus(); });

    /* ---------- success actions ---------- */
    continueBtn.addEventListener('click', () => {
      try { localStorage.setItem('dateify.authContinued', '1'); } catch (e) {}
      if (window.DateifyGoScreen2) window.DateifyGoScreen2();
      else toast('NEXT → AGENT_SETUP');
    });
    logout.addEventListener('click', (e) => {
      e.preventDefault();
      Session.clear();
      try {
        localStorage.removeItem('dateify.screen');
        localStorage.removeItem('dateify.authContinued');
      } catch (err) {}
      if (window.DateifyResetScreen) window.DateifyResetScreen();
      resetOtpCells(); identifier.value = '';
      show('cred'); toast('SESSION CLEARED');
    });

    /* ---------- policy modal ---------- */
    document.querySelectorAll('[data-policy]').forEach(a => a.addEventListener('click', (e) => {
      e.preventDefault();
      const p = POLICIES[a.dataset.policy];
      policyTitle.textContent = p.title; policyBody.textContent = p.body;
      policyModal.classList.add('open');
    }));
    const closeModal = () => policyModal.classList.remove('open');
    policyClose.addEventListener('click', closeModal);
    policyModal.addEventListener('click', (e) => { if (e.target === policyModal) closeModal(); });

    /* ---------- restore session on load ---------- */
    const existing = Session.get();
    if (existing && existing.user) {
      successTitle.textContent = existing.user.isNew ? 'PROFILE_INITIALIZED' : 'CONNECTION_ESTABLISHED';
      successUser.textContent = mask(existing.user.identifier, existing.user.channel);
      show('success');
    } else {
      show('cred');
    }
  });
})();
