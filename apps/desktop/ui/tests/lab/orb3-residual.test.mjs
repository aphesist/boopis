/* orb.edges on known frames (tests/lab/orb-edges.mjs): orb3 3.0.2's own orbs, driven at 32 ms from a fixed seed in a bare page, and
   fixtures: every guard fails its fixture with it and passes it without it.   node --test tests/lab/orb3-residual.test.mjs */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { UI_ROOT } from './serve.mjs';
import { frameStats, judge, LIMITS } from './orb-edges.mjs';

const require = createRequire(import.meta.url);
const STEPS = 3000, STEP = 0.032, FRAMES = 48;
const BOT = { size: '36', color: '#2fd26a', 'eye-color': '#141416', home: '38 22 -24', 'face-scale': '1.25', reaction: 'idle', 'idle-motion': 'lively', mode: 'drift', jelly: '0' };
/* the flat-faced and creased bodies, whose outline reverses (squircle is the rail's moss, the one CI caught) */
const SHAPES = ['squircle', 'hexagon', 'triangle', 'star', 'ghost', 'soft', 'clover', 'flower'];
const PAGE = '<!doctype html><style>:root{background:#141416}</style><script src="/orb.js"></script>';

/* in the page: each step's numbers for one orb driven by hand, its clock pinned to the drive */
const DRIVE = ([attrs, steps, step, stats, lim]) => {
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
    out.push({ k, ...frameStats(d, p1, p2, w, h, {}, lim), rest: 0, x: 0, y: 0, w });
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
      out[shape] = await page.evaluate(DRIVE, [{ ...BOT, shape }, STEPS, STEP, String(frameStats), LIMITS]);
      await page.close();
    }
    return out;
  } finally { await browser.close(); server.close(); }
}

