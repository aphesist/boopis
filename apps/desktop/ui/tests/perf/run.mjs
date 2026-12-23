/* The perf harness: the same scenarios in a real WebKitGTK webview (under Xvfb) and in Chromium (Playwright), frame times
   from requestAnimationFrame deltas. `pnpm perf:webkit -- --help` for the options. See README.md. */
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, serve, startServers, OUT } from '../lib.mjs';
import { VARIANTS } from './variants.mjs';
import { chromiumCpu } from './cpu.mjs';
import { JOURNEYS, runJourneys } from './journey-run.mjs';

const require = createRequire(import.meta.url);
void require;
const HERE = dirname(fileURLToPath(import.meta.url));
/* the in-page code: the scenarios and the frame recorder, then the journey instruments and the journeys; J15's rest pass gets a
   copy that sets the flag for its counters before anything boots */
const SCENARIOS_JS = join(OUT, 'perf', '.inpage.js'), REST_JS = join(OUT, 'perf', '.inpage-rest.js');
mkdirSync(join(OUT, 'perf'), { recursive: true });
const inpage = ['scenarios.js', 'snap.js', 'journeys.js', 'journey-rest.js', 'journey-list.js'].map((f) => readFileSync(join(HERE, f), 'utf8')).join('\n');
writeFileSync(SCENARIOS_JS, inpage);
writeFileSync(REST_JS, 'window.__perfRestPass = true;\n' + inpage);
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf('--' + k); return i < 0 ? d : (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : true); };
if (opt('help', false)) {
  console.log(`node tests/perf/run.mjs [options]
  --engines webkit-cpu,webkit,chromium
                                webkit-cpu: WebKitGTK as the owner runs it (WEBKIT_DISABLE_DMABUF_RENDERER=1: CPU painting, no GL);
                                webkit: WebKitGTK's default (GL compositing; llvmpipe under Xvfb); chromium: Playwright's Chromium
                                (default: webkit-cpu,webkit,chromium; also webkit-shm = WEBKIT_DMABUF_RENDERER_FORCE_SHM=1,
                                webkit-nocomp = WEBKIT_DISABLE_COMPOSITING_MODE=1)
  --scenarios a,b               idle,idle-bots,dock-morph,dock-magnify,dock-keys,dock-session,create-bot,tab-switch,resize (default: all but
                                idle-bots); -load: the same with a 30 ms task every 200 ms; -stall: one 30 ms task 70 ms into each animation.
                                Stale for the v7 dock: dock-pages (and its -load, -stall) call the removed goPage; dock-morph (and its -load,
                                -stall) ask for 'minimal', which the v7 dock treats as 'normal'
  --variants baseline,orbs-static  one candidate cause off at a time (${Object.keys(VARIANTS).join(', ')})
  --repeat N                    runs per cell; the median of each statistic is reported (default 1)
  --scale 2                     device pixel ratio: GDK_SCALE for WebKitGTK, deviceScaleFactor for Chromium (default 2, the owner's laptop)
  --width 1800 --height 1125   window in CSS pixels (the owner's Hyprland window at scale 1.6: GTK3 renders at 2x)
  --dist DIR                    serve this dist-e2e instead of the working tree's (a build of an earlier commit, for a before-and-after)
  --display real                run WebKitGTK on the session's own display (a window opens), not under Xvfb: for a machine with a GPU
  --env K=V,K2=V2               extra environment for WebKitGTK (on top of the engine's), e.g. BOOPIS_RENDERER is not read here: use
                                the WebKit variables themselves
  --python /usr/bin/python3     the interpreter that has gi and WebKit2 4.1 (default /usr/bin/python3.12; Arch: /usr/bin/python)
  --query orbs=main             query string for the page (orbs=main keeps the orbs on the main thread, orbs=worker insists on the worker)
  --motion full|dip|none        force a form of the motion; without it a page gets what the host gives a window painted that way
                                (a layout move in one frame on webkit-cpu and webkit-nocomp, the full motion elsewhere)
  --probe                       also measure main-thread work per frame with a message-channel probe (WebKitGTK reports no task time);
                                it perturbs the frame times, so run it apart from the fps numbers
  --journeys                    the journeys J1-J16 (PLAN.md section 5), each in a fresh page; same as --scenarios j1,...,j16
  --passes timing,sample        journeys only: timing (frames, long tasks, scroll; --repeat times), rest (J15's G4, its counters and the
                                orb worker wrapped, with the orbs drifting and with orbs-static), sample (mover positions per
                                frame, the animation and scroller audits), strip (frame strips), probe (WebKitGTK long tasks from the
                                busy probe), reduced (Chromium, prefers-reduced-motion: reduce, positions per frame)
  --strips DIR                  where the strip pass writes <engine>/<journey>.jpg
  --out FILE                    journeys only: the trimmed JSON (default test-results/perf/journeys-<engine>.json per engine)
  --label name                  tag for the JSON written to test-results/perf/
  --json                        print JSON only`);
  process.exit(0);
}
const engines = String(opt('engines', 'webkit-cpu,webkit,chromium')).split(',');
const WEBKIT_ENV = { 'webkit-cpu': { WEBKIT_DISABLE_DMABUF_RENDERER: '1' }, webkit: {}, 'webkit-shm': { WEBKIT_DMABUF_RENDERER_FORCE_SHM: '1' }, 'webkit-nocomp': { WEBKIT_DISABLE_COMPOSITING_MODE: '1' } };
const scenarios = opt('journeys', false) ? JOURNEYS : String(opt('scenarios', 'idle,dock-morph,dock-magnify,dock-keys,dock-session,create-bot,tab-switch,resize')).split(',');
const variants = String(opt('variants', 'baseline')).split(',');
const repeat = +opt('repeat', 1), scale = +opt('scale', 2), W = +opt('width', 1800), H = +opt('height', 1125);
const label = String(opt('label', 'run'));
const realDisplay = opt('display', 'xvfb') === 'real';
const PYTHON = String(opt('python', '/usr/bin/python3.12'));
const EXTRA_ENV = Object.fromEntries(String(opt('env', '')).split(',').filter(Boolean).map((kv) => kv.split(/=(.*)/s).slice(0, 2)));
const profileOf = opt('profile', null);
const PROBE = !!opt('probe', false);   /* a scenario to CPU-profile in Chromium */
function printProfile(p, name) {
  const self = new Map(), byId = new Map(p.nodes.map((n) => [n.id, n]));
  p.samples.forEach((id, i) => { const n = byId.get(id), f = n.callFrame, k = `${f.functionName || '(anon)'} ${f.url.split('/').pop()}:${f.lineNumber + 1}`; self.set(k, (self.get(k) || 0) + (p.timeDeltas[i] || 0)); });
  /* a native that forces style or layout (getPropertyValue, getBoundingClientRect, getClientRects, offset*) is charged to the page function that called it */
  const parent = new Map(); for (const n of p.nodes) for (const c of n.children || []) parent.set(c, n.id);
  const FORCERS = /^(getPropertyValue|getBoundingClientRect|getClientRects|getComputedStyle|querySelectorAll|matches|closest|focus|animate)$/;
  const callers = new Map();
  p.samples.forEach((id, i) => { const n = byId.get(id); if (!FORCERS.test(n.callFrame.functionName)) return; const q = byId.get(parent.get(id)); if (!q) return; const f = q.callFrame, k = `${n.callFrame.functionName} <- ${f.functionName || '(anon)'} ${f.url.split('/').pop()}:${f.lineNumber + 1}:${f.columnNumber + 1}`; callers.set(k, (callers.get(k) || 0) + (p.timeDeltas[i] || 0)); });
  const total = [...self.values()].reduce((a, b) => a + b, 0);
  console.log(`-- forced style/layout calls by caller (ms)`);
  for (const [k, v] of [...callers.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12)) console.log(String((v / 1000).toFixed(1)).padStart(8) + ' ms  ' + k);
  console.log(`\n-- CPU profile of ${name}: top self time (of ${(total / 1000).toFixed(0)} ms sampled)`);
  for (const [k, v] of [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 18)) console.log(String((v / 1000).toFixed(1)).padStart(8) + ' ms  ' + k);
}
const KEYS = ['layoutMsPerFrame', 'styleMsPerFrame', 'taskMsPerFrame', 'busyMsPerFrame', 'layouts', 'styleRecalcs', 'p50', 'p95', 'p99', 'max', 'over8', 'over16', 'over33', 'fps', 'scriptMsPerFrame', 'canvasClears', 'blankOrbFrames', 'frames', 'compFrames', 'compGapsOver25', 'compMaxGap'];
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

