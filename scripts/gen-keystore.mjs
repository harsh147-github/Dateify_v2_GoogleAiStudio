#!/usr/bin/env node
/* ============================================================
   Dateify — generate the Play Store upload keystore
   ------------------------------------------------------------
   Creates the release signing keystore + android/keystore.properties that
   android/app/build.gradle already reads. The actual signed AAB is then
   produced by `npm run android:build:release`.

   ⚠ KEEP THE GENERATED .jks AND ITS PASSWORDS SAFE AND BACKED UP.
   Losing them means you can NEVER update the app on the Play Store again.

   Usage (PowerShell / bash):
     KEYSTORE_PASSWORD=yourStrongPass KEY_PASSWORD=yourStrongPass \
     KEY_ALIAS=dateify CN="Your Name" ORG="Your Company" \
     node scripts/gen-keystore.mjs

   Requires the JDK `keytool` on PATH (ships with Android Studio's JDK).
   Refuses to overwrite an existing keystore.
   ============================================================ */
import { execFileSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ksFile = resolve(root, 'android', 'dateify-release.jks');
const propsFile = resolve(root, 'android', 'keystore.properties');

const ksPass = process.env.KEYSTORE_PASSWORD;
const keyPass = process.env.KEY_PASSWORD || ksPass;
const alias = process.env.KEY_ALIAS || 'dateify';
const cn = process.env.CN || 'Dateify';
const org = process.env.ORG || 'Dateify';
const validityDays = process.env.VALIDITY_DAYS || '10000'; // ~27 years (Play requires >= 25y)

function die(msg) { console.error('\n✖ ' + msg + '\n'); process.exit(1); }

if (!ksPass || ksPass.length < 6) {
  die('Set a strong KEYSTORE_PASSWORD env var (>=6 chars). See header for usage.');
}
if (existsSync(ksFile)) {
  die('Keystore already exists at ' + ksFile + ' — refusing to overwrite (losing it bricks store updates). Delete it manually only if you are 100% sure.');
}

console.log('Generating release keystore at', ksFile);
try {
  execFileSync('keytool', [
    '-genkeypair', '-v',
    '-keystore', ksFile,
    '-alias', alias,
    '-keyalg', 'RSA', '-keysize', '2048',
    '-validity', validityDays,
    '-storepass', ksPass,
    '-keypass', keyPass,
    '-dname', `CN=${cn}, O=${org}, C=IN`,
  ], { stdio: 'inherit' });
} catch (e) {
  die('keytool failed — is the JDK installed and on PATH? (' + (e.message || e) + ')');
}

// build.gradle reads storeFile relative to android/ (rootProject), so a bare
// filename resolves to android/dateify-release.jks.
const props =
  `storeFile=dateify-release.jks\n` +
  `storePassword=${ksPass}\n` +
  `keyAlias=${alias}\n` +
  `keyPassword=${keyPass}\n`;
writeFileSync(propsFile, props);

console.log('\n✓ Wrote', propsFile, '(gitignored).');
console.log('✓ Now build the signed bundle:  npm run android:build:release');
console.log('\n⚠ BACK UP dateify-release.jks and these passwords somewhere safe. Losing them = no future Play Store updates.');
