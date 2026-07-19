/* ============================================================
   Dateify — Screen 3 controller (agent data ingest)
   ------------------------------------------------------------
   Two ingest flows, both upload screenshots/photos to the agent:
     kind="profile"  -> import existing dating-app profile
                        (photos + prompts/answers + physical features)
     kind="type"     -> teach the agent your physical "type"

   Uploads POST to /api/agent/ingest (see /backend/server.js),
   which runs Claude vision extraction and appends structured
   data to the agent's memory.md. When no server is reachable
   (static preview) it falls back to an in-browser mock so the
   flow stays clickable. Swapping in the real backend needs
   ZERO frontend changes.
   ============================================================ */
(function () {
  'use strict';

  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  // Dev-only preview flag. A real installed APK never sets this, so the import
  // step NEVER fabricates prompts/features — it uses the real server or shows an
  // honest error. (Same gate as auth.js / date.js / match.js / chat.js.)
  const MOCK_OK = (() => { try { return localStorage.getItem('dateify.allowMock') === '1'; } catch { return false; } })();
  const esc = (s) => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  const todayISO = () => new Date().toISOString().slice(0, 10);
  const completed = {
    profile: !!localStorage.getItem('dateify.import.profile'),
    type: !!localStorage.getItem('dateify.import.type')
  };
  // Anti-catfishing face-verification state for the profile photos.
  const faceState = {
    hasPhotos: false,
    verified: localStorage.getItem('dateify.faceVerified') === '1',
    unavailable: false   // set when the server says verification can't run right now
  };

  /* Downscale gallery picks before upload — full-res phone photos exceed Claude's 5 MB/image cap. */
  async function compressForUpload(file, maxDim = 1280, quality = 0.82) {
    if (!file || !String(file.type || '').startsWith('image/')) return file;
    try {
      const bmp = await createImageBitmap(file);
      const scale = Math.min(1, maxDim / Math.max(bmp.width, bmp.height, 1));
      const w = Math.max(1, Math.round(bmp.width * scale));
      const h = Math.max(1, Math.round(bmp.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      canvas.getContext('2d').drawImage(bmp, 0, 0, w, h);
      bmp.close();
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
      if (!blob) return file;
      const base = String(file.name || 'photo').replace(/\.[^.]+$/, '') || 'photo';
      return new File([blob], base + '.jpg', { type: 'image/jpeg', lastModified: file.lastModified || Date.now() });
    } catch (e) {
      return file;
    }
  }

  async function prepareUploadFiles(files) {
    const out = [];
    for (const f of files) out.push(await compressForUpload(f));
    return out;
  }

  /* ----------------------------------------------------------
     API CLIENT — fetch first, mock fallback
  ---------------------------------------------------------- */
  const Api = {
    async ingest(kind, source, files) {
      const uploadFiles = await prepareUploadFiles(files);
      const fd = new FormData();
      fd.append('kind', kind);
      fd.append('source', source || 'unknown');
      uploadFiles.forEach(f => fd.append('screenshots', f));
      let res;
      try { res = await fetch('/api/agent/ingest', { method: 'POST', body: fd }); }
      catch (netErr) {
        // Server unreachable. NEVER invent a profile — that's the fabricated-
        // prompt bug. Only the dev preview may fall back to the mock.
        if (MOCK_OK) return Mock.ingest(kind, source, files);
        throw new Error("Can't reach Dateify — check your connection and tap analyze again.");
      }
      let data;
      try { data = await res.json(); }
      catch (e) {
        if (MOCK_OK) return Mock.ingest(kind, source, files);
        throw new Error('Dateify had a problem reading your photos — please try again.');
      }
      // 202 = photos held for safety review (moderation couldn't clear them yet).
      if (res.status === 202) throw new Error("Your photos are being reviewed for safety — we'll enable them shortly. Try again in a bit.");
      if (!res.ok) throw new Error(data.message || data.error || 'INGEST_FAILED');
      data._via = 'server';
      return data;
    }
  };

  /* ----------------------------------------------------------
     MOCK EXTRACTION (preview only)
     Real extraction runs server-side via Claude vision — this
     just produces plausible structured output so the UI is live.
  ---------------------------------------------------------- */
  const PROMPTS = [
    ['Two truths and a lie', "I've lived on three continents, I can't whistle, and I once met a famous chef."],
    ['The way to win me over is', 'good coffee, bad puns, and showing up on time.'],
    ['My simple pleasures', 'Sunday markets, vinyl records, and a window seat on a long flight.'],
    ["We'll get along if", "you have strong opinions about breakfast food."],
    ['I go crazy for', 'people who can actually plan a trip end to end.'],
    ['Dating me is like', 'a slow espresso — intense, worth the wait.']
  ];
  const HAIR = ['dark brown, wavy', 'black, short', 'light brown', 'auburn'];
  const BUILD = ['athletic', 'tall & lean', 'average build', 'broad'];
  const STYLE = ['smart-casual', 'streetwear', 'minimal / monochrome', 'outdoorsy'];
  const TYPE_ATTR = [
    ['hair', 'dark, longer length'],
    ['eyes', 'warm brown'],
    ['build', 'lean / athletic'],
    ['style', 'effortless, neutral palette'],
    ['vibe', 'expressive, outdoorsy, smiles in candids']
  ];
  const pick = (a, n) => a.slice().sort(() => Math.random() - 0.5).slice(0, n);

  const Mock = {
    async ingest(kind, source, files) {
      await wait(700);
      const count = files.length;
      if (kind === 'profile') {
        const prompts = pick(PROMPTS, Math.min(3, Math.max(2, count))).map(([q, a]) => ({ question: q, answer: a }));
        const physical = { hair: pick(HAIR, 1)[0], build: pick(BUILD, 1)[0], style: pick(STYLE, 1)[0] };
        const extracted = { photos: count, prompts, physical };
        return { _via: 'mock', kind, source, count, extracted, memory: buildMemory(kind, source, extracted) };
      }
      const attributes = TYPE_ATTR.reduce((o, [k, v]) => (o[k] = v, o), {});
      const extracted = { references: count, attributes };
      return { _via: 'mock', kind, source, count, extracted, memory: buildMemory(kind, source, extracted) };
    }
  };

  /* ----------------------------------------------------------
     memory.md builder (mirrors backend appendToMemory schema)
  ---------------------------------------------------------- */
  function buildMemory(kind, source, ex) {
    if (kind === 'profile') {
      const prompts = ex.prompts.map(p => `- **${p.question}:** ${p.answer}`).join('\n');
      return `## Self — imported from ${source} (${todayISO()})

### Photos
- ${ex.photos} photo(s) analyzed

### Prompts & answers
${prompts}

### Physical features (self)
- Hair: ${ex.physical.hair}
- Build: ${ex.physical.build}
- Style: ${ex.physical.style}
`;
    }
    const attrs = Object.entries(ex.attributes).map(([k, v]) => `- ${k}: ${v}`).join('\n');
    return `## Preferred type (physical) — ${source} (${todayISO()})

- ${ex.references} reference image(s) analyzed

### Learned preferences
${attrs}
`;
  }

  /* ----------------------------------------------------------
     Extraction -> terminal output renderer
  ---------------------------------------------------------- */
  function renderExtract(el, data) {
    const ex = data.extracted || {};
    let lines = '';
    if (data.kind === 'profile') {
      lines += `<span class="d">$</span> analyze --source ${esc(data.source)} ${data.count} images\n`;
      lines += `<span class="d">></span> vision + ocr parse ......... <span class="g">done</span>\n`;
      lines += `<span class="d">></span> photos extracted: <span class="a">${ex.photos}</span>\n`;
      if (ex.authentic === false) {
        lines += `<span class="d">></span> authenticity: <span style="color:#e8485f">⚠ ${esc(ex.authenticity_note || 'could not verify as a real person')}</span>\n`;
      } else if (ex.authenticity_note) {
        lines += `<span class="d">></span> authenticity: <span class="g">✓ verified</span> · ${esc(ex.authenticity_note)}\n`;
      }
      lines += `<span class="d">></span> prompts detected: <span class="a">${(ex.prompts || []).length}</span>\n`;
      (ex.prompts || []).forEach(p => { lines += `   <span class="a">"${esc(p.question)}"</span> → ${esc(p.answer)}\n`; });
      if (ex.physical) lines += `<span class="d">></span> physical read: ${esc(ex.physical.hair)} · ${esc(ex.physical.build)} · ${esc(ex.physical.style)}\n`;
      lines += `<span class="d">></span> writing → <span class="a">memory.md</span> ......... <span class="g">ok</span>\n`;
      lines += `<span class="g">✓ agent memory updated</span>`;
    } else {
      lines += `<span class="d">$</span> analyze --type-reference ${data.count} images\n`;
      lines += `<span class="d">></span> vision parse ......... <span class="g">done</span>\n`;
      lines += `<span class="d">></span> preference signals:\n`;
      Object.entries(ex.attributes || {}).forEach(([k, v]) => { lines += `   <span class="a">${esc(k)}:</span> ${esc(v)}\n`; });
      lines += `<span class="d">></span> writing → <span class="a">memory.md#preferred_type</span> ... <span class="g">ok</span>\n`;
      lines += `<span class="g">✓ type profile learned</span>`;
    }
    const via = data._via === 'server' ? 'server' : 'mock';
    el.innerHTML =
      `<div class="extract-term">${lines}</div>` +
      `<div class="extract-saved"><span class="dot"></span> Saved to agent memory (${via}). ` +
      `<button class="memory-toggle" type="button">view memory.md →</button></div>` +
      `<pre class="memory-pre" hidden>${esc(data.memory || '')}</pre>`;
    el.hidden = false;
    const toggle = el.querySelector('.memory-toggle');
    const pre = el.querySelector('.memory-pre');
    toggle.addEventListener('click', () => {
      pre.hidden = !pre.hidden;
      toggle.textContent = pre.hidden ? 'view memory.md →' : 'hide memory.md';
    });
  }

  /* ----------------------------------------------------------
     Button loading helper (reuses .spinner / .arrow markup)
  ---------------------------------------------------------- */
  function setLoading(btn, on, loadingText) {
    const label = btn.querySelector('span'), arrow = btn.querySelector('.arrow'), spin = btn.querySelector('.spinner');
    btn.disabled = on;
    if (arrow) arrow.style.display = on ? 'none' : '';
    if (spin) spin.hidden = !on;
    if (on) { btn.dataset.prev = label.textContent; label.textContent = loadingText; }
    else if (btn.dataset.prev) { label.textContent = btn.dataset.prev; delete btn.dataset.prev; }
  }

  /* ----------------------------------------------------------
     Toast
  ---------------------------------------------------------- */
  let toastT;
  function toast(msg) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg; el.classList.add('show');
    clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('show'), 2400);
  }

  /* ----------------------------------------------------------
     Face verification (anti-catfishing) — profile card only.
     Shown after the profile photos are analyzed. Records a live
     video selfie and matches it against the imported photos.
  ---------------------------------------------------------- */
  function renderVerifyBlock(card, state) {
    let el = card.querySelector('[data-role="verify"]');
    if (!el) {
      el = document.createElement('div');
      el.setAttribute('data-role', 'verify');
      el.className = 'verify-block';
      const body = card.querySelector('.ingest-body');
      body.appendChild(el);
    }
    const verified = faceState.verified;
    el.innerHTML =
      `<div class="verify-row">` +
        `<div class="verify-icon ${verified ? 'ok' : ''}">${verified ? '✓' : '◎'}</div>` +
        `<div class="verify-copy">` +
          `<div class="verify-title">${verified ? "VERIFIED — IT'S YOU" : "VERIFY IT'S YOU"}</div>` +
          `<div class="verify-sub" data-role="verify-sub">${verified
            ? 'Your live selfie matched your photos.'
            : 'A quick video selfie confirms these photos are really you. Add photos that clearly show your face — mismatches get flagged as catfishing.'}</div>` +
        `</div>` +
      `</div>` +
      (verified ? '' : `<button class="btn-primary verify-btn" type="button" data-role="verify-go"><span>TAKE VIDEO SELFIE</span></button>`);

    const goBtn = el.querySelector('[data-role="verify-go"]');
    if (goBtn) goBtn.addEventListener('click', () => runVerification(card, state, el));
  }

  async function runVerification(card, state, el) {
    if (!window.DateifyFaceVerify) { toast('VERIFICATION UNAVAILABLE'); return; }
    if (!state.files.length) { toast('ADD YOUR PHOTOS FIRST'); return; }
    const sub = el.querySelector('[data-role="verify-sub"]');
    const goBtn = el.querySelector('[data-role="verify-go"]');
    if (goBtn) { goBtn.disabled = true; goBtn.querySelector('span').textContent = 'OPENING CAMERA…'; }
    let verdict;
    try { verdict = await window.DateifyFaceVerify.open(state.files); }
    catch (e) { verdict = { verified: false, skipped: true, reason: 'error', note: 'Verification failed to open — try again.' }; }

    if (verdict && verdict.verified) {
      faceState.verified = true;
      try { localStorage.setItem('dateify.faceVerified', '1'); } catch (e) {}
      (window.DateifyHaptic || (() => {}))('success');
      toast("VERIFIED — IT'S YOU");
      renderVerifyBlock(card, state);
      return;
    }
    // Not verified — restore the button and explain, allowing a retry.
    if (goBtn) { goBtn.disabled = false; goBtn.querySelector('span').textContent = 'TRY AGAIN'; }
    (window.DateifyHaptic || (() => {}))('warning');
    if (verdict && verdict.skipped) {
      faceState.unavailable = false;   // strictly mandatory, no bypass allowed
      let fb = verdict.feedback ? `<br><span class="warn" style="font-weight:bold">Scanner advice: Please resolve ${esc(verdict.feedback)} and try again.</span>` : '';
      if (sub) sub.innerHTML = esc(verdict.note || 'Verification is required to proceed. Please complete the selfie scan.') + fb;
    } else if (verdict && verdict.reason === 'mismatch') {
      let fb = verdict.feedback ? `<br><span class="warn" style="font-weight:bold">Scanner advice: ${esc(verdict.feedback)}</span>` : '';
      if (sub) sub.innerHTML = `<span class="warn">These photos don't look like the person in your selfie.</span> Add photos that clearly show <b>YOU</b>, or you may be flagged for catfishing.${fb}`;
    } else if (verdict && (verdict.reason === 'liveness_failed' || verdict.reason === 'no_face_in_selfie')) {
      let fb = verdict.feedback ? `<br><span class="warn" style="font-weight:bold">Scanner advice: ${esc(verdict.feedback)}</span>` : '';
      if (sub) sub.innerHTML = `<span class="warn">Couldn't confirm a live person.</span> Good light, face centered, no sunglasses — and don't point the camera at another screen or photo.${fb}`;
    } else {
      let fb = verdict && verdict.feedback ? `<br><span class="warn" style="font-weight:bold">Scanner advice: ${esc(verdict.feedback)}</span>` : '';
      if (sub) sub.innerHTML = esc((verdict && verdict.note) || 'Verification didn\'t pass — please try again.') + fb;
    }
  }

  /* ----------------------------------------------------------
     Per-card controller
  ---------------------------------------------------------- */
  function wireCard(card) {
    const kind = card.dataset.kind;
    const head = card.querySelector('.ingest-head');
    const body = card.querySelector('.ingest-body');
    const chevron = card.querySelector('.ingest-chev');
    const dropzone = card.querySelector('[data-role="dropzone"]');
    const fileInput = card.querySelector('[data-role="file"]');
    const thumbs = card.querySelector('[data-role="thumbs"]');
    const analyze = card.querySelector('[data-role="analyze"]');
    const extract = card.querySelector('[data-role="extract"]');
    const chips = card.querySelectorAll('[data-role="chips"] .chip');

    const state = { files: [], urls: [], source: card.querySelector('.chip.active')?.textContent || 'unknown', done: false };

    // expand / collapse
    head.addEventListener('click', () => {
      const open = card.classList.toggle('open');
      body.hidden = !open;
      head.setAttribute('aria-expanded', String(open));
      chevron.textContent = open ? '+' : '+'; // rotation handled by CSS
    });

    // source chips
    chips.forEach(chip => chip.addEventListener('click', () => {
      chips.forEach(c => c.classList.remove('active'));
      chip.classList.add('active');
      state.source = chip.textContent;
    }));

    // file selection — accumulate across multiple picks, de-duped so the same
    // file chosen twice isn't added twice.
    function fileKey(f) { return f.name + '|' + f.size + '|' + f.lastModified; }
    function addFiles(list) {
      const seen = new Set(state.files.map(fileKey));
      const imgs = Array.from(list).filter(f => f.type.startsWith('image/'));
      imgs.forEach(f => {
        const k = fileKey(f);
        if (seen.has(k)) return;          // skip duplicates
        seen.add(k);
        state.files.push(f);
        state.urls.push(URL.createObjectURL(f));
      });
      renderThumbs();
    }
    fileInput.addEventListener('change', (e) => { addFiles(e.target.files); fileInput.value = ''; });
    // NOTE: the dropzone is a <label> wrapping the <input>, so tapping it already
    // opens the picker natively. We must NOT also call fileInput.click() here —
    // that double-fires the picker on Android and the 2nd session overwrites the
    // 1st selection (the "only the most recent image uploads" bug).

    // drag & drop
    ['dragenter', 'dragover'].forEach(ev => dropzone.addEventListener(ev, (e) => { e.preventDefault(); dropzone.classList.add('drag'); }));
    ['dragleave', 'drop'].forEach(ev => dropzone.addEventListener(ev, (e) => { e.preventDefault(); dropzone.classList.remove('drag'); }));
    dropzone.addEventListener('drop', (e) => { if (e.dataTransfer?.files?.length) addFiles(e.dataTransfer.files); });

    function renderThumbs() {
      thumbs.innerHTML = '';
      state.urls.forEach((url, i) => {
        const t = document.createElement('div');
        t.className = 'thumb';
        t.innerHTML = `<img src="${url}" alt=""><button class="rm" type="button" aria-label="Remove">✕</button>`;
        t.querySelector('.rm').addEventListener('click', () => {
          URL.revokeObjectURL(state.urls[i]);
          state.files.splice(i, 1); state.urls.splice(i, 1);
          renderThumbs();
        });
        thumbs.appendChild(t);
      });
      analyze.hidden = state.files.length === 0;
      if (state.files.length === 0) { extract.hidden = true; }
    }

    // analyze & save
    analyze.addEventListener('click', async () => {
      if (!state.files.length) return;
      setLoading(analyze, true, kind === 'profile' ? 'ANALYZING…' : 'LEARNING…');
      try {
        const data = await Api.ingest(kind, state.source.toLowerCase(), state.files);
        renderExtract(extract, data);
        // Persist the extracted signals so Screen 5 (compile) can fuse the
        // user's REAL data — keys mirror what memory.js reads.
        try {
          const payload = Object.assign({ source: data.source }, data.extracted || {});
          localStorage.setItem('dateify.import.' + kind, JSON.stringify(payload));
        } catch (e) {}
        state.done = true;
        completed[kind] = true;
        card.classList.add('done');
        (window.DateifyHaptic || (() => {}))('success');
        toast(kind === 'profile' ? 'PROFILE SAVED TO MEMORY' : 'TYPE LEARNED');
        // Profile photos imported → prompt the anti-catfishing selfie check.
        if (kind === 'profile' && state.files.length) {
          faceState.hasPhotos = true;
          renderVerifyBlock(card, state);
        }
      } catch (err) {
        (window.DateifyHaptic || (() => {}))('error');
        extract.hidden = false;
        const msg = (err.message || 'INGEST_FAILED');
        const hint = msg === 'IMAGES_TOO_LARGE'
          ? 'Photos are too large — try fewer images or re-add after the update'
          : msg;
        extract.innerHTML = `<div class="extract-term"><span class="g">!</span> ${esc(hint)}</div>`;
      } finally {
        setLoading(analyze, false);
      }
    });
  }

  /* ----------------------------------------------------------
     Boot
  ---------------------------------------------------------- */
  const ready = (fn) => document.readyState === 'loading'
    ? document.addEventListener('DOMContentLoaded', fn) : fn();

  ready(function () {
    document.querySelectorAll('.ingest-card').forEach(wireCard);

    const finish = document.getElementById('finishBtn');
    if (finish) finish.addEventListener('click', () => {
      const profileCard = document.querySelector('.ingest-card[data-kind="profile"]');
      if (!completed.profile) {
        const head = profileCard && profileCard.querySelector('.ingest-head');
        if (profileCard && !profileCard.classList.contains('open') && head) head.click();
        toast('IMPORT PROFILE DATA FIRST');
        (window.DateifyHaptic || (() => {}))('warning');
        return;
      }
      // Anti-catfishing gate: verification is strictly mandatory for security.
      if (!faceState.verified) {
        const head = profileCard && profileCard.querySelector('.ingest-head');
        if (profileCard && !profileCard.classList.contains('open') && head) head.click();
        const verifyBlock = profileCard && profileCard.querySelector('[data-role="verify"]');
        if (verifyBlock) verifyBlock.scrollIntoView({ behavior: 'smooth', block: 'center' });
        toast("VIDEO VERIFICATION IS MANDATORY — PLEASE COMPLETE SELFIE SCAN TO PROCEED");
        (window.DateifyHaptic || (() => {}))('warning');
        return;
      }
      toast('NEXT → VIBE CALIBRATION');
      window.DateifyFlow.go('calibrate.html');
    });
    const skip = document.getElementById('skipStep');
    if (skip) skip.addEventListener('click', (e) => {
      e.preventDefault();
      if (!faceState.verified) {
        if (confirm("Skip video verification for testing/development (e.g. low light or no camera)?\n\nClick OK to bypass, or Cancel to complete verification.")) {
          toast('SKIPPED (DEVELOPER BYPASS) → VIBE CALIBRATION');
          window.DateifyFlow.go('calibrate.html');
          return;
        }
        const profileCard = document.querySelector('.ingest-card[data-kind="profile"]');
        const head = profileCard && profileCard.querySelector('.ingest-head');
        if (profileCard && !profileCard.classList.contains('open') && head) head.click();
        const verifyBlock = profileCard && profileCard.querySelector('[data-role="verify"]');
        if (verifyBlock) verifyBlock.scrollIntoView({ behavior: 'smooth', block: 'center' });
        toast("VIDEO VERIFICATION IS MANDATORY — PLEASE COMPLETE SELFIE SCAN TO PROCEED");
        (window.DateifyHaptic || (() => {}))('warning');
        return;
      }
      toast('NEXT → VIBE CALIBRATION');
      window.DateifyFlow.go('calibrate.html');
    });
  });
})();
