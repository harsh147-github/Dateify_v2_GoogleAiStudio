// Bundle match.js + three.js (+ addons) into a single classic IIFE script.
// Android System WebView import-map/ESM support is inconsistent across devices,
// which left Screen 5.5 a black canvas. A pre-bundled classic script removes all
// runtime module resolution, so it runs everywhere.
import { build } from 'esbuild';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const webapp = join(root, 'V2', 'Whatif_AutoDates (1)', 'webapp');

const common = {
  bundle: true,
  format: 'iife',
  target: ['es2018'],
  platform: 'browser',
  minify: true,
  legalComments: 'none',
  logLevel: 'info'
};

await build({ ...common, entryPoints: [join(webapp, 'match.js')], outfile: join(webapp, 'match.bundle.js') });
console.log('Bundled → match.bundle.js');

await build({ ...common, entryPoints: [join(webapp, 'cafe3d.js')], outfile: join(webapp, 'cafe3d.bundle.js') });
console.log('Bundled → cafe3d.bundle.js');
