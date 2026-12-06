/* orb.edges as a differential check (orb-replay.mjs, docs/UI-LAB.md "The bare render"): orbs driven on the app's path pass against their
   bare render, orb3's own pops pass, and 25 app-path injections and 3 defects made through the runtime fail.   node --test tests/lab/orb3-residual.test.mjs (builds dist-e2e) */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, normalize } from 'node:path';
import { labRoute, localFonts, typeOf, UI_ROOT } from './serve.mjs';
import { ORB_RECORDER, ORB_REPLAY, ORB_REPLAY_INTENT, runtimeWhy } from './orb-replay.mjs';
import { frameStats, judge, LIMITS } from './orb-edges.mjs';

const require = createRequire(import.meta.url);
const DIST = join(UI_ROOT, 'dist-e2e');
const FRAMES = 48;
const SHAPES = ['squircle', 'hexagon', 'triangle', 'star', 'ghost', 'soft', 'clover', 'flower', 'circle'];
const REACTIONS = ['idle', 'listening', 'thinking', 'speaking', 'happy', 'done', 'error', 'needs', 'sleeping', 'work', 'work-dot', 'dots', 'pose'];
const MOSS = { shape: 'squircle', color: '#2fd26a', 'eye-color': 'var(--bg-1)', home: '38 22 -24', 'face-scale': '1.25', reaction: 'idle', 'idle-motion': 'lively', mode: 'drift', jelly: '0' };

