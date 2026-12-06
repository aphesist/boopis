/* `pnpm lab:orbs`: the v7 orb checks on every story state that draws an orb (docs/UI-LAB.md, "The orb checks"), ported from the
   bots' character probes (docs/design/v7/character/ORBS.md on w31/bot-character: probes/tools/rec.cjs and edges.py).

   Each state loads with full motion, the orbs on the main thread (`?orbs=main`, so their canvases can be read) and Playwright's clock
   installed and paused. Time moves only by `step`: once the page has no request in flight, has had a rendering update (observers) and
   its fonts are in, never sooner, so whatever the machine's load, every event lands at the same page time and a state reads the same
   frames on every run. While it draws, 50 ms a step; then 32 ms a frame (two orb updates exactly). After
   1.5 s, FRAMES frames are read from every orb's own canvas pixels (exact: no screenshot, no encoding):
     orb.rest    an orb at rest (in the dock's row, the Bots sidebar or the rail, its reaction a rest one, not hovered, no attribute
                 changed for 1.5 s) changes 0 pixels between frames (G5)
     orb.edges   for every orb: a frame the bare orb3 does not draw when its recorded calls are replayed (orb-replay.mjs), a canvas
                 that jumps on the screen or refits its backing store (G6, G7). orb3's own flicker passes; the A-B-A guards
                 (orb-edges.mjs) only describe a failure.

   pnpm lab:orbs [--story v7/dock] [--state "one bot"] [--frames 48] [--jobs 3] [--shard 2/4]
   Writes lab-report-orbs/summary.json (the lab's summary shape: findings[] with check, story, state, el, msg; gate.mjs reads it) and
   hashes.json (each state's frames, to compare two runs). */
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, normalize } from 'node:path';
import { labRoute, localFonts, typeOf, UI_ROOT } from './serve.mjs';
import { ORB_REST_SURFACES, ORB_REST_REACTIONS } from './v7.mjs';
import { frameStats, judge, LIMITS } from './orb-edges.mjs';
import { ORB_RECORDER, ORB_REPLAY, ORB_REPLAY_INTENT, runtimeWhy } from './orb-replay.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const DIST = join(UI_ROOT, 'dist-e2e');
const REPORT = join(UI_ROOT, 'lab-report-orbs');
const argv = process.argv.slice(2);
const opt = (n, d) => { const i = argv.indexOf('--' + n); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d; };
const STORY = opt('story', ''), STATE = opt('state', '');
const FRAMES = Number(opt('frames', '48'));
const JOBS = Number(opt('jobs', '3'));
/* --shard i/n: every n-th state from the i-th, so CI splits the run across jobs of even length */
const [SHARD, SHARDS] = (() => {
  const m = /^(\d+)\/(\d+)$/.exec(opt('shard', '1/1'));
  if (!m || +m[1] < 1 || +m[1] > +m[2]) { console.error('lab:orbs: --shard takes i/n with 1 <= i <= n, e.g. 2/4'); process.exit(2); }
  return [+m[1], +m[2]];
})();
const MAX_ORBS = 16;
const STEP = 32;

