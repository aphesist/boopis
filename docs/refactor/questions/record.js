#!/usr/bin/env node
/* Renders the Q-3 clips: run `node docs/refactor/questions/record.js` from the repo root (needs apps/desktop/ui deps and ffmpeg).
   Frames come from a fixed clock (each Web Animation's currentTime set per 1/60 s), never from screen capture. */
const path = require('path'), fs = require('fs'), { execFileSync } = require('child_process');
const { createRequire } = require('module');
const OUT = __dirname, UI = path.join(__dirname, '../../../apps/desktop/ui/');
const { chromium } = createRequire(UI)('playwright');
const FPS = 60, DSF = 2;

/* ── springs: x(t) for a unit step, mass m, stiffness k, damping c ── */
function springX(k, c, m) {
  const w0 = Math.sqrt(k / m), z = c / (2 * Math.sqrt(k * m));
  if (Math.abs(z - 1) < 1e-9) return (t) => 1 - Math.exp(-w0 * t) * (1 + w0 * t);
  if (z < 1) { const wd = w0 * Math.sqrt(1 - z * z); return (t) => 1 - Math.exp(-z * w0 * t) * (Math.cos(wd * t) + (z * w0 / wd) * Math.sin(wd * t)); }
  const r1 = -w0 * (z - Math.sqrt(z * z - 1)), r2 = -w0 * (z + Math.sqrt(z * z - 1));
  return (t) => 1 - (r2 * Math.exp(r1 * t) - r1 * Math.exp(r2 * t)) / (r2 - r1);
}
function bezierY(x1, y1, x2, y2) {
  const B = (a, b, s) => 3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3;
  return (p) => { let lo = 0, hi = 1; for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; if (B(x1, x2, mid) < p) lo = mid; else hi = mid; } return B(y1, y2, (lo + hi) / 2); };
}
/* overshoot and the last time it is more than tol from the target, from a 0.1 ms sampling of f over [0, T] seconds */
function measure(f, T, tol) {
  let os = 0, last = 0;
  for (let t = 0; t <= T; t += 1e-4) { const v = f(t); os = Math.max(os, v - 1); if (Math.abs(v - 1) > tol) last = t; }
  return { overshoot: os, settle: last };
}
/* a linear() string: dense samples thinned (Douglas-Peucker, vertical error under 0.1% of the travel), the end pinned to 1 */
function linearOf(f, dur) {
  const n = 2000, pts = [];
  for (let i = 0; i <= n; i++) pts.push([i / n, i === n ? 1 : f((i / n) * dur)]);
  const keep = new Set([0, n]);
  (function dp(a, b) {
    let best = -1, bi = -1;
    for (let i = a + 1; i < b; i++) {
      const y = pts[a][1] + (pts[b][1] - pts[a][1]) * (pts[i][0] - pts[a][0]) / (pts[b][0] - pts[a][0]);
      const d = Math.abs(pts[i][1] - y); if (d > best) { best = d; bi = i; }
    }
    if (best > 0.001) { keep.add(bi); dp(a, bi); dp(bi, b); }
  })(0, n);
  const ix = [...keep].sort((a, b) => a - b);
  return 'linear(' + ix.map((i, j) => {
    const v = +pts[i][1].toFixed(4);
    return j === 0 || j === ix.length - 1 ? String(v) : v + ' ' + +(pts[i][0] * 100).toFixed(2) + '%';
  }).join(', ') + ')';
}

/* THE TABLE: each option as Apple states a spring (duration, bounce: WWDC23 "Animate with springs"); stiffness and damping follow below.
   A-C are Apple's presets as WWDC23 gives them; each also takes an extraBounce on top (0 here). */
const SOURCE = 'https://developer.apple.com/videos/play/wwdc2023/10158/';
const OPTIONS = [
  { id: 'A', name: 'A  Apple .smooth (WWDC23)', duration: 0.5, bounce: 0, note: 'Apple preset; slower than MOTION-SPEC 2.1' },
  { id: 'B', name: 'B  Apple .snappy (WWDC23)', duration: 0.5, bounce: 0.15, note: 'beyond the spec, per the owner\'s "a little bouncy"' },
  { id: 'C', name: 'C  Apple .bouncy (WWDC23)', duration: 0.5, bounce: 0.3, note: 'beyond the spec, per the owner\'s "a little bouncy"' },
  { id: 'D', name: 'D  MOTION-SPEC 2.1 panel fit', duration: 0.27, bounce: 0, note: 'fits MOTION-SPEC 2.1 (panel): RMS .001 open, .015 close' }
];
/* SwiftUI's mapping (mass 1): stiffness = (2pi / duration)^2; damping = 4pi (1 - bounce) / duration, or 4pi / (duration (1 + bounce)) below 0 */
function fromApple(o) {
  const k = (2 * Math.PI / o.duration) ** 2, c = o.bounce >= 0 ? 4 * Math.PI * (1 - o.bounce) / o.duration : 4 * Math.PI / (o.duration * (1 + o.bounce));
  return { m: 1, k, c };
}
function springs() {
  const out = OPTIONS.map((o) => {
    const { m, k, c } = fromApple(o), f = springX(k, c, m), s1 = measure(f, 2, 0.01), sd = measure(f, 2, 0.005);
    const duration = Math.ceil(sd.settle * 1000);
    return {
      id: o.id, name: o.name.replace(/\s+/g, ' '), extraBounce: 0, note: o.note, appleDurationS: o.duration, appleBounce: o.bounce,
      mass: m, stiffness: +k.toFixed(2), damping: +c.toFixed(3), dampingRatio: +(c / (2 * Math.sqrt(k * m))).toFixed(3),
      overshootPct: +(s1.overshoot * 100).toFixed(1), settleMs: Math.round(s1.settle * 1000),
      durationMs: duration, durationRule: 'last time the spring is more than 0.5% from the target; the curve is pinned to 1 there',
      linear: linearOf((t) => f(t), duration / 1000)
    };
  });
  const bz = bezierY(0.22, 1, 0.36, 1), r = measure((t) => bz(Math.min(1, t / 0.3)), 0.3, 0.01);
  const ref = { id: 'today', note: 'today\'s --spring (tokens.v7.css)', easing: 'cubic-bezier(.22, 1, .36, 1)', durationMs: 300, overshootPct: +(r.overshoot * 100).toFixed(1), settleMs: Math.round(r.settle * 1000) };
  return { generated: 'record.js', source: SOURCE, model: 'derived from Apple\'s duration/bounce model: mass 1, stiffness (2pi/duration)^2, damping 4pi(1-bounce)/duration; duration is Apple\'s perceptual duration, settleMs is the 1% settle time; each preset also takes an extraBounce on top (0 here)', fps: FPS, options: out, reference: ref };
}

