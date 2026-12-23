import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function copyExtensionStatic() {
  return {
    name: 'copy-extension-static',
    closeBundle() {
      const dist = path.resolve(__dirname, 'dist');
      fs.mkdirSync(path.join(dist, 'content'), { recursive: true });
      fs.mkdirSync(path.join(dist, 'icons'), { recursive: true });
      fs.copyFileSync(path.resolve(__dirname, 'manifest.json'), path.join(dist, 'manifest.json'));
      const contentDir = path.resolve(__dirname, 'src/content');
      for (const file of fs.readdirSync(contentDir)) {
        fs.copyFileSync(path.join(contentDir, file), path.join(dist, 'content', file));
      }
      const iconsDir = path.resolve(__dirname, 'icons');
      for (const file of fs.readdirSync(iconsDir)) {
        fs.copyFileSync(path.join(iconsDir, file), path.join(dist, 'icons', file));
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), copyExtensionStatic()],
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        popup: path.resolve(__dirname, 'popup.html'),
        options: path.resolve(__dirname, 'options.html'),
        background: path.resolve(__dirname, 'src/background/background.js'),
      },
      output: {
        entryFileNames: chunk => (chunk.name === 'background' ? 'background.js' : 'assets/[name]-[hash].js'),
      },
    },
  },
});
