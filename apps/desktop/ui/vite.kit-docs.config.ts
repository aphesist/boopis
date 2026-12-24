import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import type { Plugin } from 'vite';

const provenance = (): Plugin => ({
  name: 'kit-docs-provenance', enforce: 'pre',
  transform(code, id) {
    if (!/service-marks[\\/]map\.json$|room-mentions\.json$/.test(id)) return null;
    const o = JSON.parse(code) as Record<string, unknown>;
    delete o['source'];
    if (/map\.json$/.test(id)) { delete o['rule']; for (const m of (o['marks'] as Record<string, unknown>[] | undefined) ?? []) { delete m['origin']; delete m['guidelines']; const c = m['color'] as Record<string, unknown> | undefined; if (c) delete c['why']; } }
    return { code: JSON.stringify(o), map: null };
  }
});

export default defineConfig({
  plugins: [provenance()],
  root: fileURLToPath(new URL('./kit-docs', import.meta.url)),
  base: './',
  define: { __HX_TEST_API__: 'false', __HX_APP_VERSION__: JSON.stringify('kit') },
  resolve: { alias: { '@boopis/ui': fileURLToPath(new URL('./src/components/index.ts', import.meta.url)) } },
  build: {
    target: 'es2022', outDir: fileURLToPath(new URL('./dist-kit-docs/build', import.meta.url)), emptyOutDir: true, copyPublicDir: false,
    assetsInlineLimit: 100_000_000, cssCodeSplit: false, modulePreload: false, sourcemap: false,
    rolldownOptions: { output: { codeSplitting: false } }
  }
});