/* --dist DIR serves another build of the UI (a `dist-e2e` of an earlier commit) with this harness, for a before-and-after */
const distArg = opt('dist', null) ? resolve(String(opt('dist'))) : null;
/* the same mounts as startServers: the mock provider replays /__frames/, taken from the build's own tree when it has one */
const ownFrames = distArg && join(distArg, '..', 'tests', 'fixtures', 'frames');
const srv = distArg ? await serve({ '/': distArg, '/__frames/': existsSync(ownFrames) ? ownFrames : join(OUT, '..', 'tests', 'fixtures', 'frames') }) : await startServers();
const url = srv.origin + '/index.html' + (opt('query', false) ? '?' + opt('query', '') : '');     /* e.g. --query orbs=main: the main-thread orbs in a build that can use the worker */
const at = (...more) => { const q = more.filter(Boolean).join('&'); return q ? url + (url.includes('?') ? '&' : '?') + q : url; };
const PAINT = { 'webkit-cpu': 'paint=cpu', 'webkit-nocomp': 'paint=cpu' }, MOTION = opt('motion', false) ? 'motion=' + String(opt('motion')) : '';
const scenariosSrc = readFileSync(SCENARIOS_JS, 'utf8');
const results = {};   /* engine -> variant -> scenario -> stats */

