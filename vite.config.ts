import { resolve } from 'node:path';
import { defineConfig } from 'vite';

const root = import.meta.dirname;
// In sviluppo Vite serve il frontend e inoltra API e WebSocket a `wrangler dev`.
const worker = process.env.WORKER_URL ?? 'http://127.0.0.1:8787';

export default defineConfig({
  build: {
    outDir: 'dist/client',
    emptyOutDir: true,
    target: ['es2020', 'safari14', 'chrome90'],
    rollupOptions: {
      input: {
        guest: resolve(root, 'index.html'),
        screen: resolve(root, 'screen.html'),
        admin: resolve(root, 'admin.html'),
      },
    },
  },
  server: {
    host: true,
    proxy: {
      '/api': { target: worker, changeOrigin: false },
      '/ws': { target: worker, ws: true, changeOrigin: false },
    },
  },
  appType: 'mpa',
});
