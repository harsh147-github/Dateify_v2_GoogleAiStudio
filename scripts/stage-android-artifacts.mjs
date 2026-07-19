// Stage Play Store / QA artifacts into dist/android/
import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'dist', 'android');
mkdirSync(out, { recursive: true });

const artifacts = [
  ['android/app/build/outputs/bundle/release/app-release.aab', 'dateify-release.aab'],
  ['android/app/build/outputs/apk/release/app-release-unsigned.apk', 'dateify-release-unsigned.apk'],
  ['android/app/build/outputs/apk/debug/app-debug.apk', 'dateify-debug.apk'],
  ['android/app/build/outputs/apk/debug/app-debug.apk', 'Dateify-install.apk'],
];

for (const [src, name] of artifacts) {
  const p = join(root, src);
  if (!existsSync(p)) {
    console.warn('skip (missing):', src);
    continue;
  }
  const dest = join(out, name);
  copyFileSync(p, dest);
  const kb = Math.round(statSync(dest).size / 1024);
  console.log(`staged ${name} (${kb} KB)`);
}

console.log('\nOutput folder:', out);
