import { serve } from './serve.mjs'; import { createRequire } from 'node:module';
const require = createRequire(new URL('../../../../../apps/desktop/ui/package.json', import.meta.url).pathname); const { chromium } = require('playwright');
const { s, base } = await serve(process.argv[2], new URL('.', import.meta.url).pathname);
const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 700, height: 760 }, deviceScaleFactor: 2 }); const p = await ctx.newPage();
p.on('pageerror', (e) => console.log('err', e.message));
await p.goto(base + '/slide.html' + (process.argv[3] ?? '')); await p.waitForFunction(() => window.ready, null, { timeout: 30000 });
console.log(await p.title()); await p.screenshot({ path: 'slide-cr' + (process.argv[3] ? '-m' : '') + '.png' }); await b.close(); s.close();
