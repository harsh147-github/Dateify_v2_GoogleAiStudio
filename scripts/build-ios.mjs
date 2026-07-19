/* Prepare the iOS app: sync the web UI into www/, inject the live backend URL
 * into mobile-env.js (so the built app talks to your server), and run
 * `npx cap sync ios`. Run this on a Mac (Xcode + CocoaPods required), then
 * `npx cap open ios` and Archive.
 *
 * Backend URL: pass `--api-base https://your.onrender.com` OR set
 * DATEIFY_API_URL. Without it, the app falls back to relative/offline mocks.
 *
 * Mirrors scripts/build-android.mjs's web-prep so both platforms behave
 * identically.
 */
import { spawnSync } from 'node:child_process';
import { cpSync, rmSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'V2', 'Whatif_AutoDates (1)', 'webapp');
const dest = join(root, 'www');
const args = process.argv.slice(2);

const apiBase = (() => {
  const i = args.indexOf('--api-base');
  if (i >= 0) return (args[i + 1] ?? '').trim();
  if (process.env.DATEIFY_API_URL) return process.env.DATEIFY_API_URL.trim();
  return '';
})();

function run(cmd, cmdArgs, cwd) {
  console.log('\n>>', cmd, ...cmdArgs);
  const r = spawnSync(cmd, cmdArgs, { cwd, stdio: 'inherit', shell: process.platform === 'win32' });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

if (!existsSync(src)) { console.error('Source webapp not found:', src); process.exit(1); }

// Same web bundle prep as Android: café backdrop + Three.js bundle, then stage www/.
run('node', ['scripts/gen-cafe-asset.mjs'], root);
run('node', ['scripts/bundle-three.mjs'], root);
if (existsSync(dest)) rmSync(dest, { recursive: true, force: true });
mkdirSync(dest, { recursive: true });
cpSync(src, dest, { recursive: true });

// Inject the backend URL + build stamp into the staged mobile-env.js.
let envJs = readFileSync(join(src, 'mobile-env.js'), 'utf8');
envJs = envJs.replace('__DATEIFY_API_BASE__', apiBase);
envJs = envJs.replace('__DATEIFY_BUILD__', new Date().toISOString().slice(0, 16).replace('T', ' '));
writeFileSync(join(dest, 'mobile-env.js'), envJs, 'utf8');
console.log('mobile-env.js API base:', apiBase || '(empty — set --api-base or DATEIFY_API_URL)');

// Sync into the iOS project (installs pods on a Mac).
run('npx', ['cap', 'sync', 'ios'], root);
console.log('\n✔ iOS prepared. Next: npx cap open ios  →  set your Team in Signing  →  Product > Archive.');