/** orb.edges findings over every window of FRAMES frames (sliding by `by`), as lab:orbs reads a state */
function verdicts(stats, off = {}, by = FRAMES) {
  const out = [];
  for (let s = 0; s + FRAMES <= stats.length; s += by) out.push(...judge([{ j: 0, el: 'orb' }], stats.slice(s, s + FRAMES).map((x) => [x]), off, LIMITS));
  return out.filter((f) => f.check === 'orb.edges');
}
/** frameStats over a list of RGBA frames of a square canvas */
function statsOf(frames, off = {}, xs = null) {
  return frames.map((d, k) => { const w = Math.round(Math.sqrt(d.length / 4)); return { ...frameStats(d, frames[k - 1] ?? null, frames[k - 2] ?? null, w, w, off, LIMITS), rest: 0, x: xs ? xs[k] : 0, y: 0, w }; });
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
for (const [shape, s] of Object.entries(runs)) {
  const aba = s.filter((x) => x.aba), v = verdicts(s, {}, 8);
  console.log(`${shape}: ${aba.length} A-B-A frames, ${aba.filter((x) => x.coh).length} coherent reversals, ${s.reduce((n, x) => n + x.iso, 0)} lone px; ${v.length} of ${Math.floor((s.length - FRAMES) / 8) + 1} windows flagged`);
}

test('the rail\'s moss: the five pops of the reproduction, the spring landing at 915 among them, are coherent reversals', () => {
  for (const k of [342, 915, 1791, 2155, 2589]) assert.ok(runs.squircle[k].coh, 'frame ' + k + ' ' + JSON.stringify(runs.squircle[k].g));
});
test('the fixture itself: a moving slab with one coherent 3 px flip on its top row passes', () => {
  assert.deepEqual(run(flip(slabs(), 20, [[30, 19], [31, 19], [32, 19]])), []);
});

/* each guard: its fixture fails with every guard on and passes with only that one off, so no guard is idle */
const big = Math.floor(LIMITS.size * 3.6 * Math.sqrt(slab(20).reduce((n, v, i) => (i % 4 === 3 ? n + v : n), 0) / 255)) + 1;
const GUARDS = {
  moving: () => flip(slabs(0), 20, [[30, 19], [31, 19], [32, 19]]),                       /* a one-way run on a still orb */
  mixed: () => flip(slabs(), 20, [[30, 19, 1], [31, 19, -1], [32, 19, 1], [33, 19, -1]]),  /* both ways, no pixel lone */
  run: () => flip(slabs(), 20, [[14, 19], [15, 19], [30, 19], [31, 19], [46, 19], [47, 19]]),  /* pairs spread along one edge */
  size: () => flip(slabs(), 20, Array.from({ length: big }, (_, i) => [8 + i, 19])),       /* one run past the size limit */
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
test('guard "recur": a run crawling 2 px at a time fails', () => {
  const f = slabs();
  [30, 32, 34, 36].forEach((x, i) => flip(f, 6 + 10 * i, [[x, 19], [x + 1, 19]]));
  assert.match(run(f)[0]?.msg ?? '', /shimmer/);
  assert.deepEqual(run(f, { recur: true }), []);
});
test(`guard "recur": ${LIMITS.recur + 1} runs at ${LIMITS.recur + 1} spots in one window fail`, () => {
  const f = slabs();
  Array.from({ length: LIMITS.recur + 1 }, (_, i) => 8 + 5 * i).forEach((x, i) => flip(f, 3 + 5 * i, [[x, 19], [x + 1, 19]]));
  assert.match(run(f)[0]?.msg ?? '', /shimmer/);
  assert.deepEqual(run(f, { recur: true }), []);
});

/* what no guard may let through, whatever d1 and d2 do: nothing excuses an A-B-A frame but the coherent reversal */
function square(extra = () => {}) { return Array.from({ length: FRAMES }, (_, k) => { const d = new Uint8ClampedArray(W * W * 4); for (let y = 4; y < 34; y++) { for (let x = 10; x < 40; x++) d[at(x, y)] = 255; d[at(9, y)] = 128; } extra(d, k); return d; }); }
const SHIMMER = {
  'a still slab, 6 top pixels +120 eleven times (the A-B-A pixels alone make d1 > 2)': () => { const f = slabs(0); for (let k = 4; k < FRAMES; k += 4) flip(f, k, [30, 31, 32, 33, 34, 35].map((x) => [x, 19, 2])); return f; },
  'a still slab, 360 pixels both ways every other frame': () => { const f = slabs(0); for (let k = 2; k < FRAMES; k += 2) for (let x = 8; x < 56; x++) for (const y of [19, 21, 23, 25, 27, 29, 31]) f[k][at(x, y)] += (x + y) % 2 ? 60 : -60; return f; },
  'a fast slab (1 px a frame) with pairs both ways': () => { const f = slabs(1); for (let k = 2; k < FRAMES; k += 2) flip(f, k, [[20, 19], [21, 19], [40, 19, -1], [41, 19, -1]]); return f; },
  'review B with 8 px': () => { const f = square(); for (const y of [5, 6, 15, 16, 25, 26, 30, 31]) f[20][at(9, y)] = 200; return f; },
  'review B to 255': () => { const f = square(); for (const y of [5, 6, 15, 16, 25, 26]) f[20][at(9, y)] = 255; return f; },
  'review C to 255, 11 times': () => square((d, k) => { if (k >= 4 && k % 4 === 0) for (const y of [12, 13, 14, 15, 16, 17]) d[at(9, y)] = 255; }),
  'review D: three face pixels on a still square, one settles 8 off': () => { const f = square((d, k) => { if (k >= 21) d[at(9, 14)] = 136; }); for (const y of [12, 13, 14]) f[20][at(9, y)] = 200; return f; },
  'a still body, a sliding blob beside it (an emote), the outline flipping at 4 spots': () => { const f = slabs(0).map((d, k) => { for (let y = 50; y < 60; y++) for (let x = 0; x < W; x++) d[at(x, y)] = Math.round(255 * Math.max(0, Math.min(1, Math.min(x + 1, 10 + k) - Math.max(x, 2 + k)))); return d; }); [10, 20, 30, 40].forEach((x, i) => flip(f, 6 + 10 * i, [[x, 19], [x + 1, 19], [x + 2, 19]])); return f; },
  'a still body, a glyph fading in beside it, the outline flipping at 4 spots': () => { const f = slabs(0).map((d, k) => { for (let y = 50; y < 56; y++) for (let x = 50; x < 56; x++) d[at(x, y)] = Math.min(255, 10 * k); return d; }); [10, 20, 30, 40].forEach((x, i) => flip(f, 6 + 10 * i, [[x, 19], [x + 1, 19], [x + 2, 19]])); return f; },
  'a still slab whose flicker brings its own soft fringe (26 px below dip by 12)': () => { const f = slabs(0); [16, 24, 32, 40].forEach((x, i) => { const k = 6 + 10 * i; flip(f, k, [[x, 19], [x + 1, 19], [x + 2, 19]]); for (let j = -13; j < 13; j++) f[k][at(x + 1 + j, 20)] -= 12; }); return f; },
  'a near-transparent flash off the body: 0, 200, 2': () => { const f = slabs(); for (const x of [30, 31, 32]) { f[20][at(x, 16)] = 200; f[21][at(x, 16)] = 2; f[22][at(x, 16)] = 2; } return f; },
  'a speckle on a moving orb': () => { const f = slabs(); for (const [x, y] of [[3, 3], [30, 8], [8, 53], [55, 55]]) f[20][at(x, y)] = 200; return f; }
};
for (const [name, make] of Object.entries(SHIMMER)) {
  test(`fails: ${name}`, () => {
    const v = run(make());
    assert.equal(v.length, 1, JSON.stringify(v));
    assert.match(v[0].msg, /shimmer|lone/);
  });
}
test('a jump fails: the canvas placed 1 px off every other frame', () => {
  assert.match(run(slabs(), {}, Array.from({ length: FRAMES }, (_, k) => k % 2))[0]?.msg ?? '', /jumped/);
});
test('a refit fails: the canvas 1 px larger every other frame', () => {
  const f = Array.from({ length: FRAMES }, (_, k) => disc(20 + 0.05 * k, 20, 10, k % 2 ? W + 1 : W));
  assert.match(run(f)[0]?.msg ?? '', /refit/);
});
test('a 1 px jitter of the whole orb fails: out on one side, in on the other', () => {
  assert.match(run(Array.from({ length: FRAMES }, (_, k) => disc(k === 20 ? 21 : 20, 20, 10)))[0]?.msg ?? '', /shimmer/);
});
