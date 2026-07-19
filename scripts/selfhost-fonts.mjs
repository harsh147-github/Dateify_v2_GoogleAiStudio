// Self-host the app's Google Fonts: fetch each family's CSS as woff2, download
// the font binaries locally, and emit one fonts.css that references them by
// relative path. Removes the app's only external runtime dependency.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const OUT = process.argv[2];
if (!OUT) { console.error('usage: node selfhost-fonts.mjs <outdir>'); process.exit(1); }
mkdirSync(OUT, { recursive: true });

// A modern Chrome UA makes Google Fonts serve woff2 (smallest, universally
// supported on Android WebView / iOS / all evergreen browsers).
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

const FAMILIES = [
  'family=Pixelify+Sans:wght@400..700',
  'family=JetBrains+Mono:wght@400;500;700',
  'family=Newsreader:ital,opsz,wght@0,16..72,400;0,16..72,500;1,16..72,400;1,16..72,500',
  'family=Space+Grotesk:wght@400;500;600;700',
];

async function fetchText(url) {
  const r = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.text();
}
async function fetchBuf(url) {
  const r = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return Buffer.from(await r.arrayBuffer());
}

let css = `/* Self-hosted app fonts — generated, no external Google dependency.\n   Regenerate with scripts/selfhost-fonts.mjs. */\n`;
let n = 0, bytes = 0;
const seen = new Map();

for (const fam of FAMILIES) {
  const url = `https://fonts.googleapis.com/css2?${fam}&display=swap`;
  let block = await fetchText(url);
  // Find every gstatic font URL, download it, rewrite to a local filename.
  const urls = [...block.matchAll(/url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)/g)].map(m => m[1]);
  for (const u of urls) {
    let local = seen.get(u);
    if (!local) {
      const ext = (u.match(/\.(woff2|woff|ttf)(\?|$)/) || [,'woff2'])[1];
      const famName = fam.match(/family=([^:]+)/)[1].replace(/\+/g, '');
      local = `${famName}-${(n++)}.${ext}`;
      const buf = await fetchBuf(u);
      writeFileSync(join(OUT, local), buf);
      bytes += buf.length;
      seen.set(u, local);
      console.log(`  ${local}  ${(buf.length/1024).toFixed(1)} KB`);
    }
    block = block.split(u).join(`./fonts/${local}`);
  }
  css += `\n/* ${fam} */\n` + block.trim() + '\n';
}

writeFileSync(join(OUT, 'fonts.css'), css);
console.log(`\nfonts.css written · ${n} files · ${(bytes/1024).toFixed(0)} KB total`);
