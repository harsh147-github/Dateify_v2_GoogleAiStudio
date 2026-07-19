/* ============================================================
   Dateify — Screen 6 (LANDING): intimate live café
   ------------------------------------------------------------
   Redesigned for a 1:1 stage. The user only ever sees TWO people:
   their own "mini-you" agent and the ONE candidate it is currently
   on a date with — for an intimate feel and minimal render cost.
   Names are never shown; only a single initial (privacy).

   The café is a fixed, focused render (no panning a whole room):
   a warm, blurred café depth layer + a sharp foreground two-person
   table, with light parallax for a 3D feel and a baker working in
   the background for life.

   Conversation engine: backend → in-preview Claude → mock.
   Bottom tray is a clean terminal; matched people are reachable via
   the PROFILES CTA as initial-only cards.
   ============================================================ */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const esc = (s) => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  const readJSON = (k, fb) => { try { return JSON.parse(localStorage.getItem(k)) ?? fb; } catch { return fb; } };
  const rnd = (a) => a[Math.floor(Math.random() * a.length)];
  // Offline fake dates are OFF in the real app — a user must always be on the
  // real server. Only a developer previewing statically opts in via
  // localStorage['dateify.allowMock']='1'. Otherwise an unreachable server
  // shows an honest message, never a fabricated date.
  const MOCK_OK = (() => { try { return localStorage.getItem('dateify.allowMock') === '1'; } catch { return false; } })();
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  const ROUNDS = 3;
  const hap = (t) => (window.DateifyHaptic || (() => {}))(t);
  // 3D café renderer (cafe3d.bundle.js). When present, the visual primitives
  // below delegate to it and the 2D café scene is hidden.
  const C3D = (typeof window !== 'undefined' && window.DateifyCafe3D) ? window.DateifyCafe3D : null;
  const roleOf = (el) => (el === youEl ? 'you' : 'them');

  /* ---------------- persisted filters ----------------
     Read once on boot so the café actually honours what the user set in the
     Filters sheet last session (age range, distance, min-vibe, intent). */
  const FILTERS = Object.assign(
    { ageMin: 24, ageMax: 32, dist: 15, vibeTh: 78, intent: 'something real' },
    readJSON('dateify.filters', {})
  );
  let VIBE_TH = clampNum(FILTERS.vibeTh, 40, 95);
  function clampNum(v, lo, hi) { v = +v; if (!isFinite(v)) v = lo; return Math.max(lo, Math.min(hi, v)); }
  function saveFilters() { try { localStorage.setItem('dateify.filters', JSON.stringify(FILTERS)); } catch (e) {} }

  /* ---------------- pixel heart (brand logo) ---------------- */
  (function heart() {
    const H = ["..###...###..", ".#...#.#...#.", "#.....#.....#", "#...........#", "#..#.....#..#",
      "#...........#", "#...#...#...#", ".#...###...#.", "..#.......#..", "...#.....#...",
      "....#...#....", ".....#.#.....", "......#......"];
    const g = $('heart'); if (!g) return;
    H.forEach(r => { for (const c of r) { const i = document.createElement('i'); if (c === '#') i.className = 'on'; g.appendChild(i); } });
  })();

  /* ---------------- user context ---------------- */
  const persona = readJSON('dateify.personality', {
    summary: "easy, warm, leads with humor", traits: ['playful', 'warm', 'witty', 'genuine', 'curious'],
    voice: 'casual, a little flirty, dry humor', talks_about: ['food', 'weekends', 'travel']
  });
  const appearance = readJSON('dateify.appearance', null);   // optional {skin, hair}
  const userGender = (localStorage.getItem('dateify.gender') ||
    (readJSON('dateify.import.profile', {}) || {}).gender || 'female').toLowerCase();
  const isFemUser = ['female', 'woman', 'f'].includes(userGender);
  const isOtherUser = ['other', 'nonbinary', 'non-binary', 'nb'].includes(userGender);
  const candGender = isOtherUser ? (Math.random() < 0.5 ? 'male' : 'female') : (isFemUser ? 'male' : 'female');

  /* ---------------- look palettes ---------------- */
  const SKIN = ['#f0cda6', '#e7bd92', '#d8a878', '#c68b5b', '#a9693c'];
  const HAIRC = ['#1c1714', '#2b2320', '#3f2a1d', '#5a3a22', '#0e0c0b', '#704a2b'];
  const SHIRTS = ['#ff5876', '#f0b56a', '#8b7ad0', '#5b8fd0', '#54b783', '#e07a9a', '#d8d2c6'];
  const HS_F = ['hs-long', 'hs-bob', 'hs-pony', 'hs-long', 'hs-curly'];
  const HS_M = ['hs-quiff', 'hs-short', 'hs-bun', 'hs-fade', 'hs-curly'];
  // internal letters only — used as the privacy-safe initial; no full names anywhere
  const INITIALS = 'ARKMNDSVTIZOLPEJ'.split('');
  const TRAITS = ['adventurous', 'bookish', 'foodie', 'gym-rat', 'artsy', 'sarcastic', 'ambitious', 'goofy', 'old-soul', 'spontaneous', 'creative', 'chill'];

  function look(gender) {
    return { skin: rnd(SKIN), hair: rnd(HAIRC), shirt: rnd(SHIRTS),
      hs: gender === 'female' ? rnd(HS_F) : rnd(HS_M), fem: gender === 'female' };
  }
  /* ---------------- persisted match queue (from Screen 5.5) — elite only ---------------- */
  let matchQueue = readJSON('dateify.matchQueue', []);
  if (!Array.isArray(matchQueue)) matchQueue = [];
  matchQueue = matchQueue
    .filter((c) => (c.compatibility || 0) >= 76)
    .sort((a, b) => (b.compatibility || 0) - (a.compatibility || 0))
    .slice(0, 3);
  let queueIndex = 0;

  function candidateFromQueue(i) {
    if (!matchQueue.length) return null;
    const c = matchQueue[queueIndex % matchQueue.length];
    queueIndex++;
    const g = (c.gender || candGender).toLowerCase();
    const lk = look(g === 'female' ? 'female' : 'male');
    const lo = Math.min(FILTERS.ageMin, FILTERS.ageMax);
    const hi = Math.max(FILTERS.ageMin, FILTERS.ageMax);
    return Object.assign(lk, {
      initial: c.initial || 'A',
      name: c.initial || 'A',
      gender: g,
      age: c.age || (lo + Math.floor(Math.random() * (hi - lo + 1))),
      dist: 1 + Math.floor(Math.random() * Math.max(1, FILTERS.dist)),
      traits: c.traits || [rnd(TRAITS), rnd(TRAITS)],
      agentId: c.agentId || null,
      compatibility: c.compatibility,
      real: !!c.real
    });
  }

  function makeCandidate(i) {
    const fromQueue = candidateFromQueue(i);
    if (fromQueue) return fromQueue;
    const lk = look(candGender);
    const initial = INITIALS[i % INITIALS.length];
    const lo = Math.min(FILTERS.ageMin, FILTERS.ageMax), hi = Math.max(FILTERS.ageMin, FILTERS.ageMax);
    return Object.assign(lk, {
      initial, name: initial, gender: candGender,           // name === initial: nothing else is ever shown
      age: lo + Math.floor(Math.random() * (hi - lo + 1)),
      dist: 1 + Math.floor(Math.random() * Math.max(1, FILTERS.dist)),
      traits: [rnd(TRAITS), rnd(TRAITS)]
    });
  }

  /* ---------------- build an avatar ---------------- */
  function buildAgent(cfg) {
    const el = document.createElement('div');
    el.className = 'agent ' + (cfg.hs || 'hs-short') + (cfg.fem ? ' lash' : '') + (cfg.you ? ' you' : '') + (cfg.r ? ' r' : '');
    el.style.left = cfg.left;
    el.style.bottom = cfg.bottom;
    applyLook(el, cfg);
    el.innerHTML =
      '<div class="you-tag">' + (cfg.you ? 'YOU' : esc(cfg.initial || '·')) + '</div>' +
      '<div class="fig">' +
        '<div class="bubble"></div>' +
        '<div class="hairBack"></div>' +
        '<div class="head">' +
          '<div class="hair"></div>' +
          '<span class="brow l"></span><span class="brow r"></span>' +
          '<span class="eye l"></span><span class="eye r"></span>' +
          '<span class="nose"></span><span class="lips"></span>' +
          '<span class="blush l"></span><span class="blush r"></span>' +
        '</div>' +
        '<div class="neck"></div>' +
        '<div class="body"></div>' +
        (cfg.you ? '<div class="ring"></div>' : '') +
        '<div class="seat"></div>' +
      '</div>';
    return el;
  }
  function applyLook(el, cfg) {
    el.style.setProperty('--skin', cfg.skin);
    el.style.setProperty('--hairc', cfg.hair);
    el.style.setProperty('--shirt', cfg.shirt);
    el.style.setProperty('--lip', cfg.fem ? '#d65f6e' : '#b07a64');
  }
  function reskin(el, cfg) {
    el.className = 'agent ' + (cfg.hs || 'hs-short') + (cfg.fem ? ' lash' : '') + ' r';
    applyLook(el, cfg);
    el.querySelector('.you-tag').textContent = cfg.initial || '·';
    if (C3D) C3D.seatCandidate({ skin: cfg.skin, hair: cfg.hair, shirt: cfg.shirt, initial: cfg.initial, fem: cfg.fem });
  }
  const talk = (el, on) => { if (C3D && el) C3D.talk(roleOf(el), on); if (el) el.classList.toggle('talking', !!on); };
  function say(el, t, dur) {
    if (C3D && el) { C3D.say(roleOf(el), t, dur); return; }
    const b = el.querySelector('.bubble'); b.textContent = t; b.classList.add('show'); clearTimeout(b._t); b._t = setTimeout(() => b.classList.remove('show'), dur || 2500);
  }
  function hush(el) {
    if (C3D && el) { C3D.hush(roleOf(el)); return; }
    const b = el.querySelector('.bubble'); if (b) b.classList.remove('show');
  }
  function emote(el, type) {
    if (C3D && el) { C3D.emote(roleOf(el), type); return; }
    const e = document.createElement('div'); e.className = 'em ' + type; e.style.left = (42 + Math.random() * 18) + '%'; el.querySelector('.fig').appendChild(e); setTimeout(() => e.remove(), 1800);
  }

  /* ---------------- light parallax (the "3D interactive" feel) ---------------- */
  function initParallax() {
    const bg = $('bg'), scene = $('scene'), stage = $('stage');
    if (!bg || !scene || !stage) return;
    let tx = 0, ty = 0, cx = 0, cy = 0, raf = 0;
    function loop() {
      cx += (tx - cx) * 0.08; cy += (ty - cy) * 0.08;
      bg.style.transform = 'scale(1.14) translate(' + (cx * 14) + 'px,' + (cy * 9) + 'px)';
      scene.style.transform = 'translate(' + (cx * -22) + 'px,' + (cy * -7) + 'px)';
      if (Math.abs(tx - cx) > 0.001 || Math.abs(ty - cy) > 0.001) raf = requestAnimationFrame(loop); else raf = 0;
    }
    function set(nx, ny) { tx = clamp(nx, -1, 1); ty = clamp(ny, -1, 1); if (!raf) raf = requestAnimationFrame(loop); }
    stage.addEventListener('pointermove', (e) => {
      const r = stage.getBoundingClientRect();
      set((e.clientX - r.left) / r.width * 2 - 1, (e.clientY - r.top) / r.height * 2 - 1);
    });
    stage.addEventListener('pointerleave', () => set(0, 0));
    if (window.DeviceOrientationEvent) {
      window.addEventListener('deviceorientation', (e) => {
        if (e.gamma == null) return;
        set(clamp(e.gamma / 30, -1, 1), clamp((e.beta - 45) / 30, -1, 1));
      });
    }
  }

  /* ---------------- conversation engine ---------------- */
  const Engine = {
    mode: 'unknown',
    async converse(cand, round) {
      const payload = {
        you: Object.assign({}, persona, { summary: persona.summary, voice: persona.voice, traits: persona.traits, talks_about: persona.talks_about }),
        candidate: Object.assign({}, cand, { compatibility: cand.compatibility }),
        round, userGender, candGender
      };
      let res = null;
      try { res = await fetch('/api/agent/date/converse', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }); } catch (e) {}
      // Free-tier paywall: the server caps free dates/day and returns 402. Show
      // the upgrade modal and STOP — do not fall through to a free mock date.
      if (res && res.status === 402) {
        let d = {}; try { d = await res.json(); } catch (e) {}
        // Testing/feedback phase: server says showPaywall=false → don't surface
        // any Razorpay CTA to testers. Billing stays fully wired underneath.
        if (d.showPaywall && window.DateifyPaywall) window.DateifyPaywall.show(d.upgrade);
        const err = new Error('UPGRADE_REQUIRED'); err.paywall = true; err.showPaywall = !!d.showPaywall; throw err;
      }
      try { if (res && res.ok) { const d = await res.json(); if (d && d.exchange) { this.mode = 'server'; return d; } } } catch (e) {}
      if (window.claude && typeof window.claude.complete === 'function') {
        try {
          const prompt =
            "Simulate a realistic, deeper café first-date conversation between two people and judge compatibility honestly.\n" +
            "PERSON A voice: " + (persona.voice || 'casual') + "; traits: " + (persona.traits || []).join(', ') + "; talks about: " + (persona.talks_about || []).join(', ') + ".\n" +
            "PERSON B traits: " + cand.traits.join(', ') + ".\n" +
            "Write 12 ALTERNATING lines starting with B greeting A. Progress naturally: greeting -> real question -> revealing answer -> curiosity -> a laugh or small disagreement -> deepening -> a hint of where it goes. " +
            "Each line <=18 words, natural texting voice, warm and a little flirty, not interview-y, no repeats. " +
            "Then score compatibility 0-100 honestly and a specific 4-6 word reason.\n" +
            'STRICT JSON: {"exchange":[{"from":"them|you","text":"..."}],"compatibility":N,"reason":"..."}';
          const out = await window.claude.complete(prompt);
          const j = JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1));
          if (j && j.exchange) { this.mode = 'claude'; return j; }
        } catch (e) {}
      }
      if (MOCK_OK) { this.mode = 'mock'; return mockConverse(cand); }
      throw Object.assign(new Error("Can't reach Dateify — check your connection."), { network: true });
    }
  };
  function mockConverse(cand) {
    const ex = [
      { from: 'them', text: rnd(["hey! you're even harder to read in person 😏", "okay you actually showed up — points already."]) },
      { from: 'you',  text: rnd(["ha, i contain multitudes. mostly snacks.", "guilty — better in person than on paper."]) },
      { from: 'them', text: rnd(["so what actually makes you light up?", "real question: what's your ideal sunday?"]) },
      { from: 'you',  text: rnd(["slow mornings, good coffee, then something spontaneous.", "honestly? cooking for people i like."]) },
      { from: 'them', text: rnd(["that's attractive, i can't cook at all.", "spontaneous how? give me an example."]) },
      { from: 'you',  text: rnd(["road trip, no plan, just playlists.", "i'll teach you — low bar, promise."]) },
      { from: 'them', text: rnd(["dangerous, i'd say yes to that.", "you're funnier than your profile let on."]) },
      { from: 'you',  text: rnd(["careful, i might actually like you.", "the profile's shy. i'm not."]) },
      { from: 'them', text: rnd(["what's a dealbreaker for you, honestly?", "what are you actually looking for?"]) },
      { from: 'you',  text: rnd(["someone who shows up. consistency over chaos.", "something real, not another talking stage."]) },
      { from: 'them', text: rnd(["okay we might be on the same page.", "that's exactly what i needed to hear."]) },
      { from: 'you',  text: rnd(["so… second coffee sometime?", "i'd see you again, not gonna lie."]) }
    ];
    const overlap = cand.traits.filter(t => (persona.traits || []).includes(t)).length;
    const compatibility = clamp(52 + overlap * 13 + Math.floor(Math.random() * 36), 30, 98);
    return { exchange: ex, compatibility, reason: rnd(['easy banter, real spark', 'funny, warm, in sync', 'aligned on what matters', 'curious + playful click']) };
  }

  /* ---------------- the two seats ---------------- */
  let youEl, candEl, round = 0, currentCand = null;

  function makeAgentStub(initial) {
    const bubble = { textContent: '', classList: { add() {}, remove() {} }, _t: null };
    const fig = { appendChild() {} };
    return {
      _stub: true,
      style: { opacity: '1', setProperty() {} },
      className: '',
      classList: { toggle() {} },
      querySelector(sel) {
        if (sel === '.bubble') return bubble;
        if (sel === '.fig') return fig;
        if (sel === '.you-tag') return { textContent: initial || '·' };
        return null;
      },
      animate: null
    };
  }
  let matches = readJSON('dateify.matches', []);
  if (!Array.isArray(matches)) matches = [];
  function saveMatches() { try { localStorage.setItem('dateify.matches', JSON.stringify(matches.slice(-60))); } catch (e) {} }

  const setVibe = (v) => { $('vibeNum').textContent = Math.round(v); $('vibeFill').style.width = clamp(v, 0, 100) + '%'; };
  const stSub = (html) => { $('stSub').innerHTML = html; };
  // Terminal-style date transcript (replaces the old ragdoll speech bubbles).
  function dateLog(html) {
    const el = $('dateLog'); if (!el) return;
    const d = document.createElement('div');
    let cls = 'dl';
    if (html.includes('who-tag')) cls += ' dl-you';
    else if (html.includes('them-tag')) cls += ' dl-them';
    else cls += ' dl-meta';
    d.className = cls;
    d.innerHTML = html;
    el.appendChild(d); el.scrollTop = el.scrollHeight;
  }
  function dateLogClear() { const el = $('dateLog'); if (el) el.innerHTML = ''; }
  function setSeat(cand) { $('stAv').textContent = cand ? cand.initial : '·'; }

  async function playRound() {
    round++;
    if (round > ROUNDS) return rest();
    $('roundChip').textContent = 'DATE ' + round;

    const cand = makeCandidate(round - 1); currentCand = cand;
    // the previous partner leaves, the new one sits down
    candEl.style.opacity = '0';
    await wait(280);
    reskin(candEl, cand);
    setSeat(cand);
    if (candEl.animate) candEl.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 420, easing: 'ease-out' });
    candEl.style.opacity = '1';
    stSub('<span class="who" style="background:' + cand.shirt + '">' + cand.initial + '</span> just sat down…');
    dateLogClear();
    dateLog('<span class="dl-head">── date ' + round + ' · your agent × ' + esc(cand.initial) + ' ──</span>');
    setVibe(0);
    await wait(620);

    let data;
    try { data = await Engine.converse(cand, round); }
    catch (e) {
      if (e && e.paywall) { // hit the free limit — pause the loop
        if (e.showPaywall) {
          stSub('<span class="p">$</span> free date used · upgrade to keep your agent dating');
          dateLog('<span class="dl-pass">// daily free date used — upgrade to keep your agent dating</span>');
        } else {
          // Testing phase: no paywall CTA — neutral copy only.
          stSub('<span class="p">$</span> free date used for today · check back tomorrow');
          dateLog('<span class="dl-pass">// daily free date used — check back tomorrow for another</span>');
        }
        setSeat(null);
        return;
      }
      if (!MOCK_OK) { // real app: never fabricate a date — tell the user honestly
        stSub('<span class="p">!</span> can\'t reach the server — check your connection');
        dateLog('<span class="dl-pass">// couldn\'t reach Dateify — check your connection and try again</span>');
        setSeat(null);
        return;
      }
      data = mockConverse(cand);
    }
    const target = clamp(data.compatibility, 0, 100);
    const lines = data.exchange || [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const sp = line.from === 'you' ? youEl : candEl, ls = line.from === 'you' ? candEl : youEl;
      talk(sp, true); talk(ls, false); hush(ls);
      // pace each line by its length so longer lines linger (a real, readable convo)
      const readMs = clamp(2600 + line.text.length * 55, 2800, 5200);
      say(sp, line.text, readMs);
      stSub((line.from === 'you' ? '<span class="a">you</span>' : '<span class="who" style="background:' + cand.shirt + '">' + cand.initial + '</span>') + ' ' + esc(line.text));
      dateLog(line.from === 'you'
        ? '<span class="who-tag">you&gt;</span><span class="txt">' + esc(line.text) + '</span>'
        : '<span class="them-tag" style="color:' + cand.shirt + '">' + esc(cand.initial) + '&gt;</span><span class="txt">' + esc(line.text) + '</span>');
      setVibe(Math.round(target * ((i + 1) / lines.length) * (0.72 + Math.random() * 0.28)));
      if (Math.random() < 0.55) emote(sp, rnd(['spark', 'star']));
      if (target >= VIBE_TH && Math.random() < 0.45) emote(ls, 'heart');
      await wait(readMs - 350);
    }
    talk(youEl, false); talk(candEl, false); hush(youEl); hush(candEl);
    setVibe(target);
    await wait(360);
    verdict(cand, data, target);
  }

  function verdict(cand, data, target) {
    const matched = target >= VIBE_TH;
    if (matched) {
      matches.push({ initial: cand.initial, age: cand.age, vibe: target, shirt: cand.shirt, reason: data.reason, traits: cand.traits, at: Date.now() });
      saveMatches();
      updateProfiles(); burstHearts();
      hap('match');
    } else {
      hap('light');
    }
    showBurst(matched, matched ? (data.reason || 'great match') : 'not quite the one');
    stSub(matched ? '<span class="a">✦ MATCH</span> · saved to your profiles' : 'agent passed · onto the next');
    dateLog(matched
      ? '<span class="dl-verdict">✦ MATCH ' + Math.round(target) + '% — ' + esc(data.reason || 'great match') + '</span>'
      : '<span class="dl-pass">✗ pass ' + Math.round(target) + '% — ' + esc(data.reason || 'not quite the one') + '</span>');
    if (round >= ROUNDS) { setTimeout(rest, 1500); return; }
    setTimeout(() => { hideBurst(); playRound(); }, 1800);
  }
  function rest() {
    $('roundChip').textContent = 'BREAK';
    stSub('<span class="p">$</span> round done · ' + matches.length + ' matches · re-running soon');
    setSeat(null);
    setTimeout(() => { round = 0; playRound(); }, 4200);
  }

  /* ---------------- profiles (matched, initials only) ---------------- */
  function updateProfiles() {
    $('profBadge').textContent = matches.length;
    const grid = $('profGrid'), empty = $('profEmpty');
    if (!matches.length) { empty.style.display = 'block'; grid.innerHTML = ''; return; }
    empty.style.display = 'none';
    grid.innerHTML = matches.slice().reverse().map(m =>
      '<div class="prof-card">' +
        '<div class="pc-top"><div class="pc-av" style="background:' + m.shirt + '">' + esc(m.initial) + '</div>' +
        '<div><div class="pc-id">' + esc(m.initial) + ' · ' + m.age + '</div>' +
        '<div class="pc-meta">' + esc((m.traits || []).join(' · ')) + '</div></div></div>' +
        '<div class="pc-bar"><i style="width:' + m.vibe + '%"></i></div>' +
        '<div class="pc-vibe"><b>' + m.vibe + '% vibe</b> · ' + esc(m.reason || 'great vibe') + '</div>' +
        '<button class="pc-btn">SAY_HI →</button>' +
      '</div>').join('');
    grid.querySelectorAll('.pc-btn').forEach(b => b.addEventListener('click', () => stSub('<span class="a">message sent</span> 💬 (demo)')));
  }
  function showBurst(matched, sub) {
    $('burstBig').textContent = matched ? 'MATCH' : 'PASS';
    $('burstBig').className = 'big ' + (matched ? 'match' : 'pass');
    $('burstSub').textContent = sub;
    $('burst').classList.add('show'); clearTimeout(showBurst._t); showBurst._t = setTimeout(hideBurst, 1300);
  }
  const hideBurst = () => $('burst').classList.remove('show');
  function burstHearts() { for (let i = 0; i < 6; i++) { setTimeout(() => emote(youEl, 'heart'), i * 110); setTimeout(() => emote(candEl, 'heart'), i * 110 + 55); } }

  /* ---------------- dock sheets ---------------- */
  function setSheetA11y(sheet, open) {
    sheet.setAttribute('aria-hidden', open ? 'false' : 'true');
    sheet.querySelectorAll('button, a, input').forEach(el => {
      if (open) el.removeAttribute('tabindex');
      else el.setAttribute('tabindex', '-1');
    });
  }
  function openSheet(id) {
    closeSheets();
    $('scrim').classList.add('open');
    const sheet = $(id);
    sheet.classList.add('open');
    setSheetA11y(sheet, true);
  }
  function closeSheets() {
    $('scrim').classList.remove('open');
    document.querySelectorAll('.sheet').forEach(s => {
      s.classList.remove('open');
      setSheetA11y(s, false);
    });
  }

  function wireTray() {
    $('btnProfile').addEventListener('click', () => { updateProfiles(); openSheet('sheetProfile'); });
    $('btnFilters').addEventListener('click', () => openSheet('sheetFilters'));
    $('btnTrain').addEventListener('click', () => openSheet('sheetTrain'));
    $('scrim').addEventListener('click', closeSheets);
    document.addEventListener('keydown', e => { if (e.key === 'Escape') closeSheets(); });

    const ageMin = $('ageMin'), ageMax = $('ageMax');
    // hydrate the sheet controls from the persisted filters
    ageMin.value = FILTERS.ageMin; ageMax.value = FILTERS.ageMax;
    $('dist').value = FILTERS.dist; $('vibeTh').value = FILTERS.vibeTh;
    const syncAge = () => { let a = +ageMin.value, b = +ageMax.value; if (a > b) { const t = a; a = b; b = t; } $('ageVal').textContent = a + ' – ' + b; };
    syncAge();
    $('distVal').textContent = FILTERS.dist + ' km';
    $('vibeThVal').textContent = FILTERS.vibeTh;
    $('intentChips').querySelectorAll('.fchip').forEach(c => c.classList.toggle('on', c.textContent.trim() === FILTERS.intent));
    ageMin.addEventListener('input', syncAge); ageMax.addEventListener('input', syncAge);
    $('dist').addEventListener('input', e => $('distVal').textContent = e.target.value + ' km');
    $('vibeTh').addEventListener('input', e => $('vibeThVal').textContent = e.target.value);
    $('intentChips').addEventListener('click', e => { const c = e.target.closest('.fchip'); if (!c) return; $('intentChips').querySelectorAll('.fchip').forEach(x => x.classList.remove('on')); c.classList.add('on'); });
    $('applyFilters').addEventListener('click', () => {
      let a = +ageMin.value, b = +ageMax.value; if (a > b) { const t = a; a = b; b = t; }
      FILTERS.ageMin = a; FILTERS.ageMax = b;
      FILTERS.dist = +$('dist').value;
      FILTERS.vibeTh = +$('vibeTh').value;
      const onChip = $('intentChips').querySelector('.fchip.on');
      FILTERS.intent = onChip ? onChip.textContent.trim() : FILTERS.intent;
      VIBE_TH = clampNum(FILTERS.vibeTh, 40, 95);
      saveFilters();
      hap('success'); closeSheets();
      stSub('<span class="a">filters applied</span> · ' + FILTERS.ageMin + '–' + FILTERS.ageMax + ' · ≤' + FILTERS.dist + 'km · vibe ≥' + FILTERS.vibeTh);
    });

    document.querySelectorAll('#sheetTrain [data-train]').forEach(b => b.addEventListener('click', () => { closeSheets(); stSub('<span class="a">' + esc(b.dataset.train) + '</span> — queued'); }));
  }

  /* ---------------- boot ---------------- */
  function boot() {
    const imp = readJSON('dateify.import.profile', {});
    const phys = imp && imp.physical ? imp.physical : {};
    const youCfg = Object.assign(look(userGender), { you: true, shirt: '#5bd0bb', left: '30%', bottom: '176px' });
    if (appearance) { if (appearance.skin) youCfg.skin = appearance.skin; if (appearance.hair) youCfg.hair = appearance.hair; }
    if (phys.complexion) youCfg.skin = appearance && appearance.skin ? youCfg.skin : (phys.complexion.includes('fair') ? '#f5d5b8' : phys.complexion.includes('deep') ? '#6b4423' : '#f0cda6');
    if (phys.hair) youCfg.hair = appearance && appearance.hair ? youCfg.hair : (phys.hair.includes('blond') ? '#c9a227' : phys.hair.includes('red') ? '#8b3a2a' : '#2b2320');
    if (/glass/i.test(phys.standout || '')) youCfg.glasses = true;
    youEl = C3D ? makeAgentStub('Y') : buildAgent(youCfg);
    if (!C3D) $('agents').appendChild(youEl);

    const c0 = Object.assign(look(candGender), { r: true, left: '70%', bottom: '176px', initial: '·' });
    candEl = C3D ? makeAgentStub('·') : buildAgent(c0);
    if (!C3D) $('agents').appendChild(candEl);

    if (C3D) {
      const stage = $('stage');
      if (stage) stage.classList.add('mode-3d');
      ['scene', 'bg'].forEach(id => { const e = $(id); if (e) e.style.display = 'none'; });
      document.querySelectorAll('.baker, .lights').forEach(e => { e.style.display = 'none'; });
      const bw = document.querySelector('.bg-warm'); if (bw) bw.style.opacity = '0.35';
      C3D.setYou({ skin: youCfg.skin, hair: youCfg.hair, shirt: youCfg.shirt, fem: youCfg.fem, glasses: !!youCfg.glasses, initial: 'Y' });
    } else {
      initParallax();
    }
    wireTray();
    closeSheets();
    updateProfiles();
    setTimeout(() => say(youEl, matchQueue.length ? "elite shortlist only — let's go 😌" : "hunting top-tier matches only…", 2200), 600);
    setTimeout(playRound, 1700);
  }

  const ready = (fn) => document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', fn) : fn();
  ready(() => {
    const bt = document.getElementById('buildTag');
    if (bt && window.DATEIFY_BUILD) {
      if (window.DATEIFY_BUILD.includes('__DATEIFY_BUILD__')) {
        bt.textContent = '· dev';
      } else {
        bt.textContent = '· build ' + window.DATEIFY_BUILD;
      }
    }
    boot();
  });
})();
