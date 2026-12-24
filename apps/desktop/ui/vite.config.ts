import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import type { Plugin } from 'vite';
import { labMiddleware } from './tests/lab/serve.mjs';

const appVersion = (JSON.parse(readFileSync(new URL('../src-tauri/tauri.conf.json', import.meta.url), 'utf8')) as { version: string }).version;
const lab = (): Plugin => ({ name: 'hx-lab-routes', apply: 'serve', configureServer(server) { server.middlewares.use(labMiddleware); } });

export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [lab()],
  resolve: { alias: { '@boopis/ui': fileURLToPath(new URL('./src/components/index.ts', import.meta.url)) } },
  build: {
    target: 'es2022', sourcemap: mode === 'e2e', outDir: mode === 'e2e' ? 'dist-e2e' : 'dist',
    rollupOptions: { input: mode === 'e2e' ? { index: resolve(import.meta.dirname, 'index.html'), lab: resolve(import.meta.dirname, 'lab.html') } : { index: resolve(import.meta.dirname, 'index.html') } }
  },
  define: { __HX_TEST_API__: JSON.stringify(mode === 'e2e'), __HX_APP_VERSION__: JSON.stringify(appVersion) },
  server: { port: 5173, strictPort: true, fs: { allow: ['.', '../../shared/data', '../../../crates/hx-proto'] } }
}));