function build() {
  const dist = join(DIST, 'lab.html');
  const newest = (dir) => readdirSync(dir, { withFileTypes: true }).reduce((m, d) => Math.max(m, d.isDirectory() ? newest(join(dir, d.name)) : statSync(join(dir, d.name)).mtimeMs), 0);
  const src = Math.max(newest(join(UI_ROOT, 'src')), statSync(join(UI_ROOT, 'lab.html')).mtimeMs);
  if (existsSync(dist) && statSync(dist).mtimeMs > src) return;
  execFileSync(process.execPath, [join(UI_ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--mode', 'e2e'], { cwd: UI_ROOT, stdio: ['ignore', 'ignore', 'inherit'] });
}
function serve() {
  const server = createServer((req, res) => {
    const r = labRoute(req.url);
    if (r) { res.writeHead(r[0], { 'content-type': r[1], 'cache-control': 'no-store' }); res.end(r[2]); return; }
    let f = normalize(join(DIST, decodeURIComponent((req.url || '/').split('?')[0])));
    if (!f.startsWith(DIST)) { res.writeHead(403); res.end(); return; }
    if (existsSync(f) && statSync(f).isDirectory()) f = join(f, 'index.html');
    if (!existsSync(f)) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': typeOf(f), 'cache-control': 'no-store' });
    res.end(/\.(html|css)$/.test(f) ? localFonts(readFileSync(f, 'utf8')) : readFileSync(f));   /* the bundled @fontsource faces, never Google's */
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok({ origin: 'http://127.0.0.1:' + server.address().port, close: () => new Promise((r) => server.close(r)) })));
}


/* in the page: mark the orbs to follow (visible, at most MAX_ORBS) and watch their attributes */
const SETUP = ([max, restSel, restReactions]) => {
  window.__T = 0;
  const orbs = [...document.querySelectorAll('orb-avatar')].filter((o) => { const r = o.getBoundingClientRect(); return r.width > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth && o.shadowRoot && o.shadowRoot.querySelector('canvas'); }).slice(0, max);
  window.__orbs = orbs;
  return orbs.map((o, j) => {
    o.__chg = 0; o.__p1 = o.__p2 = null; o.__w = undefined;
    new MutationObserver(() => { o.__chg = window.__T; }).observe(o, { attributes: true });
    const host = o.closest('[data-bot]');
    let d = o.parentElement ? o.parentElement.tagName.toLowerCase() : '';
    for (let e = o.parentElement, i = 0; e && i < 3; e = e.parentElement, i++) { const c = [...e.classList].filter((x) => !/^is-/.test(x))[0]; if (c) { d = e.tagName.toLowerCase() + '.' + c; break; } }
    o.__restSurface = !!o.closest(restSel);
    o.__restReactions = restReactions;
    return { j, el: 'orb-avatar[' + (host ? host.getAttribute('data-bot') : j) + '] in ' + d, size: +o.getAttribute('size') || 0, rest: o.__restSurface };
  });
};
/* in the page: one frame's numbers per orb, from its canvas (rec.cjs's STAT) */
const STAT = ([t, i]) => {
  window.__T = t;
  const dpr = devicePixelRatio;
  return window.__orbs.map((o) => {
    const cv = o.shadowRoot.querySelector('canvas'), r = cv.getBoundingClientRect(), w = cv.width, h = cv.height;
    if (o.__w !== w) { o.__p1 = o.__p2 = null; o.__w = w; }
    if (o.matches(':hover')) o.__chg = t;
    let d;
    try { d = w && h ? cv.getContext('2d').getImageData(0, 0, w, h).data : new Uint8ClampedArray(0); } catch { d = new Uint8ClampedArray(0); }
    const p1 = o.__p1, p2 = o.__p2, e = window.__frameStats(d, p1, p2, w, h, {}, window.__orbLimits);
    o.__p2 = p1; o.__p1 = d;
    /* the frame as the bare replay will see it: a mark in the orb's call log, its hash, and its pixels kept for a failure's detail */
    window.__orbMark(o, i);
    let hash = 0x811c9dc5;
    for (let k = 0; k < d.length; k++) hash = Math.imul(hash ^ d[k], 0x01000193) >>> 0;
    (o.__frames ||= [])[i] = d;
    const rest = o.__restSurface && o.__restReactions.includes(o.getAttribute('reaction') || 'idle') && !o.matches(':hover') && t - o.__chg >= 1.5 ? 1 : 0;
    return { ...e, hash, rest, x: Math.round(r.left * dpr * 100) / 100, y: Math.round(r.top * dpr * 100) / 100, w };
  });
};

/* in the page, before any script: ResizeObserver and IntersectionObserver hold their news (the latest entry per element) for SETTLED to
   give out. A rendering update can come between any two timers of `runFor`; given out at a step, the news lands at one page time */
const OBSERVERS = () => {
  const held = new Set();
  const wrap = (Native) => class extends Native {
    constructor(cb, opts) {
      const pending = new Map();
      let self = null;
      super((entries) => { for (const e of entries) pending.set(e.target, e); held.add(self); }, opts);
      self = this;
      this.__pending = pending;
      this.__give = () => { if (!pending.size) return; const list = [...pending.values()]; pending.clear(); cb(list, this); };
    }
    unobserve(t) { this.__pending.delete(t); super.unobserve(t); }
    disconnect() { this.__pending.clear(); super.disconnect(); }
  };
  window.__NativeRO = window.ResizeObserver;
  window.ResizeObserver = wrap(window.ResizeObserver);
  window.IntersectionObserver = wrap(window.IntersectionObserver);
  window.__flushObservers = () => {
    const list = [...held].filter((o) => o.__pending.size);
    held.clear();
    for (const o of list) { try { o.__give(); } catch (e) { reportError(e); } }
    return list.length;
  };
};
/* in the page: whether it is settled, after one rendering update (a new ResizeObserver's first call comes in one, so every observer's news
   is in) and a task turn: true once every font face is loaded and no CSS or Web Animation with an end is running (they run on real time) */
const SETTLED = () => new Promise((ok) => {
  const ro = new window.__NativeRO(() => {
    ro.disconnect();
    /* the observers' news, held since the last step, is given to the page now (OBSERVERS) */
    let ran = window.__flushObservers() > 0;
    /* an animation with an end is finished now, as story.ts `settled` does: the state is its end, whatever the machine's speed */
    for (const a of document.getAnimations()) if (a.playState === 'running' && Number.isFinite(a.effect?.getComputedTiming().endTime ?? Infinity)) { try { a.finish(); ran = true; } catch { /* left as it is */ } }
    /* every face the stylesheets declare is loaded before time moves: one loaded late (a text drawn later) reflows the page at a moment
       the network decides, and an orb sized in between draws a sub-pixel apart */
    let fonts = document.fonts.status !== 'loaded';
    for (const f of document.fonts) if (f.status !== 'loaded' && f.status !== 'error') { fonts = true; if (f.status === 'unloaded') f.load().catch(() => {}); }
    const c = new MessageChannel();
    c.port1.onmessage = () => ok(!ran && !fonts);
    c.port2.postMessage(0);
  });
  ro.observe(document.documentElement);
});
/** moves the page's clock by `ms` once the page is settled twice running with no request in flight or started (a module that arrived
    may ask for the next); a page that never settles is an error */
async function step(page, net, ms) {
  for (let i = 0, ok = 0; ; i++) {
    const seq = net.seq;
    ok = !net.n && (await page.evaluate(SETTLED).catch(() => false)) && !net.n && seq === net.seq ? ok + 1 : 0;
    if (ok >= 2) break;
    if (i >= 500) {
      const why = await page.evaluate(() => `fonts ${document.fonts.status}, ${document.getAnimations().filter((a) => a.playState === 'running').length} animations running`).catch((e) => String(e.message));
      throw new Error(`the page never settled in 5 s (${net.n} requests in flight${net.n ? ': ' + [...net.open].slice(0, 3).join(', ') : ''}; ${why})`);
    }
    await new Promise((r) => setTimeout(r, 10));
  }
  await page.clock.runFor(ms);
}

/** per followed orb, the marks whose canvas differs from the bare orbs asked what the page asked (`ORB_REPLAY_INTENT`); one the runtime
    held back or alone drew is replayed with its calls (`ORB_REPLAY`), and is listed if those match (docs/UI-LAB.md) */
async function bareRender(ctx, origin, page, S) {
  const [all, ids, ticks] = await page.evaluate(() => [window.__orbAllIntents(), window.__orbs.map((o) => o.__id), window.__orbTicks()]);
  const bare = await ctx.newPage();
  const badOf = (hashes, j) => S.map((fr, i) => i).filter((i) => hashes[i] !== S[i][j].hash);
  try {
    await bare.goto(origin + '/lab.html?orbbare=1', { waitUntil: 'domcontentloaded' });
    for (let i = 0; i < 100 && !(await bare.evaluate(() => document.documentElement.dataset.labReady === '1').catch(() => false)); i++) await bare.clock.runFor(50);
    const rep = await bare.evaluate(ORB_REPLAY_INTENT, [all, ticks, null]);
    const out = ids.map((id, j) => ({ exact: rep[id].exact, why: rep[id].why, bad: badOf(rep[id].hashes, j) }));
    const differ = out.map((o, j) => (o.bad.length ? j : -1)).filter((j) => j >= 0);
    const byRuntime = differ.filter((j) => runtimeWhy(all[ids[j]]));
    const wantC = byRuntime.map(() => null), wantI = {};
    if (byRuntime.length) {
      const [logs, patched] = await page.evaluate((js) => [js.map((j) => window.__orbLogOf(window.__orbs[j])), window.__orbPatched()], byRuntime);
      const calls = await bare.evaluate(ORB_REPLAY, [logs, null, patched]);
      for (const [n, j] of byRuntime.entries()) {
        const o = out[j], bad = badOf(calls[n].hashes, j);
        if (calls[n].exact && !bad.length) Object.assign(o, { exact: false, schedule: true, why: runtimeWhy(all[ids[j]]) });
        else { Object.assign(o, { exact: calls[n].exact, why: calls[n].why, bad: bad.length ? bad : o.bad, calls: true }); wantC[n] = around(o.bad[0]); }
      }
      if (wantC.some(Boolean)) {
        const frames = await bare.evaluate(ORB_REPLAY, [logs, wantC, patched]);
        for (const [n, j] of byRuntime.entries()) if (wantC[n]) out[j].detail = diffDetail(await appFrame(page, j, out[j].bad[0]), frames[n].frames, out[j].bad[0]) + ' (given the runtime\'s calls)';
      }
    }
    for (const j of differ) if (!runtimeWhy(all[ids[j]])) wantI[ids[j]] = around(out[j].bad[0]);
    if (Object.keys(wantI).length) {
      const frames = await bare.evaluate(ORB_REPLAY_INTENT, [all, ticks, wantI]);
      for (const j of differ) if (wantI[ids[j]]) out[j].detail = diffDetail(await appFrame(page, j, out[j].bad[0]), frames[ids[j]].frames, out[j].bad[0]);
    }
    return out;
  } finally { await bare.close(); }
}
const around = (i) => [i - 1, i, i + 1];
const appFrame = (page, j, i) => page.evaluate(([j, i]) => Array.from(window.__orbs[j].__frames[i] || []), [j, i]);
/* the same rasteriser on both sides, so the frames match exactly; a channel within 4 is still counted the same in the detail (the
   lab's board comparison, tests/lab/board.mjs: pixelmatch's threshold 0.015, a step of 4 levels) */
function diffDetail(app, bare, i) {
  const differ = (a, b) => { if (!a || !b || a.length !== b.length) return Infinity; let n = 0; for (let k = 0; k < a.length; k += 4) if (Math.abs(a[k] - b[k]) > 4 || Math.abs(a[k + 1] - b[k + 1]) > 4 || Math.abs(a[k + 2] - b[k + 2]) > 4 || Math.abs(a[k + 3] - b[k + 3]) > 4) n++; return n; };
  const at = differ(app, bare[i] && bare[i].d), before = differ(app, bare[i - 1] && bare[i - 1].d), after = differ(app, bare[i + 1] && bare[i + 1].d);
  if (at === Infinity) return `a canvas of another size than the bare orb's at frame ${i + 1}`;
  if (before === 0 && at > 0) return `frame ${i + 1} shows the bare orb's frame before it (a stale draw)`;
  if (after === 0 && at > 0) return `frame ${i + 1} shows the bare orb's next frame (an extra update)`;
  return `${at} px differ from the bare orb's at frame ${i + 1}` + (at === 0 ? ' (all within 4 of 255)' : '');
}

/** a short hash of a state's frames (FNV-1a over their numbers) */
function hashOf(S) { let x = 0x811c9dc5; for (const c of JSON.stringify(S)) x = Math.imul(x ^ c.charCodeAt(0), 0x01000193) >>> 0; return x.toString(16).padStart(8, '0'); }

async function checkRow(browser, origin, row) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, reducedMotion: 'no-preference' });
  await ctx.clock.install({ time: 0 });
  /* the orbs' idle life draws on Math.random: seeded, so with the page's time moved only between settled steps the run is exact */
  await ctx.addInitScript(`window.__frameStats = ${frameStats}; window.__orbLimits = ${JSON.stringify(LIMITS)};`);
  await ctx.addInitScript(OBSERVERS);
  await ctx.addInitScript(ORB_RECORDER);
  /* every CSS transition, CSS animation and Web Animation with an end is finished as it starts: they run on real time, and a size read
     half way through one (a ResizeObserver's) would differ run to run. The state is drawn at its ends, as story.ts `settled` does */
  await ctx.addInitScript(() => {
    const end = (a) => { try { if (Number.isFinite(a.effect?.getComputedTiming().endTime ?? Infinity)) a.finish(); } catch { /* left as it is */ } };
    for (const t of ['transitionrun', 'animationstart']) addEventListener(t, (e) => { for (const a of e.target.getAnimations?.() ?? []) end(a); }, true);
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (...args) { const a = animate.apply(this, args); queueMicrotask(() => end(a)); return a; };
  });
  await ctx.addInitScript(() => { let a = 0x9e3779b9; Math.random = () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; });
  const page = await ctx.newPage();
  const errors = [], net = { n: 0, seq: 0, open: new Set() };
  page.on('request', (r) => { net.n++; net.seq++; net.open.add(r.url()); if (/fonts\.(googleapis|gstatic)\.com/.test(r.url())) errors.push('fetched a font from Google: ' + r.url()); });
  for (const e of ['requestfinished', 'requestfailed']) page.on(e, (r) => { net.n--; net.open.delete(r.url()); });
  const run = (ms) => step(page, net, ms);
  try {
    await page.clock.pauseAt(1000);
    /* the page's own clock (performance.now, frame times) counts the real time from install to pause: bring it to 2000 exactly */
    await page.goto('data:text/html,');
    const t0 = await page.evaluate(() => performance.now());
    if (t0 >= 2000) throw new Error('the clock ran ' + t0 + ' ms before it paused');
    await page.clock.runFor(2000 - t0);
    await page.clock.setSystemTime(3000);
    await page.goto(origin + '/lab.html?frame=1&orbs=main&story=' + encodeURIComponent(row.story) + '&state=' + encodeURIComponent(row.state) + '&preset=catalog', { waitUntil: 'domcontentloaded' });
    for (let i = 0; i < 400 && !(await page.evaluate(() => document.documentElement.dataset.labReady).catch(() => null)); i++) await run(50);
    const ready = await page.evaluate(() => document.documentElement.dataset.labReady);
    if (ready !== '1') {
      /* say why: the lab frame keeps what the state's setup threw (frame.ts `fail`) */
      const why = await page.evaluate(() => String(window.__labError || '').split('\n')[0].slice(0, 300) || `nothing thrown; page time ${performance.now()} ms`).catch((e) => String(e.message));
      return { orbs: 0, findings: [], error: 'the state never finished drawing: ' + why };
    }
    await run(300);
    const orbs = await page.evaluate(SETUP, [MAX_ORBS, ORB_REST_SURFACES, ORB_REST_REACTIONS]);
    if (!orbs.length) return { orbs: 0, findings: [] };
    await run(1500);
    const S = [];
    for (let i = 0; i < FRAMES; i++) { await run(STEP); S.push(await page.evaluate(STAT, [1.5 + (i + 1) * STEP / 1000, i])); }
    const bare = await bareRender(ctx, origin, page, S);
    const inexact = bare.map((b, j) => (b.exact ? null : { el: orbs[j].el, why: b.why, differ: b.bad.length })).filter(Boolean);
    return { orbs: orbs.length, hash: hashOf(S), inexact, findings: [...judge(orbs, S, bare), ...errors.map((e) => ({ check: 'errors', el: '', msg: e }))] };
  } finally { await ctx.close(); }
}