/* ── recording ── */
async function record(browser, page, name, frames, clip) {
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'q-frames-'));
  for (let i = 0; i < frames; i++) {
    await page.evaluate((t) => window.seek(t), (i * 1000) / FPS);
    await page.screenshot({ path: path.join(dir, String(i).padStart(4, '0') + '.png'), clip });
  }
  const mp4 = path.join(OUT, name + '.mp4');
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', path.join(dir, '%04d.png'), '-c:v', 'libx264', '-preset', 'veryslow', '-crf', '24', '-pix_fmt', 'yuv420p', '-tune', 'animation', '-movflags', '+faststart', mp4]);
  return { dir, mp4 };
}
/* GIF delays are in hundredths of a second, so 60 fps cannot be written: the GIF is 50 fps */
function gif(src, name, pre = '') {
  const g = path.join(OUT, name + '.gif');
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', src, '-vf', pre + 'fps=50,split[a][b];[a]palettegen=max_colors=64:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle', g]);
  if (fs.statSync(g).size > 1024 * 1024) { fs.unlinkSync(g); return null; }
  return g;
}

(async () => {
  const data = springs();
  fs.writeFileSync(path.join(OUT, 'q3-springs.json'), JSON.stringify(data, null, 2) + '\n');
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ deviceScaleFactor: DSF, viewport: { width: 420, height: 320 } });
  const made = [];
  const open = async (file) => { const p = await ctx.newPage(); await p.goto('file://' + path.join(OUT, file)); if (!(await p.evaluate(async () => (await document.fonts.load('400 13px Geist')).length > 0 && (await document.fonts.load('500 11px Geist')).length > 0))) throw new Error('Geist did not load'); return p; };

  // Q-3: four moves (two round trips), one a second
  const moves = [400, 1400, 2400, 3400], q3Frames = Math.round(4.6 * FPS);
  const clips3 = [{ name: 'q3-today', easing: 'var', ref: data.reference }, ...data.options.map((o) => ({ name: 'q3-' + o.id, o }))];
  for (const c of clips3) {
    const p = await open('q3-thumb.html');
    const tok = await p.evaluate(() => { const s = getComputedStyle(document.body); return { spring: s.getPropertyValue('--spring').trim(), out: parseFloat(s.getPropertyValue('--dur-out')), ease: s.getPropertyValue('--ease-out').trim() }; });
    const opt = c.o
      ? { easing: c.o.linear, duration: c.o.durationMs, label: '<b>' + c.o.name + '</b> · duration ' + c.o.appleDurationS + ' s · bounce ' + c.o.appleBounce + '<br>' + c.o.overshootPct + '% overshoot · settles ' + c.o.settleMs + ' ms<br>' + c.o.note }
      : { easing: tok.spring, duration: c.ref.durationMs, label: '<b>Today</b> · --spring, cubic-bezier, ' + c.ref.durationMs + ' ms<br>' + c.ref.overshootPct + '% overshoot · settles ' + c.ref.settleMs + ' ms<br>reference: how it moves now' };
    await p.evaluate((o) => window.setup(o), { ...opt, moves, colorDur: tok.out, colorEase: tok.ease });
    const box = await p.locator('#stage').boundingBox();
    const r = await record(browser, p, c.name, q3Frames, box);
    made.push(r); await p.close();
  }
  // all five stacked, today on top
  const stacked = path.join(OUT, 'q3-all.mp4');
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...clips3.flatMap((c) => ['-i', path.join(OUT, c.name + '.mp4')]), '-filter_complex', 'vstack=inputs=' + clips3.length, '-c:v', 'libx264', '-preset', 'veryslow', '-crf', '24', '-pix_fmt', 'yuv420p', '-tune', 'animation', '-movflags', '+faststart', stacked]);

  await browser.close();

  for (const r of made) { const n = path.basename(r.mp4, '.mp4'); gif(r.mp4, n); fs.rmSync(r.dir, { recursive: true }); }
  /* the stack at full size passes 1 MB; at half size (1x) it fits */
  if (!gif(stacked, 'q3-all')) gif(stacked, 'q3-all', 'scale=iw/2:-2:flags=lanczos,');
  for (const f of fs.readdirSync(OUT).filter((f) => /\.(mp4|gif)$/.test(f)).sort()) console.log(f, (fs.statSync(path.join(OUT, f)).size / 1024).toFixed(0) + ' KB');
})().catch((e) => { console.error(e); process.exit(1); });
