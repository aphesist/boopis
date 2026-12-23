/* The journeys' passes (run.mjs --journeys): each journey in a fresh page per pass and repeat, the medians of the timing runs,
   the sample run's mover and audit data trimmed, J15's rest runs, and the frame strips. See README.md, "Journeys". */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const JOURNEYS = Array.from({ length: 16 }, (_, i) => 'j' + (i + 1));
const QUERY = { j12: 'firstrun=welcome' };
const READY = { j12: "!!document.querySelector('.hx-first-run [data-setup]')" };
const TIMEOUT = { j15: 240 };
const median = (a) => { const s = a.filter((x) => typeof x === 'number').sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
const KEYS = ['frames', 'p50', 'p95', 'p99', 'max', 'over16', 'over20', 'pctOver', 'overMs', 'fps', 'scriptMsPerFrame', 'taskMsPerFrame', 'layoutMsPerFrame',
  'styleMsPerFrame', 'interactiveMs', 'wallMs'];
const firstLines = (e) => String(e).split('\n').slice(0, 2).join(' ');

/* a minified position (file.js:line:col) to its source file and line, through the build's source maps. source-map-js comes with
   Vite (through PostCSS); without it the attribution would be guesswork, so it stops the run */
let Consumer = null;
const maps = new Map();
function consumer() {
  if (Consumer) return Consumer;
  try {
    const fromVite = createRequire(createRequire(import.meta.url).resolve('vite'));
    Consumer = createRequire(fromVite.resolve('postcss'))('source-map-js').SourceMapConsumer;
  } catch (e) { throw new Error('source-map-js was not found through vite and postcss (pnpm install?): ' + e.message); }
  return Consumer;
}
function origin(pos, dist) {
  const m = pos.match(/^(.+\.js):(\d+):(\d+)/);
  if (!m) return pos;
  const C = consumer(), file = join(dist, 'assets', m[1] + '.map');
  if (!existsSync(file)) return pos + ' (no source map)';
  if (!maps.has(m[1])) maps.set(m[1], new C(JSON.parse(readFileSync(file, 'utf8'))));
  const o = maps.get(m[1]).originalPositionFor({ line: +m[2], column: +m[3] - 1 });
  return o.source ? o.source.replace(/^.*?src\//, 'src/') + ':' + o.line + pos.slice(m[0].length) : pos;
}

function summarizeTiming(runs) {
  const ok = runs.filter((r) => r && !r.error);
  const out = { runs: ok.length };
  if (runs.some((r) => r && r.error)) out.error = firstLines(runs.find((r) => r && r.error).error);
  if (!ok.length) return out;
  for (const k of KEYS) { const v = median(ok.map((r) => r[k])); if (v !== null) out[k] = v; }
  out.long = ok[0].long ? { count: median(ok.map((r) => r.long && r.long.count)), max: median(ok.map((r) => r.long && r.long.max)) } : null;
  if (ok[0].g3) {
    out.g3 = { travel: ok[0].g3.travel };
    for (const k of ['frames', 'changed', 'sharePct', 'medianStep', 'maxStep', 'maxOverMedian']) out.g3[k] = median(ok.map((r) => r.g3 && r.g3[k]));
  }
  if (ok[0].note) out.note = ok[0].note;
  out.label = ok[0].label;
  return out;
}

/* G4 from the rest runs: the orbs' own scheduling apart from everything else, by the source file the maps name */
function summarizeRest(runs, dist) {
  const ok = runs.filter((r) => r && !r.error && r.g4);
  const out = { runs: ok.length };
  if (runs.some((r) => r && r.error)) out.error = firstLines(runs.find((r) => r && r.error).error);
  if (!ok.length) return out;
  const by = (r) => r.g4.by.map(([k, n]) => [k.replace(/(\S+\.js:\d+:\d+)/, (p) => origin(p, dist)), n]);
  const split = (r) => {
    const o = { orbs: { raf: 0, timers: 0, ports: 0 }, other: { raf: 0, timers: 0, ports: 0 } };
    for (const [k, n] of by(r)) o[/orb/i.test(k) ? 'orbs' : 'other'][k.startsWith('raf ') ? 'raf' : k.startsWith('port ') ? 'ports' : 'timers'] += n;
    return o;
  };
  out.g4 = { ms: ok[0].g4.ms, infiniteList: ok[0].g4.infiniteList, by: by(ok[0]).slice(0, 14) };
  for (const k of ['raf', 'timeouts', 'intervals', 'toWorker', 'fromWorker', 'ports', 'infinite', 'orbsInView']) out.g4[k] = median(ok.map((r) => r.g4[k]));
  for (const g of ['orbs', 'other']) out.g4[g] = Object.fromEntries(['raf', 'timers', 'ports'].map((k) => [k, median(ok.map((r) => split(r)[g][k]))]));
  out.g4.cpu = ok[0].g4.cpu ? Object.fromEntries(Object.keys(ok[0].g4.cpu).map((k) => [k, median(ok.map((r) => r.g4.cpu && r.g4.cpu[k]))])) : null;
  out.g4.drift = { mode: ok[0].g4.drift.mode };
  for (const k of ['workerFramesPerS', 'canvasesPerS', 'canvasesPerOrbPerS', 'drawsPerS', 'workerMsPerS', 'mainBusyMsPerS', 'idleGapMs', 'mainLong']) {
    out.g4.drift[k] = median(ok.map((r) => r.g4.drift[k]));
  }
  out.g4.drift.modes = [...new Set(ok.map((r) => r.g4.drift.mode))];
  return out;
}

export function summarizeSample(r) {
  if (!r || r.error) return { error: r ? firstLines(r.error) : 'no result' };
  /* the frame moves are kept only where a snap is possible (a move over 24 px), so a stored report can be judged again */
  const pick = (s) => ({ cls: s.cls, steps: s.steps, jump: s.jump, snapPx: s.snapPx, snapAt: s.snapAt, first: s.first, bursts: s.bursts, travel: s.travel,
    minOp: s.minOp, ...(s.jump > 24 && s.disp ? { disp: s.disp } : {}) });
  const segs = (r.segs || []).map((g) => ({ label: g.label, frames: g.frames, first: g.firstChange, land: g.land,
    movers: Object.fromEntries(Object.entries(g.movers).map(([m, s]) => [m, pick(s)])) }));
  const g2 = { minSteps: null, maxJump: 0, maxSnap: 0, worstSnap: null, maxFirst: null, snaps: [], pops: [], noChange: [] };
  for (const g of segs) {
    if (g.first === null) g2.noChange.push(g.label); else g2.maxFirst = Math.max(g2.maxFirst ?? 0, g.first);
    for (const [m, s] of Object.entries(g.movers)) {
      if (s.cls === 'still') { if (s.bursts > 0) g2.pops.push(g.label + ': ' + m + ' moved and came back'); continue; }
      g2.minSteps = g2.minSteps === null ? s.steps : Math.min(g2.minSteps, s.steps);
      g2.maxJump = Math.max(g2.maxJump, s.jump);
      if (s.snapPx > g2.maxSnap) { g2.maxSnap = s.snapPx; g2.worstSnap = g.label + ': ' + m + ' ' + s.snapPx + ' px at frame ' + s.snapAt; }
      if (s.cls === 'snapped' || s.cls === 'dipped') g2.snaps.push(g.label + ': ' + m + ' (' + s.travel + ' px)');
      if (s.bursts > 1) g2.pops.push(g.label + ': ' + m + ' x' + s.bursts);
    }
  }
  return { g2, segs, r1: (r.r1 || []).map((v) => ({ el: v.el, kind: v.kind, prop: v.prop, frames: v.frames })), r1ok: r.r1ok, r1filter: r.r1filter,
    r5: r.r5, reduced: r.reduced, frames: r.frames, note: r.note };
}

/* R10: per mover and input, whether it animated, dipped (an opacity dip with the position snapped) or snapped */
export const R10_METERS = ['progress'];
function summarizeReduced(r) {
  const s = summarizeSample(r);
  if (s.error) return s;
  const cls = { animated: [], dipped: [], snapped: [] };
  /* the one R10 exception (lead, 4 Dec): a meter steps to its value; only a mover named progress (.k7-progress__fill) */
  for (const g of s.segs) for (const [m, v] of Object.entries(g.movers)) if (cls[v.cls] && !(v.cls === 'snapped' && R10_METERS.includes(m))) cls[v.cls].push(g.label + ': ' + m);
  return { reduced: s.reduced, counts: Object.fromEntries(Object.entries(cls).map(([k, v]) => [k, v.length])), ...cls };
}

/* ~12 frames from the strip input on (or spread over a mark's span: J1's boot, J15's rest), labelled with their offset, one JPEG */
function makeStrip(eng, name, c, dir, PYTHON) {
  const mark = (c.r && c.r.marks || []).find((m) => m.strip);
  if (!mark) return { error: 'no strip mark' };
  const tmpd = c.tmp + '.frames'; rmSync(tmpd, { recursive: true, force: true }); mkdirSync(tmpd, { recursive: true });
  const spread = (list, n) => list.length <= n ? list : Array.from({ length: n }, (_, i) => list[Math.round(i * (list.length - 1) / (n - 1))]);
  const t1 = mark.epoch + (mark.span || 900);
  const frames = [];
  if (c.j.shots) {
    const inWin = c.j.shots.filter((f) => f.t >= mark.epoch - 40 && f.t <= t1);
    (mark.span ? spread(inWin, 12) : inWin.slice(0, 12)).forEach((f, i) => {
      const p = join(tmpd, i + '.jpg'); writeFileSync(p, Buffer.from(f.data, 'base64')); frames.push([Math.round(f.t - mark.epoch), p]);
    });
  } else if (existsSync(c.tmp + '.nut')) {
    const probe = ['-v', 'error', '-select_streams', 'v', '-show_entries', 'frame=pts_time', '-of', 'csv=p=0', c.tmp + '.nut'];
    const pts = execFileSync('ffprobe', probe, { encoding: 'utf8' }).trim().split('\n').map(Number);
    const all = pts.map((t, n) => [t * 1000, n]).filter(([t]) => t >= mark.epoch - 40 && t <= t1).map(([, n]) => n);
    if (!all.length) return { error: 'no grabbed frame in the window' };
    /* the grab is 30 fps and a WebKitGTK transition can outlast 12 of its frames: every second frame, about 800 ms */
    const idx = mark.span ? spread(all, 12) : all.filter((_, i) => i % 2 === 0).slice(0, 12);
    const sel = `select='${idx.map((n) => `eq(n\\,${n})`).join('+')}'`;
    execFileSync('ffmpeg', ['-v', 'error', '-i', c.tmp + '.nut', '-vf', sel, '-vsync', '0', '-start_number', '0', join(tmpd, '%d.jpg')]);
    idx.forEach((n, i) => frames.push([Math.round(pts[n] * 1000 - mark.epoch), join(tmpd, i + '.jpg')]));
  } else return { error: 'no frames recorded' };
  if (!frames.length) return { error: 'no frame changed in the window' };
  const out = join(dir, eng, name + '.jpg'); mkdirSync(dirname(out), { recursive: true });
  execFileSync(PYTHON, [join(HERE, 'strip.py'), out, name + ' ' + eng + ': ' + mark.label, ...frames.map(([t, p]) => (t >= 0 ? '+' : '') + t + ' ms=' + p)]);
  rmSync(tmpd, { recursive: true, force: true });
  return { file: relative(dir, out), frames: frames.length, input: mark.label, from: frames[0][0], to: frames[frames.length - 1][0] };
}

export async function runJourneys(o) {
  const passes = String(o.opt('passes', 'timing,sample')).split(','), stripsDir = o.opt('strips', null);
  const dist = o.opt('dist', null) || join(HERE, '..', '..', 'dist-e2e');   /* --dist: another build's source maps */
  if (passes.includes('rest')) consumer();   /* fail before an hour of runs, not after */
  for (const eng of o.engines) {
    const wk = eng.startsWith('webkit');
    const res = { when: new Date().toISOString(), engine: null, window: `${o.W}x${o.H} at ${o.scale}x`, repeat: o.repeat, passes, variants: {} };
    for (const variant of o.variants) {
      res.variants[variant] = {};
      for (const name of o.names) {
        const x0 = { query: QUERY[name], ready: READY[name], timeout: TIMEOUT[name] || 150 };
        const cell = async (x, v = variant) => {
          const tmp = join(o.OUT, 'perf', `.tmp-${eng}-${v}-${name}-${x.mode}.json`);
          try {
            const j = wk ? await o.webkitOnce(eng, v, [name], tmp, { ...x0, ...x }) : await o.chromiumOnce(v, [name], { ...x0, ...x });
            res.engine = j.engine;
            return { r: j.scenarios[name] || { error: 'no result' }, j, tmp };
          } catch (e) { return { r: { error: String(e && e.message || e).slice(0, 400) }, j: {}, tmp }; }
        };
        const say = (what) => process.stderr.write(`[${eng}] ${variant} ${name} ${what}\n`);
        const times = async (x, v) => {
          const runs = [];
          for (let i = 0; i < o.repeat; i++) { say(`${x.mode}${x.rest ? ' rest' : ''} ${v || ''} ${i + 1}/${o.repeat}`); runs.push((await cell(x, v)).r); }
          return runs;
        };
        const J = {};
        if (passes.includes('timing')) J.timing = summarizeTiming(await times({ mode: 'timing' }));
        /* J15's G4: the counters and the worker wrapper are on only here, with the orbs drifting and then still */
        if (passes.includes('rest') && name === 'j15') {
          J.rest = summarizeRest(await times({ mode: 'timing', rest: true }), dist);
          J.restPose = summarizeRest(await times({ mode: 'timing', rest: true }, 'orbs-rest'), dist);
          J.restStill = summarizeRest(await times({ mode: 'timing', rest: true }, 'orbs-static'), dist);
        }
        if (passes.includes('probe') && wk && name !== 'j1') {
          say('probe');
          const r = (await cell({ mode: 'timing', probe: true })).r;
          J.probe = r.error ? { error: r.error.slice(0, 200) } : { long: r.probeLong, longMax: r.probeLongMax, busyMsPerFrame: r.busyMsPerFrame };
        }
        if (passes.includes('sample') && name !== 'j1') { say('sample'); J.sample = summarizeSample((await cell({ mode: 'sample' })).r); }
        if (passes.includes('reduced') && !wk && name !== 'j1') { say('reduced'); J.reduced = summarizeReduced((await cell({ mode: 'sample', reduced: true })).r); }
        if (passes.includes('strip') && stripsDir) {
          say('strip');
          const c = await cell({ mode: 'strip', grab: wk, early: name === 'j1' });
          try { J.strip = c.r.error ? { error: c.r.error.slice(0, 200) } : makeStrip(eng, name, c, stripsDir, o.PYTHON); } catch (e) { J.strip = { error: String(e.message).slice(0, 200) }; }
          rmSync(c.tmp + '.nut', { force: true });
        }
        res.variants[variant][name] = J;
        const t = J.timing || {}, g2 = J.sample && J.sample.g2, g4 = J.rest && J.rest.g4;
        console.log(`${eng} ${variant} ${name}: p95 ${t.p95} max ${t.max} >20 ${t.over20} over% ${t.pctOver} long ${t.long ? t.long.count + '/' + t.long.max : 'unknown'}` +
          (t.g3 ? ` g3 ${t.g3.sharePct}% ${t.g3.maxOverMedian}x` : '') + (g4 ? ` g4 other raf ${g4.other.raf} timers ${g4.other.timers}` : '') +
          (g2 ? ` g2 steps>=${g2.minSteps} snap ${g2.maxSnap} jump ${g2.maxJump} first ${g2.maxFirst} snaps ${g2.snaps.length}` : '') + (t.error ? ' ERR ' + t.error.slice(0, 120) : ''));
      }
    }
    const file = String(o.opt('out', join(o.OUT, 'perf', 'journeys-<engine>.json'))).replace('<engine>', eng);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(res, null, 1));
    console.log('written', file);
  }
}
