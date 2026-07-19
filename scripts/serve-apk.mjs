// Serves Dateify.apk on your LAN so your phone can download & install in one tap.
import http from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const apkPath = join(root, 'dist', 'android', 'Dateify.apk');
const port = Number(process.env.DATEIFY_APK_PORT || 8765);

function pickLanIp() {
  const nets = os.networkInterfaces();
  const prefer = [/wi-?fi/i, /ethernet/i];
  const names = Object.keys(nets).sort((a, b) => {
    const s = (n) => { const i = prefer.findIndex((re) => re.test(n)); return i === -1 ? 99 : i; };
    return s(a) - s(b);
  });
  for (const name of names) {
    if (/loopback|wsl|hyper|bluetooth|virtual|vmware|vethernet/i.test(name)) continue;
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal && !net.address.startsWith('169.254.')) {
        return net.address;
      }
    }
  }
  return '127.0.0.1';
}

if (!existsSync(apkPath)) {
  console.error('APK missing. Run: npm run android:apk');
  process.exit(1);
}

const ip = pickLanIp();
const mb = (statSync(apkPath).size / (1024 * 1024)).toFixed(1);
const apkUrl = `http://${ip}:${port}/Dateify.apk`;

const page = `<!DOCTYPE html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Install Dateify</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  body{font-family:system-ui,sans-serif;background:#0a0a0a;color:#f4f1ea;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px}
  .card{max-width:360px;width:100%;background:#141414;border:1px solid #2a2a2a;border-radius:16px;padding:28px 24px;text-align:center}
  h1{font-size:1.35rem;margin-bottom:8px}
  p{color:#aaa;font-size:.9rem;line-height:1.5;margin-bottom:20px}
  a.btn{display:block;background:#5fd97a;color:#0b0f0c;font-weight:700;text-decoration:none;padding:16px 20px;border-radius:12px;font-size:1rem}
  .meta{margin-top:16px;font-size:.75rem;color:#666}
</style></head>
<body>
  <div class="card">
    <h1>Install Dateify</h1>
    <p>Tap below to download the app (${mb} MB). When prompted, allow install from your browser.</p>
    <a class="btn" href="/Dateify.apk" download="Dateify.apk">Download &amp; install</a>
    <p class="meta">Phone and PC must be on the same Wi‑Fi.</p>
  </div>
</body></html>`;

const server = http.createServer((req, res) => {
  if (req.url === '/' || req.url === '/index.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(page);
    return;
  }
  if (req.url === '/Dateify.apk' || req.url === '/apk') {
    res.writeHead(200, {
      'Content-Type': 'application/vnd.android.package-archive',
      'Content-Disposition': 'attachment; filename="Dateify.apk"',
    });
    createReadStream(apkPath).pipe(res);
    return;
  }
  res.writeHead(404).end('Not found');
});

server.listen(port, '0.0.0.0', () => {
  console.log('\n=== Dateify install server ===');
  console.log('On your phone (same Wi‑Fi), open:\n');
  console.log(`  ${apkUrl.replace('/Dateify.apk', '/')}`);
  console.log(`\nDirect APK: ${apkUrl}`);
  console.log('\nPress Ctrl+C to stop.\n');
});