/* dist-e2e, as lab:orbs builds it, when it is missing or older than the sources */
{
  const newest = (dir) => readdirSync(dir, { withFileTypes: true }).reduce((m, d) => Math.max(m, d.isDirectory() ? newest(join(dir, d.name)) : statSync(join(dir, d.name)).mtimeMs), 0);
  const lab = join(DIST, 'lab.html');
  if (!existsSync(lab) || statSync(lab).mtimeMs < Math.max(newest(join(UI_ROOT, 'src')), statSync(join(UI_ROOT, 'lab.html')).mtimeMs)) {
    execFileSync(process.execPath, [join(UI_ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--mode', 'e2e'], { cwd: UI_ROOT, stdio: ['ignore', 'ignore', 'inherit'] });
  }
}
const server = createServer((req, res) => {
  const r = labRoute(req.url);
  if (r) { res.writeHead(r[0], { 'content-type': r[1] }); res.end(r[2]); return; }
  const f = normalize(join(DIST, decodeURIComponent((req.url || '/').split('?')[0])));
  if (!f.startsWith(DIST) || !existsSync(f) || statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': typeOf(f) });
  res.end(/\.(html|css)$/.test(f) ? localFonts(readFileSync(f, 'utf8')) : readFileSync(f));
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const origin = 'http://127.0.0.1:' + server.address().port;
const browser = await require('playwright').chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 600, height: 400 }, deviceScaleFactor: 1 });
await ctx.clock.install({ time: 0 });
await ctx.addInitScript(`window.__frameStats = ${frameStats}; window.__orbLimits = ${JSON.stringify(LIMITS)};`);
await ctx.addInitScript(ORB_RECORDER);
async function open(path) {
  const p = await ctx.newPage();
  await p.goto(origin + path);
  for (let i = 0; i < 400 && !(await p.evaluate(() => document.documentElement.dataset.labReady === '1')); i++) await p.clock.runFor(50);
  return p;
}
const app = await open('/lab.html?frame=1&orbs=main&story=kit%2Frail&state=typical&preset=catalog');   /* the app's path: its runtime and reactions */
const bareRecord = await open('/lab.html?orbbare=1&orbrecord=1');   /* orb3 alone, recorded as the app is */
const bare = await open('/lab.html?orbbare=1');                      /* where every log is replayed */

/* in a page: one orb driven by hand, two 16 ms updates a frame (or one of `step` s), the first when it was fitted, clock pinned and
   Math.random seeded; after each frame `inject` (an app-path defect, as source) may touch its canvas; returns each frame's numbers */
const DRIVE = ([attrs, size, steps, step, inject, look]) => {
  const hurt = inject ? new Function('k', 'cv', 'g', 'o', inject) : null;
  let a = 0x9e3779b9; const r0 = Math.random;
  Math.random = () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  let T = step ? 0 : 3; const pn = performance.now; performance.now = () => T * 1000;
  const host = document.createElement('div'); host.style.cssText = 'position:fixed;left:40px;top:40px;background:var(--bg-1)';
  const o = document.createElement('orb-avatar'); for (const [k, v] of Object.entries(attrs)) o.setAttribute(k, v);
  o.setAttribute('size', String(size)); o.style.width = size + 'px';
  host.append(o); document.body.append(host);
  if (look) o.lookAt(...look);
  o._visible = false; o._resized(size);
  const cv = o.shadowRoot.querySelector('canvas'), g = cv.getContext('2d');
  const out = []; let p1 = null, p2 = null;
  for (let k = 0; k < steps; k++) {
    if (step) { T = k * step; o._update(k ? step : 0, T); } else for (let j = 0; j < 2; j++) { if (k || j) T += 0.016; o._update(k || j ? 0.016 : 0, T); }
    if (hurt) hurt(k, cv, g, o);
    const w = cv.width, h = cv.height, d = w ? g.getImageData(0, 0, w, h).data : new Uint8ClampedArray(0);
    let hash = 0x811c9dc5; for (let i = 0; i < d.length; i++) hash = Math.imul(hash ^ d[i], 0x01000193) >>> 0;
    const r = cv.getBoundingClientRect();
    out.push({ k, ...window.__frameStats(d, p1 && p1.length === d.length ? p1 : null, p2 && p2.length === d.length ? p2 : null, w, h, {}, window.__orbLimits), hash, rest: 0, x: r.left, y: r.top, w });
    p2 = p1; p1 = d;
    window.__orbMark(o, k);
  }
  const log = window.__orbLogOf(o), intent = window.__orbIntentOf(o);
  host.remove(); performance.now = pn; Math.random = r0;
  return { stats: out.map((x) => ({ ...x, px: [] })), log, intent };
};
/** drives an orb in `page` and replays what the page asked of it on the bare orb running its own fit (as lab:orbs does); an orb that
    differs and that the runtime held back is replayed with the runtime's calls too: if those match, it is listed, not failed */
async function check(page, attrs, size, steps, { step = 0, inject = null, look = null } = {}) {
  const { stats, log, intent } = await page.evaluate(DRIVE, [attrs, size, steps, step, inject, look]);
  const differ = (hashes) => stats.map((x, i) => i).filter((i) => hashes[i] !== stats[i].hash);
  const [rep] = await bare.evaluate(ORB_REPLAY_INTENT, [[intent], [], null]);
  let b = { exact: rep.exact, why: rep.why, bad: differ(rep.hashes) };
  if (b.bad.length && runtimeWhy(intent)) {
    const [calls] = await bare.evaluate(ORB_REPLAY, [[log], null, await page.evaluate(() => window.__orbPatched())]);   /* the methods app code replaced there */
    const bad = differ(calls.hashes);
    b = calls.exact && !bad.length ? { exact: false, schedule: true, why: runtimeWhy(intent), bad: b.bad } : { exact: calls.exact, why: calls.why, bad: bad.length ? bad : b.bad, calls: true };
  }
  if (b.bad.length && !b.schedule) b.detail = `frame ${b.bad[0] + 1} differs`;
  return { stats, rep, held: intent.held, ...b, findings: judge([{ j: 0, el: 'orb' }], stats.map((x) => [x]), [b]) };
}

/* an orb looking at a point (`_target`) is never ambient, so the orb runtime gives it every frame: what the page asked is all it got */
const LOOK = [300, 200];
test(`the survey on the app's path: ${SHAPES.length} shapes, ${REACTIONS.length} reactions, sizes 24 and 64, 120 frames each, looking at a point, match their bare render`, async () => {
  const off = [];
  for (const shape of SHAPES) for (const reaction of REACTIONS) for (const size of [24, 64]) {
    const r = await check(app, { ...MOSS, shape, reaction }, size, 120, { look: LOOK });
    if (r.bad.length || !r.exact || r.held) off.push(`${shape} ${reaction} ${size}: ${r.bad.length} frames differ, ${r.held} held ${r.why}`);
  }
  assert.deepEqual(off, []);
});
test('the same survey drifting: each orb matches its bare render, or the runtime held it back and it matches given the runtime\'s calls', async () => {
  const off = [];
  let listed = 0;
  for (const shape of SHAPES) for (const reaction of REACTIONS) for (const size of [24, 64]) {
    const r = await check(app, { ...MOSS, shape, reaction }, size, 120);
    if (r.schedule) listed++;
    else if (r.findings.length) off.push(`${shape} ${reaction} ${size}: ${r.findings[0].msg}`);
  }
  assert.deepEqual(off, []);
  console.log(`# drifting: ${listed} of ${SHAPES.length * REACTIONS.length * 2} held back by the runtime (listed), the rest exact`);
});
test('orb3 itself: the reproduction\'s moss (the bare build, 32 ms steps, 3000 frames) matches its bare render, its five pops included', async () => {
  const r = await check(bareRecord, MOSS, 36, 3000, { step: 0.032 });
  assert.deepEqual([r.bad, r.exact], [[], true]);
  assert.deepEqual(r.findings, []);
  for (const k of [342, 915, 1791, 2155, 2589]) assert.ok(r.stats[k].aba > 0, 'frame ' + k + ' has its pop');
});
test('the app\'s path with nothing done to the orb passes: exact when looking, listed when drifting', async () => {
  const look = await check(app, MOSS, 36, FRAMES, { look: LOOK });
  assert.deepEqual([look.findings, look.bad, look.exact, look.held], [[], [], true, 0]);
  const drift = await check(app, MOSS, 36, FRAMES);
  assert.deepEqual([drift.findings, drift.schedule], [[], true]);
});

/* app-path defects, each touching the orb's canvas after orb3 drew it (`edge`: its partly covered pixels, alpha 40 to 215) */
const H = 'const w = cv.width, h = cv.height; if (!w) return; const im = g.getImageData(0, 0, w, h), d = im.data; const edge = []; for (let i = 3; i < d.length; i += 4) if (d[i] > 40 && d[i] < 215) edge.push(i); const put = () => g.putImageData(im, 0, 0);';
const INJECT = {
  'a one-way run (3 outline px +60, once)': 'if (k !== 20) return; ' + H + ' for (const i of edge.slice(0, 3)) d[i] += 60; put();',
  'a two-way run (4 outline px, +60 and -60)': 'if (k !== 20) return; ' + H + ' edge.slice(0, 4).forEach((i, n) => { d[i] += n % 2 ? -60 : 60; }); put();',
  'pairs along the outline at three spots': 'if (k !== 20) return; ' + H + ' for (const s of [0, 0.33, 0.66]) { const j = Math.floor(s * edge.length); d[edge[j]] += 60; d[edge[j + 1]] += 60; } put();',
  'a long run (22 outline px)': 'if (k !== 20) return; ' + H + ' for (const i of edge.slice(0, 22)) d[i] = Math.min(255, d[i] + 60); put();',
  'a blob inside the body (2 x 2, -60)': 'if (k !== 20) return; ' + H + ' const c = (Math.floor(h / 2) * w + Math.floor(w / 2)) * 4 + 3; for (const o2 of [0, 4, w * 4, w * 4 + 4]) d[c + o2] -= 60; put();',
  'one spot, 11 times': 'if (k < 4 || k % 4) return; ' + H + ' for (const i of edge.slice(0, 2)) d[i] += 60; put();',
  'a crawl (2 px, moving 2 px a time)': 'if (![6, 16, 26, 36].includes(k)) return; ' + H + ' const j = (k - 6) / 5; for (const i of edge.slice(j, j + 2)) d[i] += 60; put();',
  'nine spots in one window': 'if (k < 3 || k > 43 || (k - 3) % 5) return; ' + H + ' const j = Math.floor(((k - 3) / 5) * edge.length / 9); d[edge[j]] += 60; d[edge[j + 1]] += 60; put();',
  '6 px +120, eleven times': 'if (k < 4 || k % 4) return; ' + H + ' for (const i of edge.slice(0, 6)) d[i] = Math.min(255, d[i] + 120); put();',
  'every outline px both ways, every other frame': 'if (k % 2) return; ' + H + ' edge.forEach((i, n) => { d[i] += n % 2 ? -60 : 60; }); put();',
  'pairs both ways, every other frame': 'if (k % 2) return; ' + H + ' const j = Math.floor(edge.length / 2); d[edge[0]] += 60; d[edge[1]] += 60; d[edge[j]] -= 60; d[edge[j + 1]] -= 60; put();',
  '8 outline px to 255': 'if (k !== 20) return; ' + H + ' for (const i of edge.slice(0, 8)) d[i] = 255; put();',
  '6 outline px to 255, eleven times': 'if (k < 4 || k % 4) return; ' + H + ' for (const i of edge.slice(0, 6)) d[i] = 255; put();',
  'three px flip, one stays 8 off': 'if (k < 20) return; ' + H + ' if (k === 20) for (const i of edge.slice(0, 3)) d[i] = 200; else d[edge[2]] = Math.min(255, d[edge[2]] + 8); put();',
  'a blob sliding beside the orb (an emote)': 'if (!cv.width) return; g.fillStyle = "#fff"; g.fillRect(1 + (k % 8), 1, 3, 3);',
  'a glyph fading in beside the orb': 'const w = cv.width; if (!w) return; g.fillStyle = `rgba(255,255,255,${Math.min(1, k / 40)})`; g.fillRect(w - 5, 1, 4, 4);',
  'a flicker with its own fringe (3 px +60, 26 px -12 beside)': 'if (k !== 20) return; ' + H + ' for (const i of edge.slice(0, 3)) d[i] += 60; for (const i of edge.slice(3, 29)) d[i] -= 12; put();',
  'a near-transparent flash off the body (0, 200, 2)': 'if (k !== 20 && k !== 21) return; ' + H + ' for (const x of [1, 2, 3]) d[(1 * w + x) * 4 + 3] = k === 20 ? 200 : 2; put();',
  'a speckle (4 px set to 200)': 'if (k !== 20) return; ' + H + ' for (const q of [w + 1, 2 * w - 2, (h - 2) * w + 1, h * w - w - 2]) d[q * 4 + 3] = 200; put();',
  'a jump (the canvas 1 px off every other frame)': 'cv.style.left = (parseFloat(cv.style.left) || 0) + (k % 2 ? 1 : -1) + "px";',
  'a refit (the backing store 1 px larger every other frame)': 'if (k % 2) { const w = cv.width; cv.width = cv.height = w + 1; }',
  'a jitter (the whole drawing 1 px right for a frame)': 'if (k !== 20) return; ' + H + ' g.clearRect(0, 0, w, h); g.putImageData(im, 1, 0);',
  'a stale frame (frame 22 shows frame 21)': 'if (k === 20) o.__keep = g.getImageData(0, 0, cv.width, cv.height); if (k === 21 && o.__keep) g.putImageData(o.__keep, 0, 0);',
  'clipping (a 3 px strip through the middle of the canvas cleared)': 'if (k !== 20) return; g.clearRect(0, Math.floor(cv.height / 2), cv.width, 3);',
  'a doubled draw (the frame drawn again over itself, 1 px down, half strong)': 'if (k !== 20) return; g.globalAlpha = 0.5; g.drawImage(cv, 0, 1); g.globalAlpha = 1;'
};
for (const [name, inject] of Object.entries(INJECT)) {
  test(`fails on the app's path: ${name}`, async () => {
    const r = await check(app, MOSS, 36, FRAMES, { inject, look: LOOK });
    assert.equal(r.findings.length, 1, JSON.stringify(r.findings));
    assert.match(r.findings[0].msg, /differs from the bare orb3|jumped|refit/);
  });
}
/* defects made through the runtime or the page, not on the canvas: the bare orb, given only what the page asked, draws without them.
   Each patches the shared prototype and puts it back, so they run last */
const THROUGH = {
  'an extra update mid-frame (the runtime updating the orb again 8 ms on in frame 22)': 'if (k !== 20) return; const P = Object.getPrototypeOf(o), was = P._update; P._update = function (dt, now) { P._update = was; was.call(this, dt, now); was.call(this, 0.008, now + 0.008); };',
  'a wrong fit (the runtime fitting the canvas 4 px wider than its box)': 'if (k !== 0) return; o._resized(o.getBoundingClientRect().width + 4);',
  'a stale attribute (reaction set to happy after frame 21, app code dropping the change)': 'if (k !== 20) return; const P = Object.getPrototypeOf(o), was = P._show; P._show = function () {}; o.setAttribute("reaction", "happy"); P._show = was;'
};
for (const [name, inject] of Object.entries(THROUGH)) {
  test(`fails on the app's path: ${name}`, async () => {
    const r = await check(app, { ...MOSS, reaction: 'thinking' }, 36, FRAMES, { inject, look: LOOK });
    assert.equal(r.findings.length, 1, JSON.stringify(r.findings));
    assert.match(r.findings[0].msg, /differs from the bare orb3/);
  });
}
test('fails on the app\'s path when the runtime held the orb back too: a stale frame, drifting', async () => {
  const r = await check(app, MOSS, 36, FRAMES, { inject: INJECT['a stale frame (frame 22 shows frame 21)'] });
  assert.ok(r.held > 0);
  assert.equal(r.findings.length, 1, JSON.stringify(r.findings));
  assert.match(r.findings[0].msg, /differs from the bare orb3/);
});

test.after(async () => { await browser.close(); server.close(); });
