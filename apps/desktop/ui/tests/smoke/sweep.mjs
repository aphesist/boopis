/* The kit's sweep (L-chat-1: kit/status-line, running tool rows) draws what the old background-position sweep drew, at 2x on a paused
   clock. Stills match exactly; in motion each sweep is held to a bound derived from the old frame (below), never a fixed number. */
/* The words are plain text with a bright copy swept over them, so the two ways agree where a glyph covers its pixel whole; an edge
   pixel blends twice (a(1-a) of the range at coverage a) and is drawn on the window's sub-pixel, so it is held to the frames' span */
import { createRequire } from 'node:module';
import { check } from './harness.mjs';
import { googleFontsCss } from '../lab/serve.mjs';

const require = createRequire(import.meta.url);
const { PNG } = require('pngjs');
/* the sweep as it was before L-chat-1, put back over the kit's rules, its colour too: a later rule that hides the sweep (L-chat-6) then
   differs. No !important on background-position: it would outrank the animation */
const OLD = `.k7-shimmer { display: inline !important; position: static !important; contain: none !important; -webkit-mask-image: none !important; color: transparent !important;
  background-image: linear-gradient(90deg, var(--text-dim) 0%, var(--text-dim) 40%, var(--text) 50%, var(--text-dim) 60%, var(--text-dim) 100%);
  background-size: 200% 100%; -webkit-background-clip: text; background-clip: text; animation: k7-sweep-old var(--dur-shimmer) steps(60) infinite !important; }
.k7-shimmer::before { content: none !important; }
.k7-shimmer__glint { display: none !important; }
@keyframes k7-sweep-old { from { background-position: 100% 0; } to { background-position: -100% 0; } }
@media (prefers-reduced-motion: reduce) {
  .k7-shimmer { background: none; -webkit-background-clip: border-box; background-clip: border-box; animation: none !important; color: var(--text-dim) !important; }
}`;
/* the old frame's band itself, unclipped by the text: what the bound is read from */
const BAND = '.k7-shimmer { -webkit-background-clip: border-box !important; background-clip: border-box !important; }';
/* the plain words, the sweep hidden: which pixels a glyph covers whole (its core: the farthest from the ground the words go) */
const REST = '.k7-shimmer__glint { display: none !important; }';
/* every looping animation (the sweep, the breath) paused at t; the orbs drift at random, so they are hidden. Returns how many were
   paused and each drawn sweep's box in device pixels */
const freeze = (t) => {
  if (!document.getElementById('__still')) { const s = document.createElement('style'); s.id = '__still'; s.textContent = 'orb-avatar { visibility: hidden !important; }'; document.head.appendChild(s); }
  let n = 0;
  for (const a of document.getAnimations()) if (a.effect?.getComputedTiming().iterations === Infinity) { a.pause(); a.currentTime = t; n++; }
  const d = devicePixelRatio;
  const boxes = [...document.querySelectorAll('.k7-shimmer')].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0)
    .map((r) => [Math.floor(r.left * d), Math.floor(r.top * d), Math.ceil(r.right * d), Math.ceil(r.bottom * d)]);
  return { paused: n, boxes };
};
const at = (img, x, y, c) => img.data[(y * img.width + x) * 4 + c];
/* a box cut to the image, or null when none of it is on screen: a box past an edge would read the next row */
const onScreen = (img, [x0, y0, x1, y1]) => { const b = [Math.max(0, x0), Math.max(0, y0), Math.min(img.width, x1), Math.min(img.height, y1)]; return b[0] < b[2] && b[1] < b[3] ? b : null; };
/* The bound (lead): a band 0.5 px off the snapped tile moves a pixel by step/2; +1 as both frames round to whole levels (±0.5 each),
   +2 as both dither on their own (±1 each). The step: the band frame's column medians (rows dither apart), inside the edge */
const boundOf = (band, [x0, y0, x1, y1]) => {
  let step = 0;
  for (let c = 0; c < 3; c++) {
    const col = [];
    for (let x = x0 + 1; x < x1 - 1; x++) { const v = []; for (let y = y0 + 1; y < y1 - 1; y++) v.push(at(band, x, y, c)); v.sort((a, b) => a - b); col.push(v[v.length >> 1]); }
    for (let i = 1; i < col.length; i++) step = Math.max(step, Math.abs(col[i] - col[i - 1]));
  }
  return { step, bound: Math.ceil(step / 2) + 3 };
};
/* the largest difference inside each box, and outside every box; with the rest frame, in a box: on a glyph's core (within 2 of the
   farthest from the ground) less its a(1-a) share of the range, and each edge pixel's distance outside the span the box takes */