/* async on purpose: the static server runs in this process, and a blocking spawn would starve the page it has to serve */
/* x: a journey cell's extras: mode (timing, sample, strip), probe, query (the page's query string), ready (a boot condition), grab */
async function webkitOnce(eng, variant, names, tmp, x = {}) {
  const v = VARIANTS[variant] ?? {};
  const page = at(x.query, PAINT[eng], MOTION);
  const py = [PYTHON, join(HERE, 'webkit-runner.py'), '--url', page, '--scenarios', names.join(','), '--scenarios-js', x.rest ? REST_JS : SCENARIOS_JS,
    '--width', String(W), '--height', String(H), '--out', tmp, '--timeout', String(x.timeout || 400)];
  const args = realDisplay ? py.slice(1) : ['-a', '-s', `-screen 0 ${W * scale}x${H * scale}x24`, ...py];
  if (x.ready) args.push('--ready', x.ready);
  if (x.grab) args.push('--grab', `${W * scale}x${H * scale}+0+0`, '--grab-clock', ...(x.early ? ['--grab-early'] : []));
  if (v.css) { writeFileSync(tmp + '.css', v.css); args.push('--css', tmp + '.css'); }
  const pre = (PROBE || x.probe ? 'window.__perf.useProbe = true;\n' : '') + (x.mode ? `window.__perf.mode = '${x.mode}';\n` : '');
  if (v.js || pre) { writeFileSync(tmp + '.js', pre + (v.js || '')); args.push('--js', tmp + '.js'); }
  rmSync(tmp, { force: true });
  const stderr = await new Promise((done) => {
    const env = { ...process.env, NO_AT_BRIDGE: '1', ...(realDisplay ? {} : { GDK_SCALE: String(scale), GDK_DPI_SCALE: '1' }), ...WEBKIT_ENV[eng], ...EXTRA_ENV };
    const child = spawn(realDisplay ? PYTHON : 'xvfb-run', args, { env, stdio: ['ignore', 'ignore', 'pipe'] });
    let err = ''; child.stderr.on('data', (d) => { err = (err + d).slice(-2000); });
    const t = setTimeout(() => child.kill('SIGKILL'), (x.timeout || 400) * 1000 + 50000);
    child.on('close', () => { clearTimeout(t); done(err); });
  });
  if (!existsSync(tmp)) throw new Error('WebKitGTK run produced nothing: ' + stderr.slice(-600));
  const j = JSON.parse(readFileSync(tmp, 'utf8'));
  return j;
}
async function chromiumOnce(browser, variant, names, x = {}) {
  const v = VARIANTS[variant] ?? {};
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: scale, reducedMotion: x.reduced ? 'reduce' : 'no-preference' });
  const screencast = { format: 'jpeg', quality: 80, maxWidth: W, maxHeight: H, everyNthFrame: 1 };
  const page = await ctx.newPage();
  const cdp0 = await ctx.newCDPSession(page), shots = [];
  cdp0.on('Page.screencastFrame', (f) => {
    shots.push({ t: f.metadata.timestamp * 1000, data: f.data });
    cdp0.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
  });
  await page.addInitScript(() => { window.__perfPost = () => {}; });
  await page.exposeFunction('__perfNative', async (op, args) => {
    if (op === 'resize') {
      for (let i = 1; i <= args.steps; i++) { await page.setViewportSize({ width: Math.round(args.from + (args.to - args.from) * i / args.steps), height: H }); await page.waitForTimeout(args.ms); }
    }
    /* a mouse-wheel gesture Chromium synthesises itself, per frame, at the notches' speed (Playwright's wheel steps are not animated) */
    if (op === 'wheel') {
      await page.mouse.move(args.x, args.y);
      const speed = Math.round(Math.abs(args.dy) * 1000 / args.ms);
      await cdp0.send('Input.synthesizeScrollGesture', { x: args.x, y: args.y, yDistance: -args.dy * args.steps, speed, gestureSourceType: 'mouse', preventFling: true });
    }
    if (op === 'cpu') return chromiumCpu(browser);
    if (op === 'strip' && args.on) await cdp0.send('Page.startScreencast', screencast);
    if (op === 'strip' && !args.on) await cdp0.send('Page.stopScreencast');
  });
  await page.addInitScript({ content: x.rest ? 'window.__perfRestPass = true;\n' + scenariosSrc : scenariosSrc });
  if (x.early) await cdp0.send('Page.startScreencast', screencast);   /* J1's strip starts before the page loads */
  page.on('pageerror', (e) => console.error('pageerror', e.message));
  await page.goto(at(x.query, MOTION));
  const booted = () => window.__hx && document.querySelector('#hx-dock .k7-dock__row') && !document.getElementById('hx-app').classList.contains('is-booting');
  await page.waitForFunction(x.ready || booted, null, { timeout: 30000 });
  if (v.css) await page.addStyleTag({ content: v.css });
  if (v.js) await page.evaluate((s) => (0, eval)(s), v.js);
  if (PROBE || x.probe) await page.evaluate(() => { window.__perf.useProbe = true; });
  if (x.mode) await page.evaluate((m) => { window.__perf.mode = m; }, x.mode);
  await page.waitForTimeout(1500);
  const out = { engine: 'chromium ' + browser.version(), scenarios: {}, info: await page.evaluate(() => window.__perf.info()) };
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Performance.enable');
  const metrics = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
  for (const n of names) {
    /* Chromium only: how the frame splits into layout, style recalculation and script (seconds from CDP, here in ms per frame) */
    const profiling = profileOf === n;
    const journey = JOURNEYS.includes(n);
    if (!journey) await page.evaluate(() => window.__perf.reset());
    if (profiling) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 200 }); await cdp.send('Profiler.start'); }
    const m0 = await metrics();
    /* compositor frames actually drawn (viz's DrawAndSwap), for the loaded scenarios: a main thread stuck in a long task cannot
       stop a compositor-driven animation from drawing, and cannot help a script-driven one */
    const tracing = /-(load|stall)$/.test(n);
    const events = [];
    if (tracing) { cdp.on('Tracing.dataCollected', (e) => events.push(...e.value)); await cdp.send('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { includedCategories: ['viz', 'cc'] } }); }
    const r = journey ? await page.evaluate((x) => window.__perf.run(x).catch((e) => ({ name: x, error: String(e && e.stack || e) })), n)
      : await page.evaluate((x) => { const sc = window.__perf.scenarios[x]; window.__perf.loadOn = !!sc.load; return window.__perf.record(sc.run).then((q) => { window.__perf.loadOn = false; return Object.assign(q, { name: x }); }); }, n);
    const m1 = await metrics();
    if (tracing) {
      const done = new Promise((res) => cdp.once('Tracing.tracingComplete', res));
      await cdp.send('Tracing.end'); await done;
      const ts = events.filter((e) => e.name === 'Display::DrawAndSwap' && e.ph === 'X' || e.name === 'Display::DrawAndSwap' && e.ph === 'B').map((e) => e.ts / 1000).sort((a, b) => a - b);
      const gaps = []; for (let i = 1; i < ts.length; i++) gaps.push(ts[i] - ts[i - 1]);
      const busy = gaps.filter((g) => g < 100);       /* a gap past 100 ms is the page being idle between two animations */
      r.compFrames = ts.length; r.compGapsOver25 = busy.filter((g) => g > 25).length; r.compMaxGap = +Math.max(0, ...busy).toFixed(1);
    }
    const per = (k) => +(((m1[k] - m0[k]) * 1000) / Math.max(1, r.frames)).toFixed(2);
    Object.assign(r, { layoutMsPerFrame: per('LayoutDuration'), styleMsPerFrame: per('RecalcStyleDuration'), taskMsPerFrame: per('TaskDuration'), layouts: Math.round((m1.LayoutCount - m0.LayoutCount) / Math.max(1, r.frames) * 100) / 100, styleRecalcs: Math.round((m1.RecalcStyleCount - m0.RecalcStyleCount) / Math.max(1, r.frames) * 100) / 100 });
    if (profiling) { const { profile } = await cdp.send('Profiler.stop'); printProfile(profile, n); }
    out.scenarios[n] = r;
  }
  out.info.after = await page.evaluate(() => window.__perf.info());
  if (shots.length) out.shots = shots;
  await ctx.close();
  return out;
}

