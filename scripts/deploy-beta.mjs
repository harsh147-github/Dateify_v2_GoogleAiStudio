#!/usr/bin/env node
/* ============================================================
   deploy-beta.mjs — closed-beta web deploy helper (U10)
   ------------------------------------------------------------
   This repo cannot deploy for you (no cloud creds live here). Instead
   this script:
     (a) VALIDATES that a beta deploy would succeed — right Node version,
         all required files present, and the backend actually boots and
         answers /api/health same-origin (it also serves the webapp);
     (b) PRINTS the exact copy-paste steps to deploy ONE always-on web
         instance on Render (which serves API + UI same-origin);
     (c) supports --dry-run: run the validation only, deploy nothing.

   Dependency-free — Node stdlib only. Run from anywhere:
       node scripts/deploy-beta.mjs            # validate + print steps
       node scripts/deploy-beta.mjs --dry-run  # validate only (CI-friendly)

   Exit 0 = ready to deploy. Non-zero = a blocking problem was found.
   ============================================================ */
import { spawn } from 'node:child_process';
import { get as httpGet } from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const BACKEND_DIR = path.join(REPO_ROOT, 'V2', 'Whatif_AutoDates (1)', 'backend');
const WEBAPP_DIR = path.join(REPO_ROOT, 'V2', 'Whatif_AutoDates (1)', 'webapp');

const args = new Set(process.argv.slice(2));
const DRY_RUN = args.has('--dry-run');

// --- tiny console helpers (no deps) ---
const useColor = process.stdout.isTTY && !process.env.NO_COLOR;
const c = (code, s) => (useColor ? `\x1b[${code}m${s}\x1b[0m` : s);
const green = (s) => c('32', s);
const red = (s) => c('31', s);
const yellow = (s) => c('33', s);
const bold = (s) => c('1', s);
const ok = (m) => console.log(`${green('  ✓')} ${m}`);
const warn = (m) => console.log(`${yellow('  !')} ${m}`);
const fail = (m) => console.log(`${red('  ✗')} ${m}`);

let hardFail = false;
let softWarn = false;

function section(title) {
  console.log('\n' + bold(title));
}

/* ---------- 1. Node version ---------- */
function checkNode() {
  section('1. Runtime');
  const major = Number(process.versions.node.split('.')[0]);
  if (major >= 20) {
    ok(`Node ${process.versions.node} (>= 20, matches the deploy target)`);
  } else if (major >= 18) {
    warn(`Node ${process.versions.node} — works, but Render/Docker target Node 20. Prefer 20+.`);
    softWarn = true;
  } else {
    fail(`Node ${process.versions.node} is too old — the backend needs Node 18+ (20 recommended).`);
    hardFail = true;
  }
}

/* ---------- 2. Required files ---------- */
function checkFiles() {
  section('2. Required files');
  const required = [
    ['render.yaml', path.join(REPO_ROOT, 'render.yaml')],
    ['backend/server.js', path.join(BACKEND_DIR, 'server.js')],
    ['backend/package.json', path.join(BACKEND_DIR, 'package.json')],
    ['backend/store.js', path.join(BACKEND_DIR, 'store.js')],
    ['webapp/index.html', path.join(WEBAPP_DIR, 'index.html')],
    ['webapp/flow.js', path.join(WEBAPP_DIR, 'flow.js')],
  ];
  for (const [label, p] of required) {
    if (fs.existsSync(p)) ok(`${label}`);
    else { fail(`${label} is missing (expected at ${p})`); hardFail = true; }
  }

  // Sanity: render.yaml must declare the always-on beta web service.
  try {
    const y = fs.readFileSync(path.join(REPO_ROOT, 'render.yaml'), 'utf8');
    if (/name:\s*dateify-beta/.test(y) && /healthCheckPath:\s*\/api\/health/.test(y)) {
      ok('render.yaml declares the `dateify-beta` web service with a health check');
    } else {
      warn('render.yaml is missing the `dateify-beta` service or its /api/health check');
      softWarn = true;
    }
  } catch { /* the file-existence check above already reported this */ }

  // Sanity: flow.js falls back to a relative /api base for same-origin serving.
  try {
    const f = fs.readFileSync(path.join(WEBAPP_DIR, 'flow.js'), 'utf8');
    if (f.includes("BASE = ''") || /BASE\s*=\s*''/.test(f)) {
      ok('webapp/flow.js falls back to a relative /api base (same-origin ready)');
    } else {
      warn('Could not confirm flow.js same-origin fallback — verify manually.');
      softWarn = true;
    }
  } catch { /* reported above */ }
}

/* ---------- 3. Boot the backend + probe /api/health and /index.html ---------- */
function pickPort() {
  return 30000 + Math.floor(Math.random() * 9000);
}

function httpStatus(url) {
  return new Promise((resolve) => {
    const req = httpGet(url, (res) => {
      res.resume(); // drain
      resolve(res.statusCode);
    });
    req.on('error', () => resolve(0));
    req.setTimeout(2000, () => { req.destroy(); resolve(0); });
  });
}

async function waitFor(url, attempts = 25, gapMs = 400) {
  for (let i = 0; i < attempts; i++) {
    const code = await httpStatus(url);
    if (code === 200) return true;
    await new Promise((r) => setTimeout(r, gapMs));
  }
  return false;
}

