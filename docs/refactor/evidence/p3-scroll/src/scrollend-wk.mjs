/* L-scroll-5: one re-snap per scroll end, in WebKitGTK (webkit-cpu) and Chromium. Reports whether the engine has `scrollend` (else the 120 ms
   fallback ran) and how many re-snaps (`squircle.stats().snaps`) three smooth scrolls of 600 px of the Settings page cost (a programmatic scrollTop write is its own scroll end each time).
   Run from apps/desktop/ui: node ../../../docs/refactor/evidence/p3-scroll/src/scrollend-wk.mjs */
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, ROOT, serve, V6 } from '../../../../../apps/desktop/ui/tests/lib.mjs';
const HERE = dirname(fileURLToPath(import.meta.url)), TMP = process.env.P3_TMP || '/tmp';
const WKSHOT = join(HERE, '..', '..', '..', 'questions', 'scroll-edge', 'src', 'wkshot.py');
const body = `
const H = window.__hx, sl = (ms) => new Promise((r) => setTimeout(r, ms));
document.querySelector('#hx-btn-settings').click(); await sl(1200); document.querySelector('#hx-set-nav-keys').click(); await sl(1000);
const pg = document.querySelector('#hx-settings-page'), n = () => H.squircle.stats().snaps, out = { hasScrollend: 'onscrollend' in window, runs: [] };
for (let i = 0; i < 3; i++) { const s0 = n(); pg.scrollBy({ top: 600, behavior: 'smooth' }); await sl(1500); out.runs.push(n() - s0); }
return out;`;
const srv = await serve({ '/': join(ROOT, 'dist-e2e'), '/v6/': V6, '/__fonts/': join(ROOT, 'node_modules', '@fontsource') });
const b = await chromium.launch(), p = await (await b.newContext({ viewport: { width: 1800, height: 1125 } })).newPage();
await p.goto(srv.origin + '/index.html'); await p.waitForFunction(() => window.__hx && document.querySelector('#hx-dock .k7-dock__row')); await p.waitForTimeout(800);
console.log('chromium', JSON.stringify(await p.evaluate((s) => (0, eval)('(async () => {' + s + '})()'), body))); await b.close();
writeFileSync(join(TMP, 'sc.js'), body);
await new Promise((done) => {
  const env = { ...process.env, GDK_SCALE: '2', GDK_DPI_SCALE: '1', NO_AT_BRIDGE: '1', WEBKIT_DISABLE_DMABUF_RENDERER: '1' };
  const q = spawn('xvfb-run', ['-a', '-s', '-screen 0 3600x2250x24', '/usr/bin/python3.12', WKSHOT, srv.origin + '/index.html', join(TMP, 'sc.js'), join(TMP, 'sc'), '1800', '1125'], { env, stdio: 'ignore' });
  q.on('close', () => { console.log('webkit-cpu', JSON.stringify(JSON.parse(readFileSync(join(TMP, 'sc.json'), 'utf8')).r)); done(); });
});
await srv.close();
