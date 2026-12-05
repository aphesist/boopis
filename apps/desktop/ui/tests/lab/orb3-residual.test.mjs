/* orb.edges on known frames (tests/lab/orb-edges.mjs): orb3 3.0.2's own working orbs, driven at 32 ms from a fixed seed in a bare page,
   pass (their pops are coherent outline reversals); a speckle, a 1 px jitter and a refit fail.   node --test tests/lab/orb3-residual.test.mjs */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { UI_ROOT } from './serve.mjs';
import { abaFrame, judge, statOf } from './orb-edges.mjs';

const require = createRequire(import.meta.url);
const STEPS = 3000, STEP = 0.032, FRAMES = 48;
const BOT = { size: '36', color: '#2fd26a', 'eye-color': '#141416', home: '38 22 -24', 'face-scale': '1.25', reaction: 'work', 'idle-motion': 'lively', mode: 'drift', jelly: '0' };
/* the flat-faced and creased bodies, whose outline reverses (squircle is the rail's moss, the one CI caught) */
const SHAPES = ['squircle', 'hexagon', 'triangle', 'star'];
const PAGE = '<!doctype html><style>:root{background:#141416}</style><script src="/orb.js"></script>';

/* in the page: each step's numbers for one orb driven by hand, its clock pinned to the drive */
const DRIVE = ([attrs, steps, step, aba]) => {
  const abaFrame = new Function('return ' + aba)();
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
  const cv = o.shadowRoot.querySelector('canvas'), g = cv.getContext('2d'), w = cv.width, h = cv.height;
  let p1 = null, p2 = null;
  const out = [];
  for (let k = 0; k < steps; k++) {
    T = k * step;
    o._update(k ? step : 0, T);
    const d = g.getImageData(0, 0, w, h).data;
    let ch = 0, d1 = 0, d2 = 0, sa = 0, e = { aba: 0, iso: 0, coh: false };
    for (let i = 3; i < d.length; i += 4) sa += d[i];
    if (p1) for (let i = 0; i < d.length; i += 4) { if (d[i] !== p1[i] || d[i + 1] !== p1[i + 1] || d[i + 2] !== p1[i + 2] || d[i + 3] !== p1[i + 3]) ch++; if (p2) { d1 += Math.abs(p1[i + 3] - p2[i + 3]); d2 += Math.abs(d[i + 3] - p2[i + 3]); } }
    if (p1 && p2) e = abaFrame(p2, p1, d, w, h);
    out.push({ k, ch, ...e, d1: d1 / 255, d2: d2 / 255, a: sa / 255, rest: 0, x: 0, y: 0, w });
    p2 = p1; p1 = d;
  }
  o.remove();
  return out;
};

async function drive() {
  const orb = readFileSync(join(UI_ROOT, 'vendor', 'orb-avatar.min.js'));
  const server = createServer((req, res) => { const js = req.url === '/orb.js'; res.writeHead(200, { 'content-type': js ? 'text/javascript' : 'text/html' }); res.end(js ? orb : PAGE); });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const browser = await require('playwright').chromium.launch();
  try {
    const out = {};
    for (const shape of SHAPES) {
      const page = await browser.newPage({ viewport: { width: 200, height: 200 }, deviceScaleFactor: 1 });
      await page.goto('http://127.0.0.1:' + server.address().port + '/');
      await page.waitForFunction(() => customElements.get('orb-avatar'));
      out[shape] = await page.evaluate(DRIVE, [{ ...BOT, shape }, STEPS, STEP, String(abaFrame)]);
      await page.close();
    }
    return out;
  } finally { await browser.close(); server.close(); }
}
/** orb.edges over every window of FRAMES frames, as lab:orbs reads a state */
const verdicts = (stats) => { const out = []; for (let s = 0; s + FRAMES <= stats.length; s += FRAMES) out.push(...judge([{ j: 0, el: 'orb' }], stats.slice(s, s + FRAMES).map((x) => [x]))); return out.filter((f) => f.check === 'orb.edges'); };