async function checkBoot() {
  section('3. Backend boots + serves same-origin');

  if (!fs.existsSync(path.join(BACKEND_DIR, 'node_modules'))) {
    warn('backend/node_modules not found — skipping the live boot probe.');
    warn('Install first:  npm install --prefix "V2/Whatif_AutoDates (1)/backend"');
    softWarn = true;
    return;
  }

  const port = pickPort();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dateify-beta-'));
  const env = {
    ...process.env,
    PORT: String(port),
    NODE_ENV: 'production',
    DATEIFY_DATA_DIR: path.join(dataDir, 'd'),
    DATEIFY_MEMORY_DIR: path.join(dataDir, 'd', 'agent-memory'),
    DATEIFY_NEVER_EXPOSE_CODE: '1',
  };

  const child = spawn(process.execPath, ['server.js'], {
    cwd: BACKEND_DIR,
    env,
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => { stderr += d.toString(); });

  let exitedEarly = false;
  child.on('exit', () => { exitedEarly = true; });

  try {
    const healthy = await waitFor(`http://127.0.0.1:${port}/api/health`);
    if (!healthy) {
      fail(`Backend did not answer /api/health on port ${port} within ~10s.`);
      if (exitedEarly) fail('The server process exited during boot.');
      if (stderr.trim()) console.log(red('  server stderr:\n') + '    ' + stderr.trim().split('\n').join('\n    '));
      hardFail = true;
      return;
    }
    ok(`GET /api/health -> 200 (backend healthy on :${port})`);

    const idx = await httpStatus(`http://127.0.0.1:${port}/index.html`);
    if (idx === 200) ok('GET /index.html -> 200 (webapp served same-origin by the backend)');
    else { fail(`GET /index.html -> ${idx || 'no response'} (expected 200 — webapp not served)`); hardFail = true; }
  } finally {
    child.kill('SIGTERM');
    // give it a moment to flush, then hard-kill if still alive
    await new Promise((r) => setTimeout(r, 300));
    if (!child.killed) { try { child.kill('SIGKILL'); } catch {} }
    try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch {}
  }
}

/* ---------- 4. Print the deploy steps ---------- */
function printSteps() {
  section('4. Deploy ONE always-on beta on Render');
  const steps = `
  Render is the recommended host: it builds the FULL repo, so the backend
  serves the webapp same-origin from a single URL. (Fly/Docker is NOT wired
  for this beta — the backend Dockerfile builds a backend-only context and
  does not bundle the sibling webapp/, so it would serve the API without the
  UI. Use Render.)

  ${bold('First-time setup')}
    1. Push this branch/repo to GitHub (you likely already have).
    2. In Render: New  ->  Blueprint  ->  connect this repository.
       Render reads render.yaml and proposes the services. Deploy only the
       ${bold('dateify-beta')} service for the beta (comment out dateify-backend in
       render.yaml first if you don't want two always-on instances).
    3. On the Starter plan the persistent disk is created automatically. On
       the Free plan, delete the disk: block first (data resets on restart).
    4. After the first deploy, open the service -> Environment and set your
       own secrets (the ones marked sync:false). ALL are optional — the app
       boots + serves the UI without any of them:
         ANTHROPIC_API_KEY    unlock the real AI (else deterministic stubs)
         TWILIO_*             real SMS codes  (else codes go to server logs)
         RESEND_API_KEY       real email codes (else codes go to server logs)
         RAZORPAY_*           payments (else dormant)
       Beta-safety vars are already pinned in render.yaml:
         DATEIFY_NEVER_EXPOSE_CODE=1   DATEIFY_MODERATION=1
    5. Wait for the health check (/api/health) to go green, then share the URL:
         https://dateify-beta.onrender.com   (your service's URL)

  ${bold('Redeploy')}
    autoDeploy is on — push to the connected branch and Render redeploys,
    health-gated. Or hit "Manual Deploy" in the dashboard.

  ${bold('Verify after deploy')}
    curl -s https://<your-service>.onrender.com/api/health      # {"ok":true,...}
    open  https://<your-service>.onrender.com/index.html        # the app UI

  See ${bold('BETA.md')} for the full runbook (env vars, sharing, feedback).
`;
  console.log(steps);
}

/* ---------- main ---------- */
(async () => {
  console.log(bold('\nDateify closed-beta deploy check' + (DRY_RUN ? ' (--dry-run)' : '')));
  checkNode();
  checkFiles();
  await checkBoot();

  section('Result');
  if (hardFail) {
    fail('Not ready to deploy — fix the ✗ items above.');
    process.exit(1);
  }
  if (softWarn) ok('Ready to deploy (with warnings noted above).');
  else ok('All checks passed — ready to deploy.');

  printSteps();

  if (DRY_RUN) {
    console.log(green(bold('\n--dry-run: validation only, nothing was deployed. Exit 0.\n')));
  } else {
    console.log(yellow(bold('\nThis repo has no cloud creds — follow the printed steps to deploy. Exit 0.\n')));
  }
  process.exit(0);
})().catch((e) => {
  console.error(red('\nUnexpected error in deploy-beta.mjs:'), e && e.stack || e);
  process.exit(1);
});
