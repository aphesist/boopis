/* L-scroll-5: after Settings (scrolled, the Keyboard page), the Store and the dock's asks, every bound shape is unbound and bound
   again; the count that differs is a stale snap. Run from apps/desktop/ui: node ../../../docs/refactor/evidence/p3-scroll/src/sqcheck.mjs DIST_BEFORE */
import { chromium, ROOT, serve, V6 } from '../../../../../apps/desktop/ui/tests/lib.mjs';
import { join } from 'node:path';
const fonts = join(ROOT, 'node_modules', '@fontsource');
const dists = { before: process.argv[2], after: join(ROOT, 'dist-e2e') };
const b = await chromium.launch();
for (const [k, d] of Object.entries(dists)) {
  const srv = await serve({ '/': d, '/v6/': V6, '/__fonts/': fonts });
  const p = await (await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })).newPage();
  await p.goto(srv.origin + '/index.html'); await p.waitForFunction(() => window.__hx && document.querySelector('#hx-dock .k7-dock__row')); await p.waitForTimeout(800);
  const res = await p.evaluate(async () => {
    const sl = (ms) => new Promise((r) => setTimeout(r, ms)), H = window.__hx, tap = (s) => document.querySelector(s).click();
    const snap = () => new Map([...document.querySelectorAll('[data-sq-on]')].map((e, i) => [e, getComputedStyle(e).getPropertyValue('--sq-clip') + '|' + e.style.getPropertyValue('--sq-clip')]));
    const stale = async () => { const a = snap(); const els = [...a.keys()]; for (const e of els) { const m = e.getAttribute('data-sq-mode'); H.squircle.unbind(e); H.squircle.bind(e, { mode: m }); } await sl(600); const b2 = snap(); let n = 0; for (const [e, v] of a) if (b2.has(e) && b2.get(e) !== v) n++; return [a.size, n]; };
    const out = {};
    tap('#hx-btn-settings'); await sl(1200); out.settings = await stale();
    const pg = document.querySelector('#hx-settings-page'); pg.scrollTop = 600; await sl(900); out.settingsScrolled = await stale();
    tap('#hx-set-nav-keys'); await sl(900); document.querySelector('#hx-settings-page').scrollTop = 500; await sl(900); out.keys = await stale();
    document.querySelector('#hx-settings').close(); await sl(600);
    tap('#hx-btn-store'); await sl(1500); document.querySelector('#hx-store .k7-dialog__body').scrollTop = 400; await sl(900); out.store = await stale();
    H.dock().openAsks(); await sl(1200); out.dock = await stale();
    return out;
  });
  console.log(k, JSON.stringify(res)); await srv.close();
}
await b.close();
