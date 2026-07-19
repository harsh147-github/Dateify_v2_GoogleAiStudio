// Generate the splash hero image with Higgsfield (official SDK) and save it
// to public/hero.jpg, which the Splash screen picks up automatically.
//
// Setup (one time): get API credentials at https://higgsfield.ai → settings,
// then set them in your shell BEFORE running (never commit them):
//
//   PowerShell:
//     $env:HF_API_KEY="your_key_id"; $env:HF_API_SECRET="your_key_secret"; npm run hero
//   bash:
//     HF_API_KEY=your_key_id HF_API_SECRET=your_key_secret npm run hero
//
// Optional: override the look with HERO_PROMPT="..."
import { higgsfield, config } from "@higgsfield/client/v2";
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const creds =
  process.env.HF_CREDENTIALS ||
  (process.env.HF_API_KEY && process.env.HF_API_SECRET
    ? `${process.env.HF_API_KEY}:${process.env.HF_API_SECRET}`
    : null);

if (!creds) {
  console.error(
    "\n✗ Missing Higgsfield credentials.\n" +
      "  Set HF_API_KEY and HF_API_SECRET (get them at https://higgsfield.ai), e.g.\n" +
      '    PowerShell: $env:HF_API_KEY="..."; $env:HF_API_SECRET="..."; npm run hero\n'
  );
  process.exit(1);
}

config({ credentials: creds });

// Dark top third (for the wordmark), warm intimate café below — premium,
// editorial, not stocky. Tuned to match the Dateify red/near-black palette.
const prompt =
  process.env.HERO_PROMPT ||
  "Cinematic vertical photograph, intimate moment between a couple in a moody, dimly lit café at night, warm candlelight, soft bokeh, deep shadows, near-black background fading to subtle warm amber and crimson tones, 35mm film grain, shallow depth of field, premium editorial dating-app aesthetic, lots of dark negative space in the upper third, atmospheric and romantic, no text";

console.log("• Generating hero image (9:16)… this can take ~30–60s");

const jobSet = await higgsfield.subscribe("flux-pro/kontext/max/text-to-image", {
  input: {
    aspect_ratio: "9:16",
    prompt,
    safety_tolerance: 2,
    seed: Math.floor(Math.random() * 100000),
  },
  withPolling: true,
});

if (!jobSet.isCompleted) {
  console.error("✗ Generation did not complete:", jobSet.status || jobSet);
  process.exit(1);
}

const url = jobSet.jobs?.[0]?.results?.raw?.url;
if (!url) {
  console.error("✗ No image URL in result:", JSON.stringify(jobSet, null, 2));
  process.exit(1);
}

console.log("• Downloading:", url);
const res = await fetch(url);
const buf = Buffer.from(await res.arrayBuffer());
await mkdir(join(root, "public"), { recursive: true });
await writeFile(join(root, "public", "hero.jpg"), buf);

console.log("\n✓ Saved public/hero.jpg — refresh the app to see it behind the splash.\n");
