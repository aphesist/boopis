/* orb.edges on known frames (tests/lab/orb-edges.mjs): orb3 3.0.2's own working orbs, driven at 32 ms from a fixed seed in a bare page,
   pass; every guard of the coherent reversal has a fixture that fails with it and passes without it.   node --test tests/lab/orb3-residual.test.mjs */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { UI_ROOT } from './serve.mjs';
import { frameStats, judge } from './orb-edges.mjs';

const require = createRequire(import.meta.url);
const STEPS = 3000, STEP = 0.032, FRAMES = 48;
const BOT = { size: '36', color: '#2fd26a', 'eye-color': '#141416', home: '38 22 -24', 'face-scale': '1.25', reaction: 'work', 'idle-motion': 'lively', mode: 'drift', jelly: '0' };
/* the flat-faced and creased bodies, whose outline reverses (squircle is the rail's moss, the one CI caught) */
const SHAPES = ['squircle', 'hexagon', 'triangle', 'star', 'ghost', 'soft', 'clover', 'flower'];
const PAGE = '<!doctype html><style>:root{background:#141416}</style><script src="/orb.js"></script>';

/* in the page: each step's numbers for one orb driven by hand, its clock pinned to the drive */
const DRIVE = ([attrs, steps, step, stats]) => {
  const frameStats = new Function('return ' + stats)();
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
    out.push({ k, ...frameStats(d, p1, p2, w, h), rest: 0, x: 0, y: 0, w });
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
      out[shape] = await page.evaluate(DRIVE, [{ ...BOT, shape }, STEPS, STEP, String(frameStats)]);
      await page.close();
    }
    return out;
  } finally { await browser.close(); server.close(); }
}

/** orb.edges findings over every window of FRAMES frames (sliding by `by`), as lab:orbs reads a state */
function verdicts(stats, off = {}, by = FRAMES) {
  const out = [];
  for (let s = 0; s + FRAMES <= stats.length; s += by) out.push(...judge([{ j: 0, el: 'orb' }], stats.slice(s, s + FRAMES).map((x) => [x]), off));
  return out.filter((f) => f.check === 'orb.edges');
}
/** frameStats over a list of RGBA frames of a square canvas */
function statsOf(frames, off = {}, xs = null) {
  return frames.map((d, k) => { const w = Math.round(Math.sqrt(d.length / 4)); return { ...frameStats(d, frames[k - 1] ?? null, frames[k - 2] ?? null, w, w, off), rest: 0, x: xs ? xs[k] : 0, y: 0, w }; });
}
/** a fixture's verdict, with a guard switched off in frameStats and judge alike */
const run = (frames, off = {}, xs = null) => verdicts(statsOf(frames, off, xs), off);

/* synthetic frames, on a W px canvas. A slab: a flat bar whose top row is half covered (alpha 128) along its whole length, moving right
   by `v` px a frame, so its two ends move every frame and its top row holds still: a flip on the top row is A-B-A while the shape moves */
const W = 64;
const at = (x, y) => (y * W + x) * 4 + 3;
function slab(k, v = 0.05) {
  const d = new Uint8ClampedArray(W * W * 4), x0 = 6 + v * k, x1 = 58 + v * k;
  for (let y = 19; y <= 40; y++) for (let x = 0; x < W; x++) {
    const cov = Math.max(0, Math.min(1, Math.min(x + 1, x1) - Math.max(x, x0)));
    d[at(x, y)] = Math.round(cov * (y === 19 ? 128 : 255));
  }
  return d;
}
const slabs = (v = 0.05) => Array.from({ length: FRAMES }, (_, k) => slab(k, v));
/** flips the given pixels of frame k by 60 (or -60) for that one frame */
const flip = (frames, k, pts) => { for (const [x, y, s = 1] of pts) frames[k][at(x, y)] += s * 60; return frames; };
function disc(cx, cy, r, w = W) {
  const d = new Uint8ClampedArray(w * w * 4);
  for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) { const c = Math.max(0, Math.min(1, r - Math.hypot(x + 0.5 - cx, y + 0.5 - cy) + 0.5)); d[(y * w + x) * 4 + 3] = Math.round(c * 255); }
  return d;
}

const runs = await drive();
for (const [shape, s] of Object.entries(runs)) console.log(`${shape}: ${s.filter((x) => x.coh).length} coherent reversals, ${s.reduce((n, x) => n + x.iso, 0)} lone px`);

test('orb3 3.0.2: a working orb\'s outline reversals are motion on every flat-faced body (every 48-frame window, sliding by 4)', () => {
  for (const [shape, s] of Object.entries(runs)) assert.deepEqual(verdicts(s, {}, 4), [], shape);
});
test('the rail\'s moss: the five pops of the reproduction, the spring landing at 915 among them, are coherent reversals', () => {
  for (const k of [342, 915, 1791, 2155, 2589]) assert.ok(runs.squircle[k].coh, 'frame ' + k);
});
test('the fixture itself: a moving slab with a coherent 3 px flip on its top row is motion', () => {
  assert.deepEqual(run(flip(slabs(), 20, [[30, 19], [31, 19], [32, 19]])), []);
});

