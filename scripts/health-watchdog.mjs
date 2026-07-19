#!/usr/bin/env node
/* ============================================================
   Dateify — health watchdog
   ------------------------------------------------------------
   Polls the production /api/health and a couple of key endpoints and
   exits non-zero if anything is wrong. Designed to be run by ANY scheduler
   (cron, GitHub Actions schedule, UptimeRobot webhook, Render cron job) so
   you get alerted instead of discovering an outage from users.

   Usage:
     node scripts/health-watchdog.mjs                 # checks prod
     DATEIFY_URL=http://localhost:3000 node scripts/health-watchdog.mjs

   Exit codes: 0 = healthy, 1 = unhealthy/unreachable. Pair with any alerting
   (email/Slack/PagerDuty) on a non-zero exit.
   ============================================================ */

// Accept either a base origin or a full .../api/health URL — normalize to origin.
// If unset, skip gracefully (exit 0) so schedulers never false-alarm on a URL
// that doesn't exist. Set DATEIFY_URL to your live backend to enable real checks.
const BASE = (process.env.DATEIFY_URL || '').replace(/\/api\/health\/?$/, '').replace(/\/+$/, '');
const TIMEOUT_MS = Number(process.env.DATEIFY_WATCHDOG_TIMEOUT || 15000);
if (!BASE) {
  console.log('[watchdog] DATEIFY_URL not set — skipping (nothing to probe).');
  process.exit(0);
}

async function get(path) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(BASE + path, { signal: ctrl.signal });
    const text = await res.text();
    let json = null; try { json = JSON.parse(text); } catch (_) {}
    return { ok: res.ok, status: res.status, json };
  } finally { clearTimeout(t); }
}

(async () => {
  const problems = [];
  try {
    const h = await get('/api/health');
    if (!h.ok || !h.json || h.json.ok !== true) problems.push(`/api/health -> ${h.status} ${JSON.stringify(h.json)}`);
    else {
      if (!h.json.claude) problems.push('claude not configured (claude:false)');
      if (h.json.store !== 'postgres' && h.json.store !== 'file') problems.push('store backend unknown');
      console.log(`[watchdog] health ok · store=${h.json.store} claude=${h.json.claude} billing=${h.json.billing && h.json.billing.configured}`);
    }
  } catch (e) { problems.push('/api/health unreachable: ' + (e.message || e)); }

  // Billing is a warning, not a liveness failure (it may not be deployed yet).
  try {
    const b = await get('/api/billing/status');
    if (!b.ok) console.warn(`[watchdog] note: /api/billing/status -> ${b.status} (billing not deployed yet?)`);
  } catch (e) { console.warn('[watchdog] note: /api/billing/status unreachable: ' + (e.message || e)); }

  if (problems.length) {
    console.error('[watchdog] UNHEALTHY:\n - ' + problems.join('\n - '));
    process.exit(1);
  }
  console.log('[watchdog] all checks passed ✓');
  process.exit(0);
})();
