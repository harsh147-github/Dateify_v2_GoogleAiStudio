/* ============================================================
   Dateify — screen flow controller (Screen 1 -> Screen 2)
   ------------------------------------------------------------
   Screen 2 keeps the same terminal at the top; its inner content
   cross-fades from "WELCOME TO DATEIFY …" to the agent-setup copy
   (typed out, terminal-style), while everything below the
   terminal fades away and the agent-setup block fades in.
   ============================================================ */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // terminal copy for screen 2 (segments let us accent key phrases green)
  const AGENT_COPY = [
    { t: "Dateify is here to find you someone while you sleep alone right now so that you have a proper date planned by the time you wake up.\n\n" },
    { t: "The complete AI Infrastructure to make your dating life much more convenient.", c: 'green' }
  ];

  /* ---------- typewriter ---------- */
  let typeTimer = null;
  function renderInstant(container, segments) {
    if (typeTimer) { clearTimeout(typeTimer); typeTimer = null; }
    container.innerHTML = '';
    segments.forEach(seg => {
      const sp = document.createElement('span');
      if (seg.c) sp.className = seg.c;
      sp.textContent = seg.t;
      container.appendChild(sp);
    });
    const cur = document.createElement('span'); cur.className = 'cursor'; container.appendChild(cur);
  }
  function typeSegments(container, segments, speed) {
    if (reduced) { renderInstant(container, segments); return; }
    if (typeTimer) { clearTimeout(typeTimer); typeTimer = null; }
    container.innerHTML = '';
    const cursor = document.createElement('span'); cursor.className = 'cursor'; container.appendChild(cursor);
    let si = 0, ci = 0, span = null;
    (function step() {
      if (si >= segments.length) { typeTimer = null; return; }
      const seg = segments[si];
      if (ci === 0) { span = document.createElement('span'); if (seg.c) span.className = seg.c; container.insertBefore(span, cursor); }
      span.textContent += seg.t[ci++];
      if (ci >= seg.t.length) { si++; ci = 0; }
      typeTimer = setTimeout(step, speed || 16);
    })();
  }

  /* ---------- screen transitions ---------- */
  function isScreen2() { return $('below2') && !$('below2').hidden; }

  function setScreen2Instant() {
    $('below1').hidden = true; $('below1').classList.add('out');
    $('termScreen1').hidden = true;
    $('termScreen2').hidden = false; $('termScreen2').classList.remove('fading');
    renderInstant($('term2Body'), AGENT_COPY);
    const b2 = $('below2'); b2.hidden = false; b2.classList.remove('out');
  }

  function goScreen2(animated) {
    if (isScreen2()) return;
    localStorage.setItem('dateify.screen', '2');
    if (!animated || reduced) { setScreen2Instant(); return; }

    const below1 = $('below1'), below2 = $('below2');
    const s1 = $('termScreen1'), s2 = $('termScreen2'), body = $('term2Body');

    // 1) fade out everything below the terminal
    below1.classList.add('out');

    // 2) cross-fade the terminal's inner content
    s1.classList.add('fading');
    setTimeout(() => {
      s1.hidden = true; s1.classList.remove('fading');
      s2.hidden = false; s2.classList.add('fading');
      requestAnimationFrame(() => {
        s2.classList.remove('fading');
        typeSegments(body, AGENT_COPY, 15);
      });
    }, 350);

    // 3) once below1 is gone, fade the agent-setup block in
    setTimeout(() => {
      below1.hidden = true;
      below2.hidden = false; below2.classList.add('out');
      requestAnimationFrame(() => requestAnimationFrame(() => below2.classList.remove('out')));
    }, 450);
  }

  function resetToScreen1() {
    localStorage.setItem('dateify.screen', '1');
    if (typeTimer) { clearTimeout(typeTimer); typeTimer = null; }
    $('below2').hidden = true; $('below2').classList.add('out');
    $('termScreen2').hidden = true;
    $('termScreen1').hidden = false; $('termScreen1').classList.remove('fading');
    const b1 = $('below1'); b1.hidden = false; b1.classList.remove('out');
  }

  /* ---------- boot ---------- */
  const ready = (fn) => document.readyState === 'loading'
    ? document.addEventListener('DOMContentLoaded', fn) : fn();

  ready(function () {
    window.DateifyGoScreen2 = () => goScreen2(true);
    window.DateifyResetScreen = resetToScreen1;

    const buildBtn = $('buildAgentBtn');

    // gender capture — drives the opposite-gender AI persona (Screen 4) and the
    // café date partners (Screen 6). Gate the build until a choice is made.
    const genderPick = $('genderPick');
    function selectGender(g) {
      try { localStorage.setItem('dateify.gender', g); } catch (e) {}
      if (genderPick) genderPick.querySelectorAll('.authtab').forEach(b => b.classList.toggle('active', b.dataset.gender === g));
      if (buildBtn) buildBtn.disabled = false;
      const hint = $('genderHint');
      if (hint) {
        hint.textContent = g === 'other'
          ? '// your agent dates across all genders and optimizes for best compatibility'
          : '// your agent dates the opposite gender on your behalf';
      }
    }
    if (genderPick) {
      genderPick.querySelectorAll('.authtab').forEach(b => b.addEventListener('click', () => selectGender(b.dataset.gender)));
      const saved = localStorage.getItem('dateify.gender');
      if (saved) selectGender(saved);
    }

    if (buildBtn) buildBtn.addEventListener('click', () => {
      (window.DateifyToast || (() => {}))('AGENT_BUILDER — starting…');
      window.DateifyFlow.go('import.html');
    });

    // Restore agent setup only after explicit auth continue (never skip login UI).
    const continued = localStorage.getItem('dateify.authContinued') === '1';
    const onScreen2 = localStorage.getItem('dateify.screen') === '2';
    const session = window.DateifyAuth && window.DateifyAuth.Session.get();
    if (onScreen2 && session && continued) setScreen2Instant();
  });
})();