const diffs = (a, b, boxes, rest) => {
  const inBox = boxes.map(() => 0), edge = boxes.map(() => 0); let out = 0;
  const span = boxes.map(([x0, y0, x1, y1]) => {
    if (!rest) return null;
    const ground = [0, 1, 2].map((c) => at(rest, x0, y0, c)), far = (img, x, y) => Math.max(...[0, 1, 2].map((c) => Math.abs(at(img, x, y, c) - ground[c])));
    let core = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) core = Math.max(core, far(rest, x, y));
    const lo = [0, 1, 2].map((c) => ground[c]), hi = [0, 1, 2].map((c) => ground[c]);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) for (const img of [a, b]) for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], at(img, x, y, c)); hi[c] = Math.max(hi[c], at(img, x, y, c)); }
    return { far, core, lo, hi, range: Math.max(...[0, 1, 2].map((c) => hi[c] - lo[c])) };
  });
  for (let y = 0; y < a.height; y++) for (let x = 0; x < a.width; x++) {
    let d = 0;
    for (let c = 0; c < 3; c++) d = Math.max(d, Math.abs(at(a, x, y, c) - at(b, x, y, c)));
    if (!d) continue;
    const i = boxes.findIndex(([x0, y0, x1, y1]) => x >= x0 && x < x1 && y >= y0 && y < y1);
    if (i < 0) { out = Math.max(out, d); continue; }
    const sp = span[i];
    const cov = sp ? sp.far(rest, x, y) / sp.core : 1;
    if (!sp) inBox[i] = Math.max(inBox[i], d);
    else if (sp.far(rest, x, y) >= sp.core - 2) inBox[i] = Math.max(inBox[i], d - Math.ceil(cov * (1 - cov) * sp.range));
    else for (let c = 0; c < 3; c++) edge[i] = Math.max(edge[i], sp.lo[c] - at(a, x, y, c), at(a, x, y, c) - sp.hi[c]);
  }
  return { inBox, edge, out };
};

export async function sweep(env) {
  const SL = 'kit/status-line', TR = 'kit/tool-row', T = [0, 550, 1100, 1650];
  const cases = [
    ...['typical', 'long'].flatMap((state) => T.map((t) => ({ story: SL, state, t, still: false }))),
    /* a running tool's name, the session row's ("Edit", a steep band) and the bot row's */
    ...['typical', 'bot: running, done, failed, refused'].flatMap((state) => T.map((t) => ({ story: TR, state, t, still: false }))),
    { story: SL, state: 'waiting', t: 0, still: true, reduced: false },
    { story: SL, state: 'typical', t: 0, still: true, reduced: true }
  ];
  for (const c of cases) {
    const ctx = await env.browser.newContext({ viewport: { width: 1200, height: 400 }, deviceScaleFactor: 2, reducedMotion: c.reduced ? 'reduce' : 'no-preference' });
    const name = `${c.story} ${c.state}${c.reduced ? ', reduced motion' : ''} at ${c.t} ms`;
    try {
      const page = await ctx.newPage();
      /* the bundled faces, as the lab serves them (/__fonts/ is mounted): a still never waits on Google */
      await page.route('https://fonts.googleapis.com/**', (r) => r.fulfill({ contentType: 'text/css', body: googleFontsCss(new URL(r.request().url()).search) }));
      await page.route('https://fonts.gstatic.com/**', (r) => r.abort());
      await page.goto(env.srv.origin + '/lab.html?frame=1&story=' + c.story + '&state=' + encodeURIComponent(c.state) + '&preset=catalog');
      await page.waitForFunction(() => document.documentElement.dataset.labReady, null, { timeout: 30000 });
      await page.evaluate(() => document.fonts.ready);
      const seen = [];
      const shot = async () => { seen.push(await page.evaluate(freeze, c.t)); await page.waitForTimeout(150); return PNG.sync.read(await page.screenshot()); };
      const now = await shot();
      /* the plain words: their own frame, not counted as a sweep's (the glint and its animations are gone in it) */
      const restTag = await page.addStyleTag({ content: REST });
      await page.evaluate(freeze, c.t); await page.waitForTimeout(150);
      const rest = PNG.sync.read(await page.screenshot());
      await restTag.evaluate((e) => e.remove());
      await page.addStyleTag({ content: OLD });
      const was = await shot();
      const boxes = seen[0].boxes.map((b) => onScreen(now, b)).filter(Boolean);
      const d = diffs(now, was, boxes, c.still ? null : rest);
      if (c.still) {
        const max = Math.max(d.out, ...d.inBox);
        check('sweep', name + ' is the old still exactly', max === 0, { maxDiff: max });
        continue;
      }
      await page.addStyleTag({ content: BAND });
      const band = await shot();
      const per = boxes.map((b, i) => ({ ...boundOf(band, b), max: d.inBox[i], edge: d.edge[i] }));
      /* a motion case that paused nothing or drew no sweep on screen proves nothing (a renamed state, a row moved off screen) */
      const live = seen.every((x) => x.paused > 0 && x.boxes.some((b) => onScreen(now, b)));
      check('sweep', name + ' is the old sweep within each sweep\'s derived bound', live && d.out === 0 && per.every((p) => p.max <= p.bound && p.edge <= 0), { per, outside: d.out, live });
    } catch (e) {
      check('sweep', name, false, String(e.message).split('\n')[0]);
    } finally { await ctx.close(); }
  }
}
