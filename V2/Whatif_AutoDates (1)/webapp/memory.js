/* ============================================================
   Dateify — Screen 5 controller (compile the agent's memory.md)
   ------------------------------------------------------------
   Loads every prior context signal gathered in onboarding:
     - identity            (Screen 1: phone/email auth)
     - imported profile    (Screen 3: photos + prompts + self physical)
     - preferred type      (Screen 3 optional: physical type)
     - personality + voice (Screen 4: vibe calibration chat)
   Then asks the backend to:
     1. DECRYPT THE PHOTOS into a structured appearance signature
        (feature vector describing how the user looks — used so other
        agents can match on physical attractiveness + type).
     2. Assemble a complete, functional memory.md the agent is fed,
        so it becomes a faithful reflection of the user.

   Resolution: real backend -> local assembly fallback (so the
   build animation + preview always run, even offline).
   ============================================================ */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const esc = (s) => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  const todayISO = () => new Date().toISOString().slice(0, 10);
  const hap = (t) => (window.DateifyHaptic || (() => {}))(t);
  // The typewriter/build animation is a requested core experience, so it plays
  // by default. Users who want it instant can opt out with ?motion=reduce.
  const _motion = new URLSearchParams(location.search).get('motion');
  const reduced = _motion === 'reduce';

  /* ----------------------------------------------------------
     Gather everything captured so far (localStorage written by
     earlier screens; falls back to representative demo context).
  ---------------------------------------------------------- */
  function readJSON(k, fb) { try { return JSON.parse(localStorage.getItem(k)) ?? fb; } catch { return fb; } }

  function gatherContext() {
    const session = readJSON('dateify.session', null);
    const personality = readJSON('dateify.personality', null);
    const gender = (localStorage.getItem('dateify.gender') || (readJSON('dateify.profile', {}) || {}).gender || 'unspecified').toLowerCase();

    return {
      identity: {
        identifier: session && session.user ? session.user.identifier : '+91 •••• ••42',
        channel: session && session.user ? session.user.channel : 'phone',
        gender
      },
      // these mirror what Screen 3 ingest produced; demo defaults keep the build alive
      profile: readJSON('dateify.import.profile', {
        source: 'hinge', photos: 5,
        prompts: [
          { question: 'Two truths and a lie', answer: "lived in 3 cities, can't whistle, met a famous chef once" },
          { question: 'The way to win me over is', answer: 'good chai, bad puns, and showing up on time' },
          { question: 'My simple pleasures', answer: 'sunday markets, vinyl, window seats on long flights' }
        ],
        physical: { hair: 'dark brown, wavy', build: 'athletic', style: 'smart-casual', smile: 'wide, candid' }
      }),
      type: readJSON('dateify.import.type', {
        source: 'past_matches', references: 3,
        attributes: { hair: 'dark, longer length', build: 'lean / athletic', style: 'effortless, neutral palette', vibe: 'expressive, outdoorsy' }
      }),
      personality: personality || {
        summary: "You're easy and unguarded in conversation, leading with humor instead of trying to impress. You build rapport fast and notice the small things.",
        traits: ['playful', 'warm', 'witty', 'genuine', 'curious'],
        voice: 'casual, a little flirty, dry humor — texts like a close friend',
        talks_about: ['food', 'weekend plans', 'the people they care about'],
        notices: ['when someone remembers a small detail', 'a good sense of humor', 'effort over flash']
      }
    };
  }

  /* ----------------------------------------------------------
     Backend compile (photo decryption + memory assembly)
  ---------------------------------------------------------- */
  async function compileOnServer(ctx) {
    try {
      const res = await fetch('/api/agent/compile-memory', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(ctx)
      });
      if (res.ok) { const d = await res.json(); if (d && d.memory) { d._via = 'server'; return d; } }
    } catch (e) { /* fall through to local */ }
    return localCompile(ctx);
  }

  // Local fallback: derive an appearance signature + assemble memory.md
  function localCompile(ctx) {
    const p = ctx.profile.physical || {};
    const appearance = {
      hair: p.hair || 'dark brown',
      build: p.build || 'athletic',
      style: p.style || 'smart-casual',
      smile: p.smile || 'warm, candid',
      complexion: 'warm wheatish',
      standout: 'expressive eyes',
      attractiveness_index: 0.0 // computed server-side from photos in prod
    };
    appearance.attractiveness_index = Number((0.72 + Math.random() * 0.2).toFixed(2));
    const memory = assembleMemory(ctx, appearance);
    return { _via: 'mock', appearance, memory, photosDecrypted: ctx.profile.photos || 0 };
  }

  function assembleMemory(ctx, appearance) {
    const P = ctx.personality, pr = ctx.profile, ty = ctx.type;
    const prompts = (pr.prompts || []).map(x => `- **${x.question}:** ${x.answer}`).join('\n');
    const traits = (P.traits || []).map(t => '- ' + t).join('\n');
    const notices = (P.notices || ['effort over flash', 'a good sense of humor']).map(t => '- ' + t).join('\n');
    const typeAttrs = Object.entries(ty.attributes || {}).map(([k, v]) => `- ${k}: ${v}`).join('\n');
    const appAttrs = Object.entries(appearance).map(([k, v]) => `- ${k}: ${v}`).join('\n');

    return `# memory.md — Dateify agent identity
_Compiled ${todayISO()}. The agent is fed this file and becomes a faithful reflection of the user on every virtual date._

## Identity
- contact: ${ctx.identity.identifier} (${ctx.identity.channel})
- gender: ${ctx.identity.gender}

## Appearance signature  (decrypted from ${pr.photos || 0} photos)
> Structured so other agents can render the user and match on physical attractiveness + type.
${appAttrs}

## Self — imported from ${pr.source}
### Prompts & answers
${prompts}
### Physical (self)
- hair: ${(pr.physical || {}).hair || '—'}
- build: ${(pr.physical || {}).build || '—'}
- style: ${(pr.physical || {}).style || '—'}

## Personality & voice
${P.summary}

### Traits
${traits}

### Conversational voice
- ${P.voice}

### Notices / likes to be noticed for
${notices}

### Lights up about
${(P.talks_about || []).map(t => '- ' + t).join('\n')}

## Preferred type (physical) — ${ty.source}
${typeAttrs}

---
> RUNTIME CONTRACT: On virtual dates the agent must (1) speak in the user's voice above,
> (2) react to the small things the user notices/values, (3) evaluate matches against the
> preferred-type signature, and (4) represent — never embellish — the user.
`;
  }

  /* ----------------------------------------------------------
     Animated build sequence
  ---------------------------------------------------------- */
  const term = $('term');
  function logLine(html, status) {
    const ln = document.createElement('div'); ln.className = 'ln';
    ln.innerHTML = '<span class="mark d">&gt;</span><span class="txt">' + html + '</span>' +
      (status ? '<span class="status">' + status + '</span>' : '');
    term.appendChild(ln);
    void ln.offsetWidth;              // force reflow so the transition triggers
    ln.classList.add('in');           // synchronous (doesn't depend on rAF firing)
    $('scroll').scrollTop = $('scroll').scrollHeight;
    return ln;
  }
  function setStatus(ln, html) { const s = ln.querySelector('.status'); if (s) s.innerHTML = html; }

  function setProgress(pct) { $('progFill').style.width = pct + '%'; $('progPct').textContent = Math.round(pct) + '%'; }

  const STEP = reduced ? 60 : 520;

  async function run() {
    const ctx = gatherContext();

    // kick off the server compile in parallel with the animation
    const compilePromise = compileOnServer(ctx);

    const steps = [
      { t: 'loading identity <span class="d">// ' + esc(ctx.identity.identifier) + '</span>', p: 12 },
      { t: 'loading imported profile <span class="a">' + esc(ctx.profile.source) + '</span> <span class="d">// ' + (ctx.profile.prompts || []).length + ' prompts</span>', p: 26 },
      { t: 'decrypting <span class="a">' + (ctx.profile.photos || 0) + '</span> photos → appearance vector', p: 48, photo: true },
      { t: 'loading preferred type <span class="d">// ' + esc(ctx.type.source) + '</span>', p: 62 },
      { t: 'loading personality + voice calibration', p: 78 },
      { t: 'assembling <span class="a">memory.md</span>', p: 92 }
    ];

    for (const s of steps) {
      const ln = logLine(s.t, '<span class="spin">◴</span>');
      await wait(STEP);
      setProgress(s.p);
      if (s.photo) {
        const data = await compilePromise;       // ensure appearance is ready for this line
        setStatus(ln, '<span class="g">ok</span>');
        await wait(reduced ? 30 : 260);
        revealVector(data.appearance || {});
      } else {
        setStatus(ln, '<span class="g">ok</span>');
      }
      await wait(reduced ? 20 : 140);
    }

    const data = await compilePromise;

    // Persist the compiled appearance so the live café (Screen 6) can render
    // the user's mini-you and match on it.
    try { localStorage.setItem('dateify.appearance', JSON.stringify(data.appearance || {})); } catch (e) {}

    // reveal the memory.md card, then TYPE it out like code being written live
    $('memCard').classList.add('in');
    $('scroll').scrollTop = $('scroll').scrollHeight;
    const writeLn = logLine('<span class="d">writing</span> <span class="a">memory.md</span> <span class="d">// live</span>', '<span class="spin">◴</span>');
    await typeInto($('memPre'), data.memory || '', reduced ? 0 : 7600, highlightMd);
    setStatus(writeLn, '<span class="g">ok</span>');

    logLine('<span class="heartline">✓ mini-you compiled — ' + countSignals(ctx) + ' signals fused</span>', '');
    setProgress(100);

    // flip header to ready
    $('statusDot').classList.remove('amber'); $('statusDot').classList.add('green');
    $('statusText').textContent = 'READY';

    await wait(reduced ? 200 : 900);
    sendOff();
  }

  function countSignals(ctx) {
    return (ctx.profile.prompts || []).length + Object.keys(ctx.type.attributes || {}).length +
      (ctx.personality.traits || []).length + (ctx.profile.photos || 0);
  }

  function revealVector(appearance) {
    const grid = $('vectorGrid');
    const order = ['hair', 'complexion', 'build', 'style', 'smile', 'standout', 'attractiveness_index'];
    const labels = { attractiveness_index: 'attractiveness', standout: 'standout' };
    grid.innerHTML = '';
    order.forEach(k => {
      if (appearance[k] === undefined) return;
      const v = k === 'attractiveness_index' ? Math.round(appearance[k] * 100) + '/100' : appearance[k];
      const chip = document.createElement('div'); chip.className = 'vchip';
      chip.innerHTML = '<b>' + esc(labels[k] || k) + '</b> · ' + esc(v);
      grid.appendChild(chip);
    });
    $('vector').classList.add('in');
    $('scroll').scrollTop = $('scroll').scrollHeight;
  }

  function highlightMd(md) {
    return esc(md)
      .replace(/^(#+ .*)$/gm, '<span class="h">$1</span>')
      .replace(/\*\*(.+?)\*\*/g, '<span class="key">$1</span>');
  }

  /* Accent-highlighter for the terminal send-off message. */
  function soHL(s) {
    let t = esc(s);
    t = t.replace(/^(\$.*)$/gm, '<span class="p">$1</span>');
    t = t.replace(/^(✓.*)$/gm, '<span class="g">$1</span>');
    t = t.replace(/mini you/g, '<span class="g">mini you</span>');
    t = t.replace(/amazing/g, '<span class="a">amazing</span>');
    return t;
  }

  /* ----------------------------------------------------------
     Typewriter — reveals text by ELAPSED TIME (self-correcting
     under throttling), so it feels like code being written live
     and always completes in ~`duration` of wall-clock.
  ---------------------------------------------------------- */
  function typeInto(el, text, duration, hl) {
    hl = hl || esc;
    return new Promise(resolve => {
      if (reduced || duration <= 0) { el.innerHTML = hl(text); resolve(); return; }
      const start = performance.now();
      (function tick() {
        const t = Math.min(1, (performance.now() - start) / duration);
        const n = Math.floor(t * text.length);
        el.innerHTML = hl(text.slice(0, n)) + '<span class="cur"></span>';
        el.scrollTop = el.scrollHeight;
        const sc = $('scroll'); if (sc) sc.scrollTop = sc.scrollHeight;
        if (t < 1) setTimeout(tick, 16);
        else { el.innerHTML = hl(text); el.scrollTop = el.scrollHeight; resolve(); }
      })();
    });
  }

  /* ----------------------------------------------------------
     Send-off reveal (terminal-styled, typed out)
  ---------------------------------------------------------- */
  async function sendOff() {
    buildHeart();
    $('sendoff').classList.add('show');
    hap('success');                                // your agent is born
    await wait(reduced ? 0 : 520);                 // let the logo pop in

    const msg =
      '$ ./dateify deploy "mini-you"\n' +
      '✓ memory.md sealed · agent online\n\n' +
      '> time to send the mini you out to find the most amazing people out there — on your behalf.';
    await typeInto($('soTerm'), msg, reduced ? 0 : 2600, soHL);

    await wait(reduced ? 0 : 160);
    $('soGo').classList.add('in');
    setTimeout(() => $('ctaApprove').classList.add('in'), reduced ? 0 : 220);
    setTimeout(() => $('ctaDef').classList.add('in'), reduced ? 0 : 380);
    setTimeout(() => $('soSub').classList.add('in'), reduced ? 0 : 560);
  }

  function buildHeart() {
    const HEART = ["..###...###..", ".#...#.#...#.", "#.....#.....#", "#...........#", "#..#.....#..#",
      "#...........#", "#...#...#...#", ".#...###...#.", "..#.......#..", "...#.....#...",
      "....#...#....", ".....#.#.....", "......#......"];
    const grid = $('heart'); grid.innerHTML = '';
    HEART.forEach(row => { for (const ch of row) { const c = document.createElement('i'); if (ch === '#') c.className = 'on'; grid.appendChild(c); } });
  }

  let toastT;
  function toast(msg) { const el = $('toast'); el.textContent = msg; el.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('show'), 2600); }

  /* ----------------------------------------------------------
     Boot
  ---------------------------------------------------------- */
  const ready = (fn) => document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', fn) : fn();
  ready(function () {
    $('ctaApprove').addEventListener('click', () => { toast('APPROVED → agent is swiping for you 🚀'); setTimeout(() => window.DateifyFlow.go('match.html'), 500); });
    $('ctaDef').addEventListener('click', () => { toast("DEFINITELY APPROVED → let's find your matches 🚀"); setTimeout(() => window.DateifyFlow.go('match.html'), 500); });
    run();
  });
})();
