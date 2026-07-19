// Generates webapp/assets/cafe.jpg — warm café backdrop for live.html.
import sharp from 'sharp';
import { mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'V2', 'Whatif_AutoDates (1)', 'webapp', 'assets');
const out = join(outDir, 'cafe.jpg');

if (!existsSync(outDir)) mkdirSync(outDir, { recursive: true });

const w = 1920;
const h = 1080;
const svg = `<svg width="${w}" height="${h}" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#2a1810"/>
      <stop offset="45%" stop-color="#4a2f1f"/>
      <stop offset="100%" stop-color="#1a120c"/>
    </linearGradient>
    <radialGradient id="l" cx="70%" cy="25%" r="55%">
      <stop offset="0%" stop-color="#ffb86a" stop-opacity="0.35"/>
      <stop offset="100%" stop-color="#000" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="100%" height="100%" fill="url(#g)"/>
  <rect width="100%" height="100%" fill="url(#l)"/>
  <ellipse cx="320" cy="820" rx="280" ry="40" fill="#000" opacity="0.25"/>
  <rect x="180" y="520" width="420" height="18" rx="9" fill="#5c3d28" opacity="0.6"/>
  <rect x="220" y="380" width="120" height="160" rx="8" fill="#6b4a32" opacity="0.5"/>
</svg>`;

await sharp(Buffer.from(svg)).jpeg({ quality: 82, mozjpeg: true }).toFile(out);
console.log('Wrote', out);
