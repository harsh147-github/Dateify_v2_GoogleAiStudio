// Build APK → push via USB (adb) or start LAN download server for your phone.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const apk = join(root, 'dist', 'android', 'Dateify.apk');
const adb = join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk', 'platform-tools', 'adb.exe');

const skipBuild = process.argv.includes('--serve-only');

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { cwd: root, stdio: 'inherit', shell: process.platform === 'win32', ...opts });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

if (!skipBuild) {
  console.log('>> Building latest APK...');
  run('node', ['scripts/build-android.mjs', '--debug', '--sideload']);
  run('node', ['scripts/package-phone-apk.mjs']);
}

if (!existsSync(apk)) {
  console.error('APK not found:', apk);
  process.exit(1);
}

// USB install if a device is connected
if (existsSync(adb)) {
  const devices = spawnSync(adb, ['devices'], { encoding: 'utf8' });
  const lines = (devices.stdout || '').split('\n').filter((l) => l.includes('\tdevice'));
  if (lines.length) {
    console.log('\n>> Phone detected via USB — installing...');
    run(adb, ['install', '-r', apk]);
    run(adb, ['shell', 'am', 'start', '-n', 'com.dateify.app/.MainActivity']);
    console.log('\nInstalled and launched on your phone.');
    process.exit(0);
  }
}

console.log('\n>> No USB device — starting Wi‑Fi install server...');
console.log('   (Enable USB debugging + cable for automatic install next time.)\n');

const child = spawn(process.execPath, ['scripts/serve-apk.mjs'], {
  cwd: root,
  stdio: 'inherit',
  shell: false,
});
child.on('exit', (code) => process.exit(code ?? 0));
