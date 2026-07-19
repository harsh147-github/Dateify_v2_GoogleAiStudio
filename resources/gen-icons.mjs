// Renders the Dateify pixel-heart brand mark into the PNGs @capacitor/assets
// expects. The heart matches the in-app logo (a smiley pixel heart).
// Run: node resources/gen-icons.mjs
import sharp from "sharp";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const dir = dirname(fileURLToPath(import.meta.url));

// Pixel-art heart with a smiling face — identical to the app's brand logo.
const HEART = [
  "..###...###..",
  ".#...#.#...#.",
  "#.....#.....#",
  "#...........#",
  "#..#.....#..#",
  "#...........#",
  "#...#...#...#",
  ".#...###...#.",
  "..#.......#..",
  "...#.....#...",
  "....#...#....",
  ".....#.#.....",
  "......#......",
];

const RED = "#E8485F";    // brand heart red
const CREAM = "#F2EFE9";  // light brand background

function heartRects(cell, ox, oy) {
  let r = "";
  for (let y = 0; y < HEART.length; y++) {
    for (let x = 0; x < HEART[y].length; x++) {
      if (HEART[y][x] === "#") {
        r += `<rect x="${ox + x * cell}" y="${oy + y * cell}" width="${cell}" height="${cell}" fill="${RED}"/>`;
      }
    }
  }
  return r;
}

// scale = fraction of the canvas the heart spans (smaller for adaptive safe zone)
function buildSVG({ bg = null, scale = 0.6, rounded = false } = {}) {
  const S = 1024;
  const cols = 13;
  const cell = Math.floor((S * scale) / cols);
  const grid = cell * cols;
  const ox = Math.round((S - grid) / 2);
  const oy = Math.round((S - grid) / 2);
  const bgRect = bg
    ? `<rect width="${S}" height="${S}"${rounded ? ` rx="${Math.round(S * 0.22)}"` : ""} fill="${bg}"/>`
    : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}" viewBox="0 0 ${S} ${S}">${bgRect}${heartRects(cell, ox, oy)}</svg>`;
}

// keep an SVG source of truth too
const fullSVG = buildSVG({ bg: CREAM, scale: 0.62, rounded: true });
writeFileSync(join(dir, "icon.svg"), fullSVG);

// 1024x1024 full icon (cream bg + heart)
await sharp(Buffer.from(fullSVG)).resize(1024, 1024).png().toFile(join(dir, "icon.png"));

// Foreground-only for Android adaptive icons: transparent bg, heart in safe zone.
await sharp(Buffer.from(buildSVG({ bg: null, scale: 0.5 })))
  .resize(1024, 1024).png().toFile(join(dir, "icon-foreground.png"));

// Solid cream background layer for adaptive icons.
await sharp({ create: { width: 1024, height: 1024, channels: 4, background: CREAM } })
  .png().toFile(join(dir, "icon-background.png"));

// Splash: heart centered on cream.
const mark = await sharp(Buffer.from(buildSVG({ bg: null, scale: 0.62 }))).resize(720, 720).png().toBuffer();
for (const name of ["splash.png", "splash-dark.png"]) {
  await sharp({ create: { width: 2732, height: 2732, channels: 4, background: CREAM } })
    .composite([{ input: mark, gravity: "center" }])
    .png().toFile(join(dir, name));
}

console.log("Generated heart icon.png, icon-foreground.png, icon-background.png, splash.png, splash-dark.png");
