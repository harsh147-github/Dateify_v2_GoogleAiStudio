// Copies the V2 web bundle into ./www, which Capacitor uses as its webDir.
// The V2 folder name has spaces/parens which breaks some native tooling, so
// we stage a clean, no-spaces copy at the project root before `cap sync`.
import { cpSync, rmSync, existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'V2', 'Whatif_AutoDates (1)', 'webapp');
const dest = join(root, 'www');

if (!existsSync(src)) {
  console.error('Source webapp not found:', src);
  process.exit(1);
}
if (existsSync(dest)) rmSync(dest, { recursive: true, force: true });
mkdirSync(dest, { recursive: true });
cpSync(src, dest, { recursive: true });
console.log('Synced web bundle:\n  ', src, '\n->', dest);