/* each guard: its fixture fails with every guard on and passes with that one off, so no guard is idle */
const GUARDS = {
  moving: () => flip(slabs(0), 20, [[30, 19], [31, 19], [32, 19]]),                       /* a one-way run on a still orb */
  mixed: () => flip(slabs(), 20, [[30, 19, 1], [31, 19, -1], [32, 19, 1], [33, 19, -1]]),  /* both ways, no pixel lone */
  run: () => flip(slabs(), 20, [[14, 19], [15, 19], [30, 19], [31, 19], [46, 19], [47, 19]]),  /* pairs spread along one band */
  size: () => flip(slabs(), 20, Array.from({ length: 22 }, (_, i) => [20 + i, 19])),       /* one run longer than 0.15 of the outline */
  edge: () => flip(slabs(), 20, [[30, 25, -1], [31, 25, -1], [30, 26, -1], [31, 26, -1]]),  /* inside the body, not on its outline */
  recur: () => { const f = slabs(); for (let k = 4; k < FRAMES; k += 4) flip(f, k, [[30, 19], [31, 19]]); return f; }   /* one spot, 11 times */
};
for (const [guard, make] of Object.entries(GUARDS)) {
  test(`guard "${guard}": its fixture fails, and passes with only that guard off`, () => {
    const on = run(make());
    assert.equal(on.length, 1, guard + ': ' + JSON.stringify(on));
    assert.match(on[0].msg, /shimmer/);
    assert.deepEqual(run(make(), { [guard]: true }), [], guard + ' off');
  });
}
test('guard "recur" also counts: five coherent reversals at five spots in one window fail', () => {
  const f = slabs();
  [10, 16, 22, 28, 34].forEach((x, i) => flip(f, 6 + 8 * i, [[x, 19], [x + 1, 19]]));
  assert.match(run(f)[0]?.msg ?? '', /shimmer/);
  assert.deepEqual(run(f, { recur: true }), []);
});

/* the review's counterexamples (a still square whose left face is half covered): each fails */
function square(extra = () => {}) { return Array.from({ length: FRAMES }, (_, k) => { const d = new Uint8ClampedArray(W * W * 4); for (let y = 4; y < 34; y++) { for (let x = 10; x < 40; x++) d[at(x, y)] = 255; d[at(9, y)] = 128; } extra(d, k); return d; }); }
test('review D: three face pixels flip on a still square, one settles 8 off', () => {
  const f = square((d, k) => { if (k >= 21) d[at(9, 14)] = 136; });
  for (const y of [12, 13, 14]) f[20][at(9, y)] = 200;
  assert.match(run(f)[0]?.msg ?? '', /shimmer/);
});
test('review B: pairs along a still face, with one pixel elsewhere changed by 1', () => {
  const f = square((d, k) => { if (k === 20) d[at(0, 0)] = 1; });
  for (const y of [5, 6, 15, 16, 25, 26]) f[20][at(9, y)] = 200;
  assert.match(run(f)[0]?.msg ?? '', /shimmer/);
});
test('review C: one 2 px flip 11 times on a still square that breathes by 1', () => {
  const f = square((d, k) => { d[at(0, 0)] = k % 2; if (k >= 4 && k % 4 === 0) { d[at(9, 12)] = 220; d[at(9, 13)] = 220; } });
  assert.match(run(f)[0]?.msg ?? '', /shimmer/);
});

/* what the rule never takes: lone flips, a jump, a refit, a jitter */
test('a speckle on a moving orb fails: scattered pixels flipped for a frame', () => {
  const f = slabs();
  for (const [x, y] of [[3, 3], [30, 8], [8, 53], [55, 55]]) f[20][at(x, y)] = 200;
  assert.match(run(f)[0]?.msg ?? '', /lone flipping px/);
});
test('a jump fails: the canvas placed 1 px off every other frame', () => {
  assert.match(run(slabs(), {}, Array.from({ length: FRAMES }, (_, k) => k % 2))[0]?.msg ?? '', /jumped/);
});
test('a refit fails: the canvas 1 px larger every other frame', () => {
  const f = Array.from({ length: FRAMES }, (_, k) => disc(20 + 0.05 * k, 20, 10, k % 2 ? W + 1 : W));
  assert.match(run(f)[0]?.msg ?? '', /refit/);
});
test('a 1 px jitter drawn in the canvas is never a coherent reversal: out on one side, in on the other', () => {
  /* its verdict is the older "went out and came back as a whole" motion, which this rule leaves as it was */
  const s = statsOf(Array.from({ length: FRAMES }, (_, k) => disc(k === 20 ? 21 : 20, 20, 10)));
  assert.ok(s[21].aba > 0);
  assert.equal(s[21].coh, false);
});