const browser = engines.includes('chromium') ? await chromium.launch({ args: ['--enable-precise-memory-info'] }) : null;
if (scenarios.every((n) => JOURNEYS.includes(n))) {
  await runJourneys({ engines, variants, names: scenarios, repeat, opt, W, H, scale, OUT, PYTHON, webkitOnce, chromiumOnce: (v, n, x) => chromiumOnce(browser, v, n, x) });
  if (browser) await browser.close();
  await srv.close();
  process.exit(0);
}
const infos = {};
for (const eng of engines) {
  results[eng] = {};
  for (const variant of variants) {
    const runs = [];
    for (let i = 0; i < repeat; i++) {
      process.stderr.write(`[${eng}] ${variant} run ${i + 1}/${repeat}\n`);
      const tmp = join(OUT, 'perf', `.tmp-${eng}-${variant}.json`);
      runs.push(eng.startsWith('webkit') ? await webkitOnce(eng, variant, scenarios, tmp) : await chromiumOnce(browser, variant, scenarios));
    }
    infos[eng] = runs[0].engine;
    results[eng][variant] = {};
    for (const n of scenarios) {
      const cell = {};
      for (const k of KEYS) { const vals = runs.map((r) => r.scenarios[n]?.[k]).filter((x) => typeof x === 'number'); if (vals.length) cell[k] = +median(vals).toFixed(1); }
      if (runs.some((r) => r.scenarios[n]?.error)) cell.error = runs.find((r) => r.scenarios[n]?.error).scenarios[n].error.split('\n')[0];
      results[eng][variant][n] = cell;
    }
    results[eng][variant]._info = runs[0].info;
  }
}
if (browser) await browser.close();
await srv.close();
const file = join(OUT, 'perf', `${label}.json`);
writeFileSync(file, JSON.stringify({ when: new Date().toISOString(), scale, W, H, repeat, infos, results }, null, 1));
if (opt('json', false)) { console.log(JSON.stringify(results)); process.exit(0); }
const pad = (s, n) => String(s).padEnd(n), lpad = (s, n) => String(s).padStart(n);
for (const eng of engines) {
  console.log(`\n== ${infos[eng]} · dpr ${scale} · ${W}x${H} ==`);
  for (const variant of variants) {
    console.log(`-- ${variant}   (orbs ${results[eng][variant]._info?.orbMode ?? 'main'}, live ${results[eng][variant]._info?.live}, canvas px ${results[eng][variant]._info?.canvasPx}, quality ${results[eng][variant]._info?.quality})`);
    console.log(pad('scenario', 14) + ['p50', 'p95', 'p99', 'max', '>8.3', '>16.7', '>33.4', 'fps', 'js/frm', 'busy/frm', 'comp>25', 'compMax'].map((h) => lpad(h, 9)).join(''));
    for (const n of scenarios) {
      const c = results[eng][variant][n];
      if (c.layoutMsPerFrame != null) console.log(pad('', 14) + `  chromium per frame: layout ${c.layoutMsPerFrame} ms (${c.layouts}x), style ${c.styleMsPerFrame} ms (${c.styleRecalcs}x)`);
      console.log(pad(n, 14) + [c.p50, c.p95, c.p99, c.max, c.over8, c.over16, c.over33, c.fps, c.scriptMsPerFrame, c.taskMsPerFrame ?? c.busyMsPerFrame, c.compGapsOver25, c.compMaxGap].map((x) => lpad(x ?? '-', 9)).join('') + (c.error ? '  ERR ' + c.error : ''));
    }
  }
}
console.log('\nwritten', file);
