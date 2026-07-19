// Sync V2 webapp → www, inject mobile API base, cap sync, Gradle release build.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, appendFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import os from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'V2', 'Whatif_AutoDates (1)', 'webapp');
const dest = join(root, 'www');
const androidDir = join(root, 'android');

const args = process.argv.slice(2);
const variant = args.includes('--debug') ? 'debug' : 'release';
const skipGradle = args.includes('--sync-only');
const forPhone = args.includes('--phone');
const sideload = args.includes('--sideload') || args.includes('--standalone');

function pickLanIp() {
  const nets = os.networkInterfaces();
  const prefer = [/wi-?fi/i, /ethernet/i, /eth/i];
  const ordered = Object.keys(nets).sort((a, b) => {
    const score = (n) => prefer.findIndex((re) => re.test(n));
    return (score(a) === -1 ? 99 : score(a)) - (score(b) === -1 ? 99 : score(b));
  });
  for (const name of ordered) {
    if (/loopback|wsl|hyper|bluetooth|virtual|vmware|vethernet/i.test(name)) continue;
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal && !net.address.startsWith('169.254.')) {
        return net.address;
      }
    }
  }
  return '';
}

// The live production backend. A release APK handed to real users MUST point
// here, otherwise every /api call resolves to a relative path with no server
// behind it and the app is a dead shell. So a release build with no explicit
// override falls back to this rather than to an empty base.
const PROD_API_BASE = 'https://dateify-jg2h.onrender.com';

const apiBase = (() => {
  const i = args.indexOf('--api-base');
  if (i >= 0) return args[i + 1] ?? '';
  if (process.env.DATEIFY_API_URL) return process.env.DATEIFY_API_URL.trim();
  if (sideload) return '';
  if (forPhone) {
    const ip = pickLanIp();
    if (!ip) {
      console.error('Could not detect LAN IP. Pass --api-base http://YOUR_PC_IP:3000');
      process.exit(1);
    }
    return `http://${ip}:3000`;
  }
  // debug → Android emulator loopback; release → the real production backend.
  return variant === 'debug' ? 'http://10.0.2.2:3000' : PROD_API_BASE;
})();

function run(cmd, cmdArgs, cwd) {
  console.log('\n>>', cmd, ...cmdArgs);
  const r = spawnSync(cmd, cmdArgs, { cwd, stdio: 'inherit', shell: process.platform === 'win32' });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

if (!existsSync(src)) {
  console.error('Source webapp not found:', src);
  process.exit(1);
}

// Ensure café backdrop exists.
run('node', ['scripts/gen-cafe-asset.mjs'], root);

// Bundle Three.js + match.js into a single classic script (Screen 5.5).
run('node', ['scripts/bundle-three.mjs'], root);

if (existsSync(dest)) rmSync(dest, { recursive: true, force: true });
mkdirSync(dest, { recursive: true });
cpSync(src, dest, { recursive: true });

const mobileEnv = join(dest, 'mobile-env.js');
let envJs = readFileSync(join(src, 'mobile-env.js'), 'utf8');
envJs = envJs.replace('__DATEIFY_API_BASE__', apiBase);
const buildStamp = new Date().toISOString().slice(0, 16).replace('T', ' ');
envJs = envJs.replace('__DATEIFY_BUILD__', buildStamp);
writeFileSync(mobileEnv, envJs, 'utf8');
console.log('mobile-env.js API base:', apiBase || '(empty — offline mocks)');
console.log('mobile-env.js build:', buildStamp);

// Hard guard: the placeholder MUST have been replaced, or the app ships with a
// literal "__DATEIFY_API_BASE__" base and every API call 404s. Fail the build
// loudly rather than producing a broken APK that looks fine.
if (readFileSync(mobileEnv, 'utf8').includes('__DATEIFY_API_BASE__') ||
    readFileSync(mobileEnv, 'utf8').includes('__DATEIFY_BUILD__')) {
  console.error('\n❌ build-android: mobile-env.js still contains an un-replaced placeholder — aborting.');
  process.exit(1);
}

// A release APK/AAB is what gets handed to real users. If it somehow ends up
// with an empty, localhost, LAN, or plain-HTTP base, it cannot reach the live
// backend on a stranger's phone — fail hard, don't ship it quietly.
if (variant === 'release' && !sideload) {
  const reachable = /^https:\/\//i.test(apiBase);
  if (!reachable) {
    console.error('\n❌ RELEASE build has a non-production API base: ' +
      (apiBase || '(empty)') + '\n    This APK would NOT reach the live server on a real phone.' +
      '\n    Pass --api-base https://your-backend or set DATEIFY_API_URL.\n');
    process.exit(1);
  }
}

for (const file of ['index.html', 'connect.html', 'import.html', 'calibrate.html', 'compile.html', 'match.html', 'live.html']) {
  const p = join(dest, file);
  let html = readFileSync(p, 'utf8');
  if (!html.includes('mobile-env.js')) {
    html = html.replace('<script src="flow.js"></script>', '<script src="mobile-env.js"></script>\n  <script src="flow.js"></script>');
    writeFileSync(p, html, 'utf8');
  }
}

run('npx', ['cap', 'sync', 'android'], root);

if (skipGradle) {
  console.log('Sync complete (--sync-only).');
  process.exit(0);
}

// Use the wrapper's absolute path: some shells/environments disable the
// current-directory exe search (NoDefaultCurrentDirectoryInExePath), so a bare
// `gradlew.bat` is "not recognized" even with cwd set to androidDir.
const gradle = process.platform === 'win32'
  ? join(androidDir, 'gradlew.bat')
  : join(androidDir, 'gradlew');
const task = variant === 'debug' ? 'assembleDebug' : 'bundleRelease assembleRelease';
run(gradle, [task], androidDir);

console.log('\n=== Build complete ===');
if (variant === 'debug') {
  console.log('APK:', join(androidDir, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk'));
} else {
  console.log('AAB (Play Store):', join(androidDir, 'app', 'build', 'outputs', 'bundle', 'release', 'app-release.aab'));
  console.log('APK (sideload):  ', join(androidDir, 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk'));
}

// Append to logs/BUILD_LOG.md
try {
  const logPath = join(root, 'logs', 'BUILD_LOG.md');
  const gitHash = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, encoding: 'utf8' }).stdout?.trim() || 'unknown';
  const ts = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour12: false });
  const distApk = join(root, 'dist', 'android', 'Dateify.apk');
  let sizeMb = '';
  try { sizeMb = (statSync(distApk).size / (1024 * 1024)).toFixed(2) + ' MB'; } catch (e) { sizeMb = 'n/a'; }
  const buildType = sideload ? (apiBase ? 'apk-hosted' : 'apk-debug') : (forPhone ? 'apk-phone' : variant);
  const line = `\n### ${ts} IST — \`${gitHash}\` — ${buildType}\n| API | \`${apiBase || '(offline)'}\` |\n| Build stamp | \`${buildStamp}\` |\n| Variant | ${variant} |\n| Dist APK size | ${sizeMb} |\n`;
  appendFileSync(logPath, line, 'utf8');
  console.log('Logged build → logs/BUILD_LOG.md');
} catch (e) { console.warn('Could not append BUILD_LOG:', e.message); }
