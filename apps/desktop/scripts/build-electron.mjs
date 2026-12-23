import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const outDir = path.join(root, 'dist-electron');

fs.mkdirSync(outDir, { recursive: true });

await build({
  entryPoints: [path.join(root, 'electron/main.mjs')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  external: ['electron'],
  outfile: path.join(outDir, 'main.mjs'),
});

fs.copyFileSync(path.join(root, 'electron/preload.cjs'), path.join(outDir, 'preload.cjs'));
fs.copyFileSync(path.join(root, 'build/icon.png'), path.join(outDir, 'icon.png'));
console.log('Built Electron main & preload into dist-electron/');