/* synthetic frames: an antialiased disc on a W px canvas, centre (cx, cy), radius r */
const W = 40;
function disc(cx, cy, r, w = W) {
  const d = new Uint8ClampedArray(w * w * 4);
  for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) { const c = Math.max(0, Math.min(1, r - Math.hypot(x + 0.5 - cx, y + 0.5 - cy) + 0.5)); d[(y * w + x) * 4 + 3] = Math.round(c * 255); }
  return d;
}
function statsOf(frames) {
  const out = []; let p1 = null, p2 = null;
  for (const f of frames) { const w = Math.round(Math.sqrt(f.length / 4)); out.push(statOf(f, w, w, [p1, p2])); p2 = p1; p1 = f; }
  return out;
}
/* a disc creeping right at 0.005 px a frame: smooth motion, no A-B-A */
const creep = (k, w) => disc(14 + 0.005 * k, 20, 10, w);

const runs = await drive();
for (const [shape, s] of Object.entries(runs)) {
  const coh = s.filter((x) => x.coh).map((x) => x.k + ':' + x.aba + 'px');
  console.log(`${shape}: ${coh.length} coherent reversals (${coh.join(' ')}), ${s.reduce((n, x) => n + x.iso, 0)} lone px`);
}

test('orb3 3.0.2: a working orb\'s outline reversals are motion, never shimmer, on every flat-faced body', () => {
  for (const [shape, s] of Object.entries(runs)) assert.deepEqual(verdicts(s), [], shape);
});
test('the rail\'s moss: the five pops of the reproduction, the spring landing at 915 among them, are coherent reversals', () => {
  for (const k of [342, 915, 1791, 2155, 2589]) assert.ok(runs.squircle[k].coh, 'frame ' + k);
});
test('a speckle on a moving orb fails: scattered pixels flipped for a frame', () => {
  const frames = Array.from({ length: FRAMES }, (_, k) => creep(k));
  for (const [x, y] of [[3, 3], [30, 8], [8, 33], [35, 35]]) frames[20][(y * W + x) * 4 + 3] = 200;
  const v = verdicts(statsOf(frames));
  assert.equal(v.length, 1);
  assert.match(v[0].msg, /lone flipping px/);
});
test('a speckle along one edge, some pixels out and some in, fails as shimmer', () => {
  const frames = Array.from({ length: FRAMES }, (_, k) => creep(k));
  const f = frames[20], edge = [];
  for (let i = 3; i < f.length; i += 4) if (f[i] > 70 && f[i] < 185) edge.push(i);
  edge.slice(0, 6).forEach((i, n) => { f[i] += n % 2 ? -60 : 60; });   /* six partly covered pixels, alternately out and in */
  const v = verdicts(statsOf(frames));
  assert.equal(v.length, 1);
  assert.match(v[0].msg, /shimmer/);
});
test('a 1 px jitter fails: the canvas placed 1 px off every other frame', () => {
  const stats = statsOf(Array.from({ length: FRAMES }, (_, k) => creep(k))).map((x, k) => ({ ...x, x: k % 2 }));
  const v = verdicts(stats);
  assert.equal(v.length, 1);
  assert.match(v[0].msg, /jumped/);
});
test('a 1 px jitter drawn in the canvas is never a coherent reversal: out on one side, in on the other', () => {
  /* its verdict is the older "went out and came back as a whole" motion, which this rule leaves as it was */
  const stats = statsOf(Array.from({ length: FRAMES }, (_, k) => (k === 20 ? disc(15.2, 20, 10) : disc(14.2, 20, 10))));
  assert.ok(stats[21].aba > 0);
  assert.equal(stats[21].coh, false);
});
test('a refit fails: the canvas 1 px larger every other frame', () => {
  const frames = Array.from({ length: FRAMES }, (_, k) => creep(k, k % 2 ? W + 1 : W));
  const v = verdicts(statsOf(frames));
  assert.equal(v.length, 1);
  assert.match(v[0].msg, /refit/);
});