build();
rmSync(REPORT, { recursive: true, force: true });
mkdirSync(REPORT, { recursive: true });
const srv = await serve();
const t0 = Date.now();
let browser = await chromium.launch();
let rows;
{
  const p = await browser.newPage();
  await p.goto(srv.origin + '/lab.html?manifest=1');
  await p.waitForFunction(() => window.__labManifest, null, { timeout: 30000 });
  rows = await p.evaluate(() => window.__labManifest);
  await p.close();
}
rows = rows.filter((r) => (!STORY || r.story === STORY || r.story.includes(STORY)) && (!STATE || r.state === STATE || r.state.includes(STATE))).filter((r, k) => k % SHARDS === SHARD - 1);
console.log(`lab:orbs: ${rows.length} states${SHARDS > 1 ? ` (shard ${SHARD} of ${SHARDS})` : ''}, ${FRAMES} frames of ${STEP} ms each after 1.5 s, ${JOBS} at a time`);
const findings = [], hashes = {}, inexact = [];
let withOrbs = 0, followed = 0, done = 0;
const queue = [...rows];
await Promise.all(Array.from({ length: Math.max(1, JOBS) }, async () => {
  while (queue.length) {
    const row = queue.shift();
    if (!browser.isConnected()) browser = await chromium.launch();
    let r;
    try { r = await checkRow(browser, srv.origin, row); } catch (e) { r = { orbs: 0, findings: [], error: String(e.message).split('\n')[0] }; }
    if (r.error) findings.push({ area: row.area, check: 'errors', story: row.story, state: row.state, el: '', msg: 'lab:orbs: ' + r.error });
    if (r.orbs) { withOrbs++; followed += r.orbs; hashes[row.story + ' / ' + row.state] = r.hash; }
    for (const x of r.inexact || []) inexact.push({ story: row.story, state: row.state, ...x });
    for (const f of r.findings) {
      const a = (row.allow || {})[f.check];
      if (typeof a === 'string' || (a && f.el.includes(a.el))) continue;
      findings.push({ area: row.area, story: row.story, state: row.state, ...f });
    }
    if (++done % 25 === 0 || done === rows.length) console.log(`  ${done}/${rows.length}  (${withOrbs} with orbs, ${findings.length} findings)`);
  }
}));
await browser.close().catch(() => {});
await srv.close();
const byCheck = {};
for (const f of findings) byCheck[f.check] = (byCheck[f.check] ?? 0) + 1;
writeFileSync(join(REPORT, 'inexact.json'), JSON.stringify(inexact, null, 1));   /* orbs with no exact bare render, and why (a finding names any other than the runtime's schedule) */
writeFileSync(join(REPORT, 'hashes.json'), JSON.stringify(hashes, null, 1));   /* each state's frames, to compare two runs */
writeFileSync(join(REPORT, 'summary.json'), JSON.stringify({ generated: new Date().toISOString(), seconds: Math.round((Date.now() - t0) / 1000), states: rows.length, withOrbs, frames: FRAMES, failures: findings.length, byCheck, followed, inexact: inexact.length, findings }, null, 1));
console.log(`lab:orbs: ${findings.length} findings in ${withOrbs} states with orbs, ${inexact.length} of ${followed} orbs with no exact bare render (${Math.round((Date.now() - t0) / 1000)} s)`, byCheck);
