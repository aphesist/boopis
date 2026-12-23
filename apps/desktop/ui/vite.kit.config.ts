import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  define: { __HX_TEST_API__: 'false', __HX_APP_VERSION__: JSON.stringify('kit') },
  resolve: { alias: { '@boopis/ui': fileURLToPath(new URL('./src/components/index.ts', import.meta.url)) } },
  build: {
    target: 'es2022', sourcemap: true, outDir: 'dist-kit', emptyOutDir: true, copyPublicDir: false,
    lib: { entry: fileURLToPath(new URL('./src/components/kit.ts', import.meta.url)), formats: ['es'], fileName: () => 'boopis-ui.js', cssFileName: 'boopis-ui' }
  }
});
