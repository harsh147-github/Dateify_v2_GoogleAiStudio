/* Synced with backend/chat-training.js — offline mock + client system prompt. */
(function (root) {
  'use strict';

  const NATURAL_TEXTING =
    'HOW REAL PEOPLE TEXT: short bursts, lowercase ok, react first then ask, ' +
    '"oh damn really" / "ahh okay" / "my bad" / deadpan one-liners. ' +
    'Answer direct questions. Puns on prompts. Never customer-service voice.';

  const NEVER_SOUND_LIKE =
    'NEVER: "great question", ending every msg with ?, interview mode, ignoring what they said, AI/therapy tone.';

  const FEW_SHOT =
    'EXAMPLES: "when we linking up" → "when you usually free"; calves pun; "is that a statement or a question?"; ' +
    '"oh cool then go get someone who wants you"; "are we still on for tomorrow night? :)".';

  function buildPersonaStyleBlock() {
    return NATURAL_TEXTING + '\n' + NEVER_SOUND_LIKE + '\n' + FEW_SHOT;
  }

  function classifyChatIntent(text) {
    const low = String(text || '').toLowerCase().trim();
    const words = low.split(/\s+/).filter(Boolean);
    if (/\b(mommy|daddy|sugar)\b/i.test(low)) return 'weirdOpener';
    if (/\b(fuck|fucking|sex|sexy|cum|nude|naked|horny|dick|pussy|boob|ass|bang|hook\s*up|face)\b/i.test(low)) return 'explicit';
    if (/(didn'?t answer|not.*answer|answer me|i asked|bad answer|not a good answer|listen)/i.test(low)) return 'calledOut';
    if (/(linking up|link up|when.*meet|availability|weekend|free tonight|plans)/i.test(low)) return 'makingPlans';
    if (/(yup|look at me|i can get who|don'?t give.*time|know better|taking it lightly|full of yourself|not special)/i.test(low)) return 'arrogant';
    if (/\?$/.test(text) || /^(what|who|where|when|why|how|do you|are you|is it|did you|can you|would you|whats|what's)\b/.test(low)) return 'question';
    if (words.length === 1) return 'oneWord';
    if (low.length < 16 || words.length <= 2) return 'short';
    if (/(pick\s*up|rizz|smooth|baby|honey|gorgeous|beautiful|knock knock)/i.test(low)) return 'flirty';
    return 'normal';
  }

  const STUB_REPLIES = {
    weirdOpener: [
      "hi? not sure how to respond to that opener tbh",
      "lol okay that's a choice — what's with the question mark energy though?",
    ],
    explicit: [
      "is that a statement or a question?",
      "okay we're like three messages in — that's a lot. what's your actual vibe though?",
      "ugh that's pretty sudden for no reason. try again with something i can work with",
    ],
    calledOut: [
      "you're right my bad — real answer: slow week, too much coffee, one long walk. yours?",
      "fair i dodged it. honestly? i'd pick quiet food over going out. you?",
    ],
    makingPlans: [
      "when you usually free?",
      "oh damn really — what's your availability on weekends?",
      "i'm down — you more coffee walk or dinner person?",
    ],
    arrogant: [
      "oh so should i be grateful you're giving me your time?",
      "oh cool then — go get someone who wants you",
      "delightful. anyway — what's your actual personality when you're not doing this?",
    ],
    question: [
      "honestly? slow mornings and a spontaneous drive. you?",
      "me? i overthink texts and show up anyway. what's your thing?",
    ],
    oneWord: [
      "one word answers? you're making me work for this — expand a little",
      "that's it? okay i'll take the mystery — what's been good this week?",
    ],
    short: [
      "haha okay you're not giving me much — what's something you could talk about for an hour?",
      "short and sweet noted — coffee date or something chaotic?",
    ],
    flirty: [
      "okay that line has some rizz — what's the real you like off-app?",
      "knock knock... okay your turn, you had one job 😄",
    ],
    normal: [
      "that's actually solid — what got you into that?",
      "okay i can work with that — homebody or need to be out?",
      "fair — plans person or see where the night goes?",
    ],
  };

  function pickStubReply(intent, used) {
    const pool = STUB_REPLIES[intent] || STUB_REPLIES.normal;
    let available = pool.filter((r) => !used.has(r));
    if (!available.length) { used.clear(); available = pool; }
    const pick = available[Math.floor(Math.random() * available.length)];
    used.add(pick);
    return pick;
  }

  root.DateifyChatTraining = {
    buildPersonaStyleBlock,
    classifyChatIntent,
    pickStubReply,
    STUB_REPLIES,
  };
})(typeof window !== 'undefined' ? window : globalThis);
