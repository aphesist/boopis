/* bots/group "a mention hovered" at 1440: the room keeps its place and the mention's card stays on its mention through the lab's own walk
   of windows (390, 1200, 1440), at full speed and at CPU throttle 4x and 6x (the CI runner's).   node --test tests/lab/mention-place.test.mjs (builds dist-e2e) */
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
const WALK = [390, 1200, 1440];
let server, browser;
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
});
after(async () => { await browser?.close(); server?.close(); });

/** the room's place and the card's, once the story is drawn and again after the page has been idle */
async function run(rate) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate });
  await page.goto('http://127.0.0.1:' + server.address().port + '/lab.html?frame=1&story=bots%2Fgroup&state=' + encodeURIComponent('a mention hovered') + '&preset=bone');
  await page.waitForFunction(() => document.documentElement.dataset.labReady === '1', null, { timeout: 120000 });
  const look = () => page.evaluate(() => {
    const sc = document.querySelector('.bt-group .bt-scroll');
    const m = document.querySelector('#hx-view-bots .k7-bubble .k7-mention'), pop = document.querySelector('.k7-pop');
    const rect = (e) => { const r = e?.getBoundingClientRect(); return r ? { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left) } : null; };
    return { top: sc.scrollTop, mention: rect(m), pop: rect(pop), vh: innerHeight };
  });
  const first = await look();
  /* the lab's own walk: a preset, then the windows 390, 1200 and 1440; each step waits for its size and two frames, not for a time */
  const frames = (n) => page.evaluate((k) => new Promise((ok) => { const f = () => (--k <= 0 ? ok() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
  await page.evaluate((p) => window.__lab.preset(p), 'bone');
  await frames(2);
  for (const w of WALK) {
    const h = w <= 390 ? 844 : 900;
    await page.setViewportSize({ width: w, height: h });
    await page.waitForFunction(([x, y]) => innerWidth === x && innerHeight === y && document.querySelector('.bt-group .bt-scroll').clientWidth > 0, [w, h], { timeout: 120000 });
    await frames(2);
  }
  /* the card is settled when its rect holds over a run of frames */
  await page.waitForFunction(() => new Promise((ok) => {
    const key = () => { const r = document.querySelector('.k7-pop')?.getBoundingClientRect(); return r ? [r.top, r.left, r.height].join() : ''; };
    let last = key(), same = 0;
    const f = () => { const k = key(); same = k && k === last ? same + 1 : 0; last = k; if (same >= 8) ok(true); else requestAnimationFrame(f); };
    requestAnimationFrame(f);
  }), null, { timeout: 120000 });
  const later = await look();
  await ctx.close();
  return { first, later };
}
for (const rate of [1, 4, 6]) {
  test('a mention hovered: the room keeps its top and the card stays on its mention at CPU x' + rate, async () => {
    const { first, later } = await run(rate);
    for (const s of [first, later]) {
      assert.ok(s.pop, 'the mention card is open');
      assert.ok(s.top < 5, 'the room is at its top, not scrolled: ' + JSON.stringify(s));
      assert.ok(s.mention && s.mention.top >= 0 && s.mention.top < s.vh, 'the mention is in view: ' + JSON.stringify(s));
      assert.ok(Math.abs(s.pop.top - s.mention.bottom) < 24 || Math.abs(s.pop.bottom - s.mention.top) < 24, 'the card is on its mention: ' + JSON.stringify(s));
    }
  });
}
