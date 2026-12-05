/* The kit's sweep (L-chat-1: kit/status-line, and running tool rows) draws what the old background-position sweep drew, at 2x on a
   paused clock: in motion within 3 of 255 (sub-pixel band, moving dither), at rest and in the reduced-motion still exactly. */
import { createRequire } from 'node:module';
import { check } from './harness.mjs';
import { googleFontsCss } from '../lab/serve.mjs';

const require = createRequire(import.meta.url);
const { PNG } = require('pngjs');
const MOTION_MAX = 3;
/* a short name ("Edit", mono 12 px) has a steeper band, so the same sub-pixel shift is worth 5 of 255 there (measured; lead ruling, tool-row running names only) */
const NARROW_MAX = 5;
/* the sweep as it was before L-chat-1, put back over the kit's rules, its colour too: a later rule that hides the sweep (L-chat-6) then
   differs. No !important on background-position: it would outrank the animation */
const OLD = `.k7-shimmer { display: inline !important; position: static !important; contain: none !important; -webkit-mask-image: none !important; color: transparent !important;
  background-image: linear-gradient(90deg, var(--text-dim) 0%, var(--text-dim) 40%, var(--text) 50%, var(--text-dim) 60%, var(--text-dim) 100%);
  background-size: 200% 100%; -webkit-background-clip: text; background-clip: text; animation: k7-sweep-old var(--dur-shimmer) steps(60) infinite !important; }
.k7-shimmer::before { content: none !important; }
@keyframes k7-sweep-old { from { background-position: 100% 0; } to { background-position: -100% 0; } }
@media (prefers-reduced-motion: reduce) {
  .k7-shimmer { background: none; -webkit-background-clip: border-box; background-clip: border-box; animation: none !important; color: var(--text-dim) !important; }
}`;
/* every looping animation (the sweep, the breath) paused at t; the orbs drift at random, so they are hidden. Returns how many were
   paused and how many sweeps are drawn */
const freeze = (t) => {
  if (!document.getElementById('__still')) { const s = document.createElement('style'); s.id = '__still'; s.textContent = 'orb-avatar { visibility: hidden !important; }'; document.head.appendChild(s); }
  let n = 0;
  for (const a of document.getAnimations()) if (a.effect?.getComputedTiming().iterations === Infinity) { a.pause(); a.currentTime = t; n++; }
  return { paused: n, sweeps: [...document.querySelectorAll('.k7-shimmer')].filter((e) => e.getBoundingClientRect().width > 0).length };
};
const maxDiff = (a, b) => {
  const x = PNG.sync.read(a), y = PNG.sync.read(b);
  if (x.width !== y.width || x.height !== y.height) return 255;
  let m = 0;
  for (let i = 0; i < x.data.length; i++) m = Math.max(m, Math.abs(x.data[i] - y.data[i]));
  return m;
};

export async function sweep(env) {
  const SL = 'kit/status-line', TR = 'kit/tool-row';
  const cases = [
    ...['typical', 'long'].flatMap((state) => [0, 550, 1100, 1650].map((t) => ({ story: SL, state, t, reduced: false, max: MOTION_MAX }))),
    /* a running tool's name, the session row's and the bot row's: here a sweep that is hidden differs by far more than any bound */
    ...['typical', 'bot: running, done, failed, refused'].flatMap((state) => [0, 550, 1100, 1650].map((t) => ({ story: TR, state, t, reduced: false, max: NARROW_MAX }))),
    { story: SL, state: 'waiting', t: 0, reduced: false, max: 0 },
    { story: SL, state: 'typical', t: 0, reduced: true, max: 0 }
  ];
  for (const c of cases) {
    const ctx = await env.browser.newContext({ viewport: { width: 1200, height: 400 }, deviceScaleFactor: 2, reducedMotion: c.reduced ? 'reduce' : 'no-preference' });
    try {
      const page = await ctx.newPage();
      /* the bundled faces, as the lab serves them (/__fonts/ is mounted): a still never waits on Google */
      await page.route('https://fonts.googleapis.com/**', (r) => r.fulfill({ contentType: 'text/css', body: googleFontsCss(new URL(r.request().url()).search) }));
      await page.route('https://fonts.gstatic.com/**', (r) => r.abort());
      await page.goto(env.srv.origin + '/lab.html?frame=1&story=' + c.story + '&state=' + encodeURIComponent(c.state) + '&preset=catalog');
      await page.waitForFunction(() => document.documentElement.dataset.labReady, null, { timeout: 30000 });
      await page.evaluate(() => document.fonts.ready);
      const seen = [];
      const shot = async () => { seen.push(await page.evaluate(freeze, c.t)); await page.waitForTimeout(150); return page.screenshot(); };
      const now = await shot();
      await page.addStyleTag({ content: OLD });
      const was = await shot();
      const d = maxDiff(now, was);
      /* a motion case that paused nothing or drew no sweep proves nothing (a renamed state) */
      const live = c.max === 0 || seen.every((x) => x.paused > 0 && x.sweeps > 0);
      check('sweep', `${c.story} ${c.state}${c.reduced ? ', reduced motion' : ''} at ${c.t} ms draws the old sweep (within ${c.max} of 255)`, d <= c.max && live, { maxDiff: d, seen });
    } catch (e) {
      check('sweep', `${c.story} ${c.state} at ${c.t} ms`, false, String(e.message).split('\n')[0]);
    } finally { await ctx.close(); }
  }
}
