// Bundles the extension into dist/, which the Xcode project references.
import { build } from 'esbuild';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';

const out = 'dist';
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await build({
  entryPoints: { background: 'src/background.ts', content: 'src/content.ts', popup: 'src/popup/popup.ts' },
  bundle: true,
  format: 'iife',
  target: 'safari17',
  outdir: out,
  logLevel: 'info',
});
const manifest = JSON.parse(await readFile('src/manifest.json', 'utf8'));
if (process.env.BOUNCER_VERSION) manifest.version = process.env.BOUNCER_VERSION;
await writeFile(out + '/manifest.json', JSON.stringify(manifest, null, 2) + '\n');
await cp('src/popup/popup.html', out + '/popup.html');
await cp('src/popup/popup.css', out + '/popup.css');
await cp('src/images', out + '/images', { recursive: true });
