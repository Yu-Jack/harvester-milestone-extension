import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

// 1. Build Electron main/preload
await import('./build-electron.mjs');

// 2. Start Vite dev server for renderer
const server = await createServer({
  configFile: path.join(root, 'vite.config.js'),
  root,
});
await server.listen();
const devUrl = server.resolvedUrls?.local?.[0] || 'http://localhost:5173';
console.log(`Renderer dev server running at ${devUrl}`);

// 3. Launch Electron pointing to dev server
const electronBin = process.platform === 'win32' ? 'electron.cmd' : 'electron';
const child = spawn(electronBin, ['.'], {
  cwd: root,
  stdio: 'inherit',
  shell: process.platform === 'win32',
  env: {
    ...process.env,
    VITE_DEV_SERVER_URL: devUrl,
  },
});

child.on('exit', async code => {
  await server.close();
  process.exit(code ?? 0);
});
