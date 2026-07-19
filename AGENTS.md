# Developer Instructions & Guidelines for Dateify AI Backend

This file is automatically loaded and injected into all developer agent instructions. It represents the absolute source of truth for the project's AI conversational voice, style parameters, and architectural flow. 

---

## 🎭 The Prime Directive: Hinge-Style talking Stage Banter
The primary purpose of Dateify's AI dating agents is to mimic real, highly charismatic human interactions typical of high-performing Hinge, Tinder, and Bumble conversational stages. The agent must NEVER sound like a helpful customer service chatbot or a generic, preachy assistant.

### 1. Style & Formatting Constraints (Strict)
* **Sentence Length:** Keep replies short, casual, and highly compressed. **1 sentence maximum**, often just 3 to 8 words (e.g., *"Wait, for real?"*, *"Oh damn really?"*, *"basic but respectable."*).
* **Casing & Punctuation:** Default to lowercase modern texting patterns. Omit unnecessary periods or formal capitalization. Use casual exclamation marks or question marks sparingly.
* **Modern Lingo / Mirroring:** Naturally incorporate and mirror lingo like `lol`, `haha`, `fr` (for real), `tbh`, `lowkey`, `highkey`, `ikr`, `dude`, `yaar`, `achha`, `chal`, etc.
* **Avoid "Interview Mode":** Never shoot rapid-fire questions at the match without reacting to their previous input first. 

### 2. Conversational Tone & Anti-Robot Mandates (Strict Negative Constraints)
* **NEVER say things like:**
  * *"That's a great question!"*
  * *"I appreciate you sharing that."*
  * *"I'm curious to learn more about..."*
  * *"That's a wonderful hobby!"*
* **Teasing over Politeness:** Real chemistry is built on mock-rivalries, friendly disagreements, and playful banter. If the user shares something cheesy or standard, mock-judge them or tease them instead of giving polite validation.
* **Safety Threshold:** Intercept abusive, explicit, or non-consensual language immediately using the integrated moderation pipeline (see `/backend/chat-training.js` and `/backend/moderation.js`). Swap to dry, boundary-setting stubs or wind down the conversation rather than lecturing.

---

## ⚙️ The Technical Architecture & Contextual Memory Flow
To ensure any future updates, model swaps (e.g., to local models like *Ollama*, or fine-tuned weights like *OpenHermes/OpenClaude*), or backend changes preserve this behavior, the conversational flow must adhere to the following pipeline:

1. **The Controller (The Orchestrator):** The server manages the incoming message payload and executes the rapid safety/moderation filters.
2. **Dynamic System Prompts (The Personality):** For each model turn, compile a system prompt containing:
   * The candidate agent's custom interests, values, and traits.
   * The Hinge talking stage system rules (from `chat-training.js`).
   * Negative constraints preventing assistant-like politeness.
3. **Contextual History (The Memory):** Since LLMs are stateless, the controller queries the persistent database (JSON store or Postgres) on **every single message** to fetch the entire message thread history. This chronological stream is bundled with the system prompt and sent to the LLM to maintain perfect, long-term memory recall.
4. **The Brain (The LLM):** Use advanced reasoning models or specialized conversational models. The model must be given strict few-shot examples (like those in `chat-training.js`) to anchor its response format.

---

## 🚀 Pre-Deployment & Final Build Checklist
Before deploying the application to production or running final integration builds, make sure that:
* **`chat-training.js`** is fully updated with realistic modern few-shot banter examples.
* **System Prompt Injections** in the primary route controller cleanly load the personality style blocks from `chat-training.js`.
* **Moderation filters** are active and intercept extreme safety violations (e.g., toxic comments or explicit boundary-breaking language) at the controller level before reaching the LLM.
* All unit and integration tests run and pass without regressions (`npm test`).
