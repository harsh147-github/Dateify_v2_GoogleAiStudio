// Copy the signed debug APK to dist/android/Dateify.apk for phone sideload.
import { copyFileSync, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'android', 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
const outDir = join(root, 'dist', 'android');
const dest = join(outDir, 'Dateify.apk');

if (!existsSync(src)) {
  console.error('APK not built yet. Run: npm run android:apk');
  process.exit(1);
}

mkdirSync(outDir, { recursive: true });
copyFileSync(src, dest);
const mb = (statSync(dest).size / (1024 * 1024)).toFixed(1);

writeFileSync(
  join(outDir, 'HOW_TO_INSTALL.txt'),
  `Dateify — install on your Android phone
=====================================

1. Copy Dateify.apk to your phone (USB, Google Drive, WhatsApp, email, etc.)

2. On your phone, open the APK file.

3. If Android asks, allow install from this app (Files / Chrome / Drive).

4. Tap Install, then Open.

That's it. No Play Store, no computer needed after install.

The app runs standalone (offline demo mode). Full AI/backend features need a hosted server later.

File: Dateify.apk (${mb} MB)
`,
  'utf8'
);

console.log('Ready:', dest);
console.log('Size:', mb, 'MB');
console.log('Send this file to your phone and tap it to install.');
