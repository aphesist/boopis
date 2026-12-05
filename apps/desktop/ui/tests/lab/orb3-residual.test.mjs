/* orb3 3.0.2's residual edge shimmer (ORB3_MOTION, src/lab/stories/kit/_bots.ts; upstream, reported to the owner): the vendored build alone,
   one working orb driven at 32 ms from a fixed seed, judged as orb.edges. Report-only (a todo, not in CI): it passes once orb3 is fixed */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { UI_ROOT } from './serve.mjs';

const require = createRequire(import.meta.url);
const STEPS = 3000, STEP = 0.032, WINDOW = 48;
const MOSS = { size: '36', shape: 'squircle', color: '#2fd26a', 'eye-color': '#141416', home: '38 22 -24', 'face-scale': '1.25', reaction: 'work', 'idle-motion': 'lively', mode: 'drift', jelly: '0' };
const PAGE = '<!doctype html><style>:root{background:#141416}</style><script src="/orb.js"></script>';

/* in the page: the shimmer frames (A-B-A while the shape holds, orbs.mjs's `judge`) of one orb driven by hand */
const DRIVE = ([attrs, steps, step]) => {
  let a = 0x9e3779b9;
  Math.random = () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  let T = 0;
  performance.now = () => T * 1000;
  const o = document.createElement('orb-avatar');
  for (const [k, v] of Object.entries(attrs)) o.setAttribute(k, v);
  o.style.cssText = 'position:fixed;left:10px;top:10px;width:36px';
  document.body.append(o);
  o._visible = false;   /* out of the build's own frame loop: only this drive moves it */
  o._resized(36);
  const cv = o.shadowRoot.querySelector('canvas'), g = cv.getContext('2d');
  let p1 = null, p2 = null;
  const out = [];
  for (let k = 0; k < steps; k++) {
    T = k * step;
    o._update(k ? step : 0, T);
    const d = g.getImageData(0, 0, cv.width, cv.height).data;
    if (p1 && p2) {
      let aba = 0, d1 = 0, d2 = 0, sa = 0;
      for (let i = 3; i < d.length; i += 4) { const u = Math.abs(p1[i] - p2[i]), v = Math.abs(d[i] - p2[i]); d1 += u; d2 += v; sa += d[i]; if (u > 24 && v <= 4) aba++; }
      d1 /= 255; d2 /= 255;
      const per = 3.6 * Math.sqrt(Math.max(sa / 255, 1));
      if (aba && !((d1 > 2 && d2 < 0.5 * d1) || d2 > 0.15 * per)) out.push([k, aba]);
    }
    p2 = p1; p1 = d;
  }
  return out;
};

async function shimmer() {
  const orb = readFileSync(join(UI_ROOT, 'vendor', 'orb-avatar.min.js'));
  const server = createServer((req, res) => {
    const js = req.url === '/orb.js';
    res.writeHead(200, { 'content-type': js ? 'text/javascript' : 'text/html' });
    res.end(js ? orb : PAGE);
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const browser = await require('playwright').chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 200, height: 200 }, deviceScaleFactor: 1 });
    await page.goto('http://127.0.0.1:' + server.address().port + '/');
    await page.waitForFunction(() => customElements.get('orb-avatar'));
    return await page.evaluate(DRIVE, [MOSS, STEPS, STEP]);
  } finally { await browser.close(); server.close(); }
}

const frames = await shimmer();
const windows = new Set(frames.map(([k]) => Math.floor(k / WINDOW))).size;
console.log(`orb3 residual: ${frames.length} shimmer frames in ${STEPS} (${windows} of ${Math.floor(STEPS / WINDOW)} windows of ${WINDOW}): ${frames.map(([k, n]) => k + ':' + n + 'px').join(' ')}`);

test('a working orb draws no edge shimmer (ORBS G6)', { todo: 'orb3 3.0.2 residual, an upstream fix (ORB3_MOTION): when this passes, drop ORB3_MOTION and the todo' }, () => {
  assert.deepEqual(frames, []);
});
