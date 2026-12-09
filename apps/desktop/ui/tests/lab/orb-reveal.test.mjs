/* An orb fitted while its pane is content-visibility:hidden is drawn in the first frame that paints the pane (the shell's landing
   pass, flushParked), not after it. Main-thread orbs, the real shell.   node --test tests/lab/orb-reveal.test.mjs (builds dist-e2e) */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, normalize } from 'node:path';
import { labRoute, localFonts, typeOf, UI_ROOT } from './serve.mjs';

const require = createRequire(import.meta.url);
const DIST = join(UI_ROOT, 'dist-e2e');
{
  const newest = (dir) => readdirSync(dir, { withFileTypes: true }).reduce((m, d) => Math.max(m, d.isDirectory() ? newest(join(dir, d.name)) : statSync(join(dir, d.name)).mtimeMs), 0);
  const lab = join(DIST, 'lab.html');
  if (!existsSync(lab) || statSync(lab).mtimeMs < Math.max(newest(join(UI_ROOT, 'src')), statSync(join(UI_ROOT, 'lab.html')).mtimeMs)) {
    execFileSync(process.execPath, [join(UI_ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--mode', 'e2e'], { cwd: UI_ROOT, stdio: ['ignore', 'ignore', 'inherit'] });
  }
}
let server, browser, page;
before(async () => {
  server = createServer((req, res) => {
    const r = labRoute(req.url);
    if (r) { res.writeHead(r[0], { 'content-type': r[1] }); res.end(r[2]); return; }
    const f = normalize(join(DIST, decodeURIComponent((req.url || '/').split('?')[0])));
    if (!f.startsWith(DIST) || !existsSync(f) || statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': typeOf(f) });
    res.end(/\.(html|css)$/.test(f) ? localFonts(readFileSync(f, 'utf8')) : readFileSync(f));
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  browser = await require('playwright').chromium.launch();
  page = await (await browser.newContext({ viewport: { width: 1000, height: 700 }, deviceScaleFactor: 1 })).newPage();
  await page.goto('http://127.0.0.1:' + server.address().port + '/lab.html?frame=1&orbs=main&story=v7%2Fbot-chat&state=' + encodeURIComponent('atlas (a thread)') + '&preset=catalog');
  await page.waitForFunction(() => document.documentElement.dataset.labReady === '1', null, { timeout: 60000 });
});
after(async () => { await browser?.close(); server?.close(); });

test('an orb fitted in a hidden pane has ink in the first frame that paints the pane', async () => {
  const tab = (name) => page.locator('[role=tab]', { hasText: name }).first();
  const frames = (n) => page.evaluate((k) => new Promise((ok) => { const f = () => (--k <= 0 ? ok() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
  await tab('Sessions').click(); await frames(10);
  await page.evaluate(() => {
    const o = document.createElement('orb-avatar');
    for (const [k, v] of Object.entries({ shape: 'squircle', color: '#2fd26a', size: '28' })) o.setAttribute(k, v);
    o.style.cssText = 'position:fixed;left:400px;top:300px;width:28px'; o.id = 'probe-orb';
    document.querySelector('.hx-view.ss-view').append(o);
  });
  await frames(10);
  await tab('Bots').click(); await frames(60);                           /* the pane is hidden, the orb out of view */
  const hidden = await page.evaluate(() => { const o = document.getElementById('probe-orb'); return [getComputedStyle(o.closest('.hx-view')).contentVisibility, o._visible]; });
  assert.deepEqual(hidden, ['hidden', false]);
  await page.evaluate(() => { const o = document.getElementById('probe-orb'); o.setAttribute('size', '36'); o.style.width = '36px'; o._resized(36); });   /* the fit its ResizeObserver would make */
  await frames(5);
  /* the click is real input; the page records the canvas at the first frame callback and at layout of the frame that paints the pane */
  await page.evaluate(() => {
    const o = document.getElementById('probe-orb'), seen = (window.__seen = []);
    const ink = () => { const cv = o.shadowRoot.querySelector('canvas'); if (!cv.width) return -1; const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n; };
    new ResizeObserver(() => seen.push(['layout of the showing frame', ink()])).observe(o);
    document.querySelector('[role=tab]:not([aria-selected=true])').addEventListener('click', () => requestAnimationFrame(() => seen.push(['first frame callback', ink()])), { once: true });
  });
  await tab('Sessions').click(); await frames(3);
  const seen = await page.evaluate(() => window.__seen);
  assert.ok(seen.length >= 1, 'the pane showed');
  assert.deepEqual(seen.filter(([, n]) => !(n > 0)), [], 'ink in every look before the first paint: ' + JSON.stringify(seen));
});
