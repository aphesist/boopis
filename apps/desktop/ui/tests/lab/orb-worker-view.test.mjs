/* The orb worker (`?orbs=worker`) must draw a still orb fitted out of view or behind a hidden pane. Blank on 4cee1185.
   node --test tests/lab/orb-worker-view.test.mjs (builds dist-e2e) */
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
let server, browser, ctx, page, origin;
const errors = [];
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
  origin = 'http://127.0.0.1:' + server.address().port;
  browser = await require('playwright').chromium.launch();
  ctx = await browser.newContext({ viewport: { width: 600, height: 400 }, deviceScaleFactor: 1 });
});
/* a new page for each test: the first error in the worker would otherwise hide the next one */
async function fresh() {
  await page?.close();
  errors.length = 0;
  page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));   /* the worker's uncaught errors come here */
  await page.goto(origin + '/lab.html?frame=1&orbs=worker&story=kit%2Frail&state=typical&preset=catalog');
  await page.waitForFunction(() => document.documentElement.dataset.labReady === '1', null, { timeout: 60000 });
  /* a white panel over the page, 200 px square, the orbs' stage */
  await page.evaluate(() => {
    const d = document.createElement('div');
    d.id = 'stage'; d.style.cssText = 'position:fixed;left:20px;top:20px;width:200px;height:200px;overflow:auto;background:#fff;z-index:99999';
    document.body.append(d);
  });
}
after(async () => { await browser?.close(); server?.close(); });

const frames = (n) => page.evaluate((k) => new Promise((ok) => { const f = () => (--k <= 0 ? ok() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
/* how many pixels of the stage are not white */
async function ink() {
  const b64 = (await page.screenshot({ clip: { x: 20, y: 20, width: 200, height: 200 } })).toString('base64');
  return page.evaluate(async (s) => {
    const im = await createImageBitmap(await (await fetch('data:image/png;base64,' + s)).blob());
    const c = new OffscreenCanvas(im.width, im.height).getContext('2d'); c.drawImage(im, 0, 0);
    const d = c.getImageData(0, 0, im.width, im.height).data; let n = 0;
    for (let i = 0; i < d.length; i += 4) if (Math.min(d[i], d[i + 1], d[i + 2]) < 200) n++;
    return n;
  }, b64);
}
const make = async (html) => { await fresh(); return page.evaluate((h) => { const s = document.getElementById('stage'); s.innerHTML = h; s.scrollTop = 0; }, html); };
const ORB = (w) => `<orb-avatar static size="64" shape="circle" color="#d02020" eye-color="#101010" style="display:block;width:${w}px;height:${w}px"></orb-avatar>`;

test('the orbs are drawn by the worker', async () => {
  await make(ORB(64)); await frames(10);
  /* a canvas whose control went to the worker refuses a context on the page */
  assert.match(await page.evaluate(() => { try { document.querySelector('#stage orb-avatar').shadowRoot.querySelector('canvas').getContext('2d'); return 'main'; } catch (e) { return String(e); } }), /transferred its control to offscreen/);
  assert.ok(await ink() > 200, 'a still orb in view is drawn');
});

test('a still orb fitted out of view is drawn when it scrolls in', async () => {
  await make(`<div style="height:900px"></div>${ORB(64)}`);
  await page.evaluate(() => { document.getElementById('stage').scrollTop = 0; });
  await frames(30);                                                      /* its observer has said "out of view" */
  await page.evaluate(() => { document.querySelector('#stage orb-avatar').style.width = '48px'; });
  await frames(30);                                                      /* the fit, out of view */
  await page.evaluate(() => { document.getElementById('stage').scrollTop = 900; });
  await frames(30);
  assert.ok(await ink() > 200, 'drawn on its first visible frames');
  assert.deepEqual(errors, [], 'no error in the orb worker');
});

for (const [name, hide, show] of [
  ['display:none', 'display:none', 'display:block'],
  ['content-visibility:hidden', 'content-visibility:hidden;display:block', 'content-visibility:visible;display:block']
]) {
  test(`a still orb fitted behind ${name} is not blank once shown`, async () => {
    await make(`<div id="pane" style="${hide};height:100px">${ORB(64)}</div>`);
    await frames(30);
    /* shown and resized in one step: the fit runs while orb2's observer still says "out of view" */
    await page.evaluate((s) => { const o = document.querySelector('#pane orb-avatar'); o.style.width = o.style.height = '48px'; document.getElementById('pane').style.cssText = s + ';height:100px'; }, show);
    await frames(30);
    assert.ok(await ink() > 200, 'drawn after it is shown');
    assert.deepEqual(errors, [], 'no error in the orb worker');
  });
}
