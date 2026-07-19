/* ============================================================
   Dateify — Screen 4 controller (personality / vibe calibration)
   ------------------------------------------------------------
   "Robin" (an AI) strikes an extremely normal, low-stakes chat.
   The user replies in their own voice. Every user turn is a
   training signal: the agent learns HOW the user talks (tone,
   humor, slang, warmth, pacing) so it can reflect their real
   personality on the virtual dates it later attends on their behalf.

   Conversation engine resolution order (zero frontend change to swap):
     1. POST /api/agent/personality/chat        (real backend + Claude)
     2. window.claude.complete(...)             (in-preview Claude)
     3. local mock                              (fully offline)

   On FINISH: POST /api/agent/personality/finalize summarizes the
   transcript into a personality profile and appends it to memory.md.
   ============================================================ */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const esc = (s) => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  const hap = (t) => (window.DateifyHaptic || (() => {}))(t);

  const MIN_USER_TURNS = 6;       // enough signal to calibrate
  const STORE = 'dateify.personality';
  let brainStats = null;

  function formatBrainStatus() {
    if (!brainStats || !brainStats.sessionsIngested) return 'global brain · learning from every chat';
    return 'global brain · ' + brainStats.sessionsIngested + ' chats trained';
  }

  async function loadBrainStats() {
    try {
      const res = await fetch('/api/chatbot/stats');
      if (res.ok) brainStats = await res.json();
    } catch (e) {}
  }

  async function fetchServerOpener() {
    try {
      const q = 'name=' + encodeURIComponent(PERSONA.name) + '&gender=' + encodeURIComponent(PERSONA.gender);
      const res = await fetch('/api/chatbot/opener?' + q);
      if (!res.ok) return null;
      const d = await res.json();
      return d && d.opener ? d.opener : null;
    } catch (e) { return null; }
  }

  /* ----------------------------------------------------------
     Persona resolution — the AI is the OPPOSITE gender to the user.
     User gender comes from the profile captured earlier (Screen 1-3);
     here we read it from localStorage, allow a ?gender= override for
     testing, and fall back gracefully. Claude Code can later source
     this from the real authenticated profile.
  ---------------------------------------------------------- */
  function readUserGender() {
    const url = new URLSearchParams(location.search).get('gender');
    if (url) return url.toLowerCase();
    try {
      const p = JSON.parse(localStorage.getItem('dateify.profile') || 'null');
      if (p && p.gender) return String(p.gender).toLowerCase();
    } catch (e) {}
    const g = localStorage.getItem('dateify.gender');
    return g ? g.toLowerCase() : 'unspecified';
  }

  // opposite-gender personas (Indian names to fit the target audience)
  const PERSONA_MALE   = { name: 'Aryan', letter: 'A', gender: 'male' };
  const PERSONA_FEMALE = { name: 'Tanya', letter: 'T', gender: 'female' };

  function resolvePersona(userGender) {
    if (userGender === 'female' || userGender === 'woman' || userGender === 'f') return PERSONA_MALE;
    if (userGender === 'male'   || userGender === 'man'   || userGender === 'm') return PERSONA_FEMALE;
    // "other"/unknown: pick one dynamically so the flow stays inclusive.
    return Math.random() < 0.5 ? PERSONA_MALE : PERSONA_FEMALE;
  }

  const USER_GENDER = readUserGender();
  const PERSONA = resolvePersona(USER_GENDER);

  /* ----------------------------------------------------------
     System prompt — gender-aware + Indian dating-culture framing.
     In India many users lead with a pickup line / a confident
     impression-maker (they trust their profile already). The AI
     plays into that energy: charming, a little flirty, banter-first,
     and draws out the user's authentic voice THROUGH the flirting.
  ---------------------------------------------------------- */
  function buildSystem(persona) {
    const training = (window.DateifyChatTraining && window.DateifyChatTraining.buildPersonaStyleBlock)
      ? window.DateifyChatTraining.buildPersonaStyleBlock()
      : '';
    return (
      "You are " + persona.name + ", a charming, confident, " + persona.gender + " person chatting with a new match on an Indian dating app. " +
      "Your hidden goal: get them to reveal their authentic personality and conversational voice, by being genuinely fun, flirty company.\n\n" +
      "CULTURAL CONTEXT: On Indian dating apps people often open with a pickup line or a bold, playful line — they know their profile is good, so the chat is about making an IMPRESSION, not exchanging résumés. Match that energy. " +
      "If they throw a cheesy pickup line, play along and one-up it. Keep it light, witty and a little flirty — never crude, never an interview.\n\n" +
      (training ? training + "\n\n" : '') +
      "CONVERSATION RULES (most important first):\n" +
      "1. If they ask YOU a direct question, ANSWER it genuinely and specifically FIRST — never dodge or fire back another question instead. Ignoring them feels robotic and rude.\n" +
      "2. REACT to what they actually said — never fixate on one random word (like 'please' or 'wanna') out of context.\n" +
      "3. Don't end every message with a question. Sometimes just respond or share something about yourself; let it breathe like a real chat.\n" +
      "4. If they call you out ('you didn't answer', 'bad answer'), own it and actually answer — don't get defensive or repeat yourself.\n" +
      "5. If they're explicit too early, redirect lightly with humor toward a real date vibe — don't echo crude words, don't lecture.\n" +
      "6. Never reuse a line or phrasing you've already used.\n\n" +
      "STYLE: one message at a time, 1-2 sentences, ~25 words max. Casual Indian-English texting voice (a little Hinglish is fine if they use it), dry/flirty humor welcome. " +
      "Never repeat a line already used. Never mention you're an AI, calibration, or training. At most one emoji, only if it fits."
    );
  }

  function openerBrief(persona) {
    return (
      "Open the conversation as " + persona.name + " (" + persona.gender + ") on an Indian dating app with a single confident, playful first message under 25 words. " +
      "Be original and specific — NOT a boring 'hi how are you'. " +
      "FORBIDDEN: pickup line clichés, 'your profile did the work/job', heavy lifting, universe has taste. " +
      "Output ONLY the message itself — no preamble, no labels, no quotes, no markdown, no headings."
    );
  }

  // static fallbacks if the AI opener can't be generated
  const OPENERS = [
    "real question — chai person or coffee person? defend it",
    "ok your profile has main-character energy. what's your actual sunday like?",
    "i'm not doing small talk — what's the last thing that made you laugh hard?",
    "be honest: plans the date or 'let's see where it goes'?",
    "quick vibe check — what's something people always get wrong about you?",
  ];

  // Offline mocks are OFF in the real app — calibration must run against the
  // real server so the agent is built from real analysis. A developer previewing
  // statically opts in with localStorage['dateify.allowMock']='1'.
  const MOCK_OK = (() => { try { return localStorage.getItem('dateify.allowMock') === '1'; } catch { return false; } })();

  /* ----------------------------------------------------------
     Conversation engine — analyzes input and replies with intent.
     Resolution: real backend -> in-preview Claude -> (dev-only mock).
  ---------------------------------------------------------- */
  const Engine = {
    mode: 'unknown', // 'server' | 'claude' | 'mock'

    // build a proper messages array Claude can reason over
    buildMessages(history, instruction) {
      const convo = history.map(m => ({
        role: m.role === 'user' ? 'user' : 'assistant',
        content: m.content
      }));
      // lead with the persona/instructions as the first user turn,
      // primed by a short assistant ack so roles alternate cleanly
      return [
        { role: 'user', content: buildSystem(PERSONA) + "\n\n" + instruction },
        { role: 'assistant', content: "got it — i'm " + PERSONA.name.toLowerCase() + ", charming and actually listening." },
        ...convo
      ];
    },

    async callClaude(messages) {
      // one retry — transient rate-limits shouldn't drop us to the dead mock
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const out = await window.claude.complete({ messages });
          if (out && out.trim()) return cleanReply(out);
        } catch (e) { if (attempt === 0) await wait(500); }
      }
      return null;
    },

    async reply(history) {
      // 1) real backend (Claude server-side)
      try {
        const res = await fetch('/api/agent/personality/chat', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ messages: history, persona: { name: PERSONA.name, gender: PERSONA.gender, userGender: USER_GENDER, style: 'india' } })
        });
        if (res.ok) {
          const d = await res.json();
          if (d && d.reply) {
            this.mode = 'server';
            if (d.brain) brainStats = d.brain;
            // Honest signal: the server fell back to canned lines (no AI brain
            // available). Show the "warming up" note instead of passing a
            // context-blind reply off as a real one.
            try {
              const warn = document.getElementById('calibWarn');
              if (warn) warn.classList.toggle('show', !!d.degraded);
            } catch (e) {}
            return d.reply;
          }
        }
      } catch (e) { /* fall through */ }

      // 2) in-preview Claude — reasons over the full dialogue
      if (window.claude && typeof window.claude.complete === 'function') {
        const messages = this.buildMessages(history,
          "Continue the conversation. Reply with ONLY your next message as " + PERSONA.name + " — no preamble, no labels, no quotes, no markdown.");
        const out = await this.callClaude(messages);
        if (out) { this.mode = 'claude'; return out; }
      }

      // 3) real app never fabricates a reply — surface the connection problem
      if (MOCK_OK) {
        this.mode = 'mock';
        await wait(650 + Math.random() * 500);
        return adaptiveMock(history);
      }
      throw Object.assign(new Error('offline'), { network: true });
    },

    async finalize(history) {
      // 1) real backend
      try {
        const res = await fetch('/api/agent/personality/finalize', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ messages: history, persona: { name: PERSONA.name, gender: PERSONA.gender, userGender: USER_GENDER, style: 'india' } })
        });
        if (res.ok) {
          const d = await res.json();
          if (d && d.profile) {
            if (d.brain) brainStats = d.brain;
            return d;
          }
        }
      } catch (e) { /* fall through */ }

      // 2) in-preview Claude -> ask for JSON
      if (window.claude && typeof window.claude.complete === 'function') {
        const transcript = history.map(m => (m.role === 'user' ? 'User' : PERSONA.name) + ': ' + m.content).join('\n');
        const profile = await this.callClaude([{ role: 'user', content:
          "From this chat, profile ONLY the User's personality + conversational voice for a dating agent that will speak AS them on future dates. " +
          "Base every field on concrete evidence from what the User actually said. " +
          "Return STRICT JSON only: {\"summary\": string (2 sentences, second person 'You ...'), " +
          "\"traits\": string[5] (short lowercase tags), \"voice\": string (one line on tone/humor/style), " +
          "\"talks_about\": string[] (specific topics they lit up on)}.\n\nChat:\n" + transcript }]);
        const parsed = profile && safeJSON(profile);
        if (parsed) return { profile: parsed, memory: buildMemory(parsed) };
      }

      // 3) real app never fabricates the user's agent — require the real server
      if (MOCK_OK) {
        const profile = mockProfile(history);
        return { profile, memory: buildMemory(profile) };
      }
      throw Object.assign(new Error('offline'), { network: true });
    }
  };

  function safeJSON(s) { try { return JSON.parse(s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1)); } catch { return null; } }

  /* Strip occasional model preambles / wrappers so only the in-character line shows. */
  function cleanReply(out) {
    let t = String(out).trim();
    // drop leading markdown rules/blank lines
    t = t.replace(/^(\s*[-*_]{3,}\s*\n+)+/g, '');
    // drop a leading bold/heading label like **First Message:** or ## Opener
    t = t.replace(/^\s*(#{1,6}\s*)?(\*\*|__)?\s*(here'?s?\s+(my|your|the)\s+[^:\n*]{0,30}|my\s+(reply|opener|message)|first\s+message|opener|reply|message)\s*[:\-]?\s*(\*\*|__)?\s*\n*/i, '');
    // collapse: if first short paragraph is a meta-label, keep the rest
    const parts = t.split(/\n{2,}/).map(s => s.trim()).filter(Boolean);
    if (parts.length > 1 && parts[0].length < 60 && /opener|reply|message|here|^[-*_:]+$/i.test(parts[0])) t = parts.slice(1).join('\n\n');
    t = t.trim()
         .replace(/^["“](.*)["”]$/s, '$1')   // unwrap surrounding quotes
         .replace(/^\*\*(.*)\*\*$/s, '$1');   // unwrap surrounding bold
    return t.trim();
  }

  /* Adaptive offline fallback — reads intent, never echoes random keywords,
     never repeats the same line, handles explicit/short messages naturally. */
  const usedMocks = new Set();

  function classifyUserMessage(text) {
    const T = window.DateifyChatTraining;
    if (T && T.classifyChatIntent) return T.classifyChatIntent(text);
    const low = String(text || '').toLowerCase().trim();
    const words = low.split(/\s+/).filter(Boolean);
    if (/\b(fuck|fucking|sex|sexy|cum|nude|naked|horny|dick|pussy|boob|ass|bang|hook\s*up|make\s+you)\b/i.test(low)) return 'explicit';
    if (/(didn'?t answer|not.*answer|answer me|i asked|bad answer|not a good answer)/i.test(low)) return 'calledOut';
    if (/\?$/.test(text) || /^(what|who|where|when|why|how|do you|are you|is it|did you|can you|would you|whats|what's)\b/.test(low)) return 'question';
    if (words.length === 1) return 'oneWord';
    if (low.length < 16 || words.length <= 2) return 'short';
    if (/(pick\s*up|rizz|smooth|baby|honey|gorgeous|beautiful|rock\s+your|world)/i.test(low)) return 'flirty';
    return 'normal';
  }

  function pickUnused(pool) {
    let available = pool.filter((r) => !usedMocks.has(r));
    if (!available.length) { usedMocks.clear(); available = pool; }
    const pick = available[Math.floor(Math.random() * available.length)];
    usedMocks.add(pick);
    return pick;
  }

  function adaptiveMock(history) {
    const lastUser = [...history].reverse().find((m) => m.role === 'user');
    const text = (lastUser && lastUser.content || '').trim();
    const kind = classifyUserMessage(text);
    const T = window.DateifyChatTraining;
    if (T && T.pickStubReply) return T.pickStubReply(kind, usedMocks);

    const low = text.toLowerCase();
    const turns = history.filter((m) => m.role === 'user').length;

    if (kind === 'makingPlans' || kind === 'arrogant' || kind === 'weirdOpener') {
      return pickUnused((T && T.STUB_REPLIES && T.STUB_REPLIES[kind]) || [
        "when you usually free?",
        "oh cool then",
        "hi? not sure how to respond to that",
      ]);
    }

    if (kind === 'explicit') {
      return pickUnused([
        "okay we're three messages in and you're already wild 😅 i like confidence — but sell me on an actual first date, not just vibes.",
        "haha slow down, we haven't even picked a café yet. what's something you'd genuinely want to do on a first meet?",
        "bold energy noted. now show me you're fun too — what's your go-to when you're trying to impress someone?",
        "i'm flattered but i'm not skipping straight to that — convince me you're interesting first. what's your perfect sunday?",
      ]);
    }

    if (kind === 'calledOut') {
      return pickUnused([
        "you're right, my bad — let me actually answer. my week was good: too much coffee, a long walk, one text i overthought. you?",
        "fair, i dodged that. honestly? i had a slow, lazy kind of week and i loved it. what about yours?",
        "okay okay, real answer: i'd pick a quiet evening with good food over going out any day. your turn?",
      ]);
    }

    if (kind === 'question') {
      return pickUnused([
        "honestly? probably the small stuff — a good playlist and somewhere quiet. what about you?",
        "good question — i'd say i'm low-key but easy to laugh with. you?",
        "me? i overthink texts and undercook pasta 😄 but i show up. what's your thing?",
        "fair ask — a slow morning and a spontaneous drive is my ideal. you?",
      ]);
    }

    if (kind === 'oneWord') {
      if (/^(you|u)$/i.test(low)) {
        return pickUnused([
          "me? fair — i'd probably drag you to a good chai spot and judge your order harshly. what's yours?",
          "you're putting me on the spot already 😄 okay — i'm the 'plans the date but pretends it's spontaneous' type. you?",
        ]);
      }
      if (/^(sex)$/i.test(low)) {
        return pickUnused([
          "we're not there yet 😅 but i appreciate the honesty — what actually makes you feel chemistry with someone?",
          "okay direct. i respect it. what would a good first date look like for you though?",
        ]);
      }
      return pickUnused([
        "one word answers? you're making me work for this 😄 give me something real — what do you do when you're not on here?",
        "that's it? okay i'll take the mystery — but tell me one thing you're genuinely into lately.",
        "cryptic. i kinda like it. expand a little — what's been the highlight of your week?",
      ]);
    }

    if (kind === 'short') {
      return pickUnused([
        "haha okay you're not giving me much — what's something you could talk about for an hour without getting bored?",
        "short and sweet, noted. what's your actual ideal first date — lowkey coffee or something more chaotic?",
        "i need more than that to work with 😄 what's a green flag you look for immediately?",
        "fair. flip it — what's a dealbreaker that makes you swipe left instantly?",
      ]);
    }

    if (kind === 'flirty') {
      return pickUnused([
        "okay that line has some rizz, not gonna lie. what's the real you like when you're not trying to impress?",
        "haha smooth. but i'm curious — are you always this forward or is that just the app talking?",
        "i'll give you points for confidence. what would you actually want to do if we met this weekend?",
        "cute energy. what's something about you that doesn't show up on a profile?",
      ]);
    }

    const normals = [
      "that's actually a solid answer — what got you into that in the first place?",
      "okay i can work with that. on a lazy day are you a homebody or do you need to be out doing something?",
      "noted. who's your person for that kind of thing — close friends, family, or solo?",
      "such a vibe. what's a tiny thing that instantly makes you like someone?",
      "fair. last one for now — plans person or 'let's see where the night goes' person?",
      "i hear you. what's something people always get wrong about you at first?",
    ];
    return pickUnused(normals.slice(0, 4 + Math.min(turns, 2)));
  }

  function mockProfile(history) {
    const text = history.filter(m => m.role === 'user').map(m => m.content).join(' ');
    const words = text.toLowerCase();
    const traits = [];
    if (/(haha|lol|lmao|😂|funny|joke)/.test(words)) traits.push('playful');
    if (/(love|honestly|actually|really)/.test(words)) traits.push('warm');
    if (text.length / Math.max(1, history.filter(m => m.role === 'user').length) > 80) traits.push('expressive'); else traits.push('concise');
    traits.push('genuine', 'curious');
    return {
      summary: "You're easy and unguarded in conversation — you answer honestly and keep things light. You build rapport with humor rather than trying to impress.",
      traits: traits.slice(0, 5),
      voice: "casual, a little playful, low on filler — talks like texting a friend",
      talks_about: ['weekends', 'food', 'the people they care about']
    };
  }

  function buildMemory(p) {
    const ts = new Date().toISOString().slice(0, 10);
    return `## Personality & voice — calibrated via chat (${ts})

### Summary
${p.summary}

### Traits
${(p.traits || []).map(t => '- ' + t).join('\n')}

### Conversational voice
- ${p.voice}

### Lights up about
${(p.talks_about || []).map(t => '- ' + t).join('\n')}

> The agent must mirror this voice on virtual dates — same tone, humor and pacing. Represent, don't embellish.
`;
  }

  const BANNED_PATTERNS = [
    /pickup line/i, /profile did/i, /profile already did/i, /heavy lifting/i,
    /universe has taste/i, /vibe check passed/i, /gonna come with a pickup/i,
    /main-character energy/i,
  ];
  const seenRobin = new Set();

  function isBannedReply(text) {
    const t = String(text || '').trim();
    if (!t) return true;
    return BANNED_PATTERNS.some((re) => re.test(t));
  }

  function freshLocalOpener() {
    let pick = OPENERS[Math.floor(Math.random() * OPENERS.length)];
    let guard = 0;
    while ((seenRobin.has(pick) || isBannedReply(pick)) && guard++ < 12) {
      pick = OPENERS[Math.floor(Math.random() * OPENERS.length)];
    }
    return pick;
  }

  async function sanitizeRobinReply(text, isOpener) {
    let t = cleanReply(text);
    if (!isBannedReply(t) && !seenRobin.has(t)) {
      seenRobin.add(t);
      return t;
    }
    if (isOpener) {
      const serverOpener = await fetchServerOpener();
      if (serverOpener && !isBannedReply(serverOpener) && !seenRobin.has(serverOpener)) {
        seenRobin.add(serverOpener);
        return serverOpener;
      }
      const local = freshLocalOpener();
      seenRobin.add(local);
      return local;
    }
    const T = window.DateifyChatTraining;
    if (T && T.pickStubReply) {
      const stub = T.pickStubReply('normal', seenRobin);
      if (stub && !isBannedReply(stub)) { seenRobin.add(stub); return stub; }
    }
    const fallback = freshLocalOpener();
    seenRobin.add(fallback);
    return fallback;
  }

  const scroll = $('chatScroll');
  const history = [];          // {role:'user'|'assistant', content}
  let userTurns = 0, busy = false, finished = false;

  function scrollDown() { scroll.scrollTop = scroll.scrollHeight; }

  function addBubble(role, text) {
    const row = document.createElement('div');
    row.className = 'row ' + (role === 'user' ? 'me' : 'ai');
    row.innerHTML = (role === 'user' ? '' : '<div class="av">' + PERSONA.letter + '</div>') +
      '<div class="bubble">' + esc(text) + '</div>';
    scroll.appendChild(row);
    scrollDown();
    return row;
  }

  function showTyping() {
    const row = document.createElement('div');
    row.className = 'row ai typing';
    row.innerHTML = '<div class="av">' + PERSONA.letter + '</div><div class="bubble"><i></i><i></i><i></i></div>';
    scroll.appendChild(row); scrollDown();
    return row;
  }

  function setCalib() {
    const pct = Math.min(100, Math.round((userTurns / MIN_USER_TURNS) * 100));
    $('calibFill').style.width = pct + '%';
    if (userTurns >= MIN_USER_TURNS && !finished) {
      const banner = $('finishBanner');
      banner.hidden = false; requestAnimationFrame(() => banner.classList.add('show'));
      $('chatStatus').textContent = 'enough to calibrate · keep going or finish';
    }
  }

  let toastT;
  function toast(msg) { const el = $('toast'); el.textContent = msg; el.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('show'), 2400); }

  async function robinSays(text) {
    const typing = showTyping();
    await wait(550 + Math.random() * 500);
    typing.remove();
    const safe = await sanitizeRobinReply(text, history.length <= 1);
    addBubble('assistant', safe);
    hap('light');
    history.push({ role: 'assistant', content: safe });
  }

  async function send(text) {
    if (busy || !text.trim()) return;
    busy = true; $('sendBtn').disabled = true;
    addBubble('user', text);
    history.push({ role: 'user', content: text });
    userTurns++; setCalib();

    try {
      const reply = await Engine.reply(history);
      await robinSays(reply);
    } catch (e) {
      await robinSays("hmm my brain lagged for a sec — say that again?");
    } finally {
      busy = false; updateSendState();
      if (Engine.mode && $('chatStatus') && userTurns < MIN_USER_TURNS)
        $('chatStatus').textContent = formatBrainStatus();
    }
  }

  function updateSendState() { $('sendBtn').disabled = busy || !$('msgInput').value.trim(); }

  /* ---------- finish / finalize ---------- */
  async function finalize() {
    if (finished) return;
    finished = true;
    $('finishBanner').classList.remove('show');
    $('chatStatus').textContent = 'analyzing your vibe…';
    toast('CALIBRATING PERSONALITY…');

    let data;
    try { data = await Engine.finalize(history); }
    catch (e) {
      if (!MOCK_OK) { // real app: never build a fake agent — let the user retry
        $('chatStatus').textContent = "couldn't reach the server — check your connection and tap finish to try again";
        toast('CONNECTION LOST — TRY AGAIN');
        finished = false;
        return;
      }
      data = { profile: mockProfile(history), memory: '' };
    }

    try { localStorage.setItem(STORE, JSON.stringify(data.profile)); } catch (e) {}

    const p = data.profile || {};
    const via = Engine.mode === 'server' ? 'server' : (window.claude ? 'claude' : 'mock');
    const brainLine = (data.brain && data.brain.sessionsIngested)
      ? '<span class="d">></span> global brain ............... <span class="g">' + data.brain.sessionsIngested + ' chats learned</span>\n'
      : '';
    $('doneTerm').innerHTML =
      '<span class="d">$</span> summarize --transcript ' + history.length + ' msgs\n' +
      '<span class="d">></span> modeling voice + tone ......... <span class="g">done</span>\n' +
      '<span class="d">></span> voice: <span class="a">' + esc(p.voice || '—') + '</span>\n' +
      brainLine +
      '<span class="d">></span> writing → <span class="a">memory.md#personality</span> (' + via + ') ... <span class="g">ok</span>\n' +
      '<span class="g">✓ agent personality calibrated</span>';
    $('doneTags').innerHTML = (p.traits || []).map(t => '<span>' + esc(t) + '</span>').join('');
    $('doneOverlay').classList.add('show');
    hap('success');
  }

  /* ----------------------------------------------------------
     Boot
  ---------------------------------------------------------- */
  const ready = (fn) => document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', fn) : fn();
  ready(async function () {
    await loadBrainStats();
    const statusEl = $('chatStatus');
    if (statusEl) statusEl.textContent = formatBrainStatus();

    // paint the persona into the header (gender-aware)
    const nameEl = $('personaName'), headAv = $('headAvatar');
    if (nameEl) nameEl.textContent = PERSONA.name.toUpperCase();
    if (headAv) headAv.firstChild.textContent = PERSONA.letter;
    document.title = 'Dateify — Vibe Calibration with ' + PERSONA.name;

    const input = $('msgInput');
    input.placeholder = 'Message ' + PERSONA.name + '…';
    input.addEventListener('input', updateSendState);
    $('composer').addEventListener('submit', (e) => {
      e.preventDefault();
      const v = input.value; input.value = ''; updateSendState();
      send(v);
    });
    $('finishBtn').addEventListener('click', finalize);
    $('backBtn').addEventListener('click', () => window.DateifyFlow.go('import.html'));
    $('doneCta').addEventListener('click', () => { toast('NEXT → COMPILING AGENT'); window.DateifyFlow.go('compile.html'); });
    $('redoBtn').addEventListener('click', () => location.reload());

    // Robin opens — server brain generates unique opener; banned clichés blocked
    let opener = freshLocalOpener();
    const serverOpener = await fetchServerOpener();
    if (serverOpener) opener = serverOpener;
    await robinSays(opener);
    input.focus();
  });
})();
