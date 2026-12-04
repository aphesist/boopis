/* The journeys' passes (run.mjs --journeys): each journey in a fresh page per pass and repeat, the medians of the timing runs,
   the sample run's mover and audit data trimmed, and the frame strips. See README.md, "Journeys". */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const JOURNEYS = Array.from({ length: 16 }, (_, i) => 'j' + (i + 1));
const QUERY = { j12: 'firstrun=welcome' };
const READY = { j12: "!!document.querySelector('.hx-first-run [data-setup]')" };
const TIMEOUT = { j15: 240 };
const median = (a) => { const s = a.filter((x) => typeof x === 'number').sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
const KEYS = ['frames', 'p50', 'p95', 'p99', 'max', 'over16', 'over20', 'pctOver', 'fps', 'scriptMsPerFrame', 'taskMsPerFrame', 'layoutMsPerFrame', 'styleMsPerFrame', 'interactiveMs', 'wallMs'];

/* a minified position (file.js:line:col) to its source file and line, through the build's source maps; unknown stays as it was */
const maps = new Map();
function origin(pos, dist) {
  const m = pos.match(/^(.+\.js):(\d+):(\d+)/);
  if (!m) return pos;
  try {
    if (!maps.has(m[1])) {
      const require = createRequire(import.meta.url);
      const { SourceMapConsumer } = require(join(HERE, '..', '..', 'node_modules', '.pnpm', 'source-map-js@1.2.3', 'node_modules', 'source-map-js'));
      maps.set(m[1], new SourceMapConsumer(JSON.parse(readFileSync(join(dist, 'assets', m[1] + '.map'), 'utf8'))));
    }
    const o = maps.get(m[1]).originalPositionFor({ line: +m[2], column: +m[3] - 1 });
    return o.source ? o.source.replace(/^.*?src\//, 'src/') + ':' + o.line + pos.slice(m[0].length) : pos;
  } catch { return pos; }
}

function summarizeTiming(runs, dist) {
  const ok = runs.filter((r) => r && !r.error);
  const out = { runs: ok.length };
  if (runs.some((r) => r && r.error)) out.error = runs.find((r) => r && r.error).error.split('\n').slice(0, 2).join(' ');
  if (!ok.length) return out;
  for (const k of KEYS) { const v = median(ok.map((r) => r[k])); if (v !== null) out[k] = v; }
  if (ok[0].long) out.long = { count: median(ok.map((r) => r.long && r.long.count)), max: median(ok.map((r) => r.long && r.long.max)) };
  else out.long = null;
  if (ok[0].g3) { out.g3 = {}; for (const k of ['frames', 'changed', 'sharePct', 'medianStep', 'maxStep', 'maxOverMedian']) out.g3[k] = median(ok.map((r) => r.g3 && r.g3[k])); out.g3.travel = ok[0].g3.travel; }
  if (ok[0].g4) {
    out.g4 = { ...ok[0].g4 };
    for (const k of ['raf', 'timeouts', 'intervals', 'infinite', 'orbsInView']) out.g4[k] = median(ok.map((r) => r.g4 && r.g4[k]));
    /* the orbs' own scheduling (main-thread orbs, the worker's host) apart from everything else, by the source the maps name */
    const by = (r) => r.g4.by.map(([k, n]) => [k.replace(/(\S+\.js:\d+:\d+)/, (p) => origin(p, dist)), n]);
    const split = (r) => { const o = { orbs: { raf: 0, timers: 0 }, other: { raf: 0, timers: 0 } }; for (const [k, n] of by(r)) o[/orb/i.test(k) ? 'orbs' : 'other'][k.startsWith('raf ') ? 'raf' : 'timers'] += n; return o; };
    for (const g of ['orbs', 'other']) out.g4[g] = { raf: median(ok.map((r) => split(r)[g].raf)), timers: median(ok.map((r) => split(r)[g].timers)) };
    out.g4.by = by(ok[0]).slice(0, 14);
    if (ok[0].g4.drift) { out.g4.drift = { ...ok[0].g4.drift }; for (const k of ['workerFramesPerS', 'canvasesPerS', 'drawsPerS', 'workerMsPerS', 'postsToWorker', 'mainBusyMsPerS', 'mainLong']) out.g4.drift[k] = median(ok.map((r) => r.g4.drift && r.g4.drift[k])); }
  }
  if (ok[0].note) out.note = ok[0].note;
  out.label = ok[0].label;
  return out;
}

function summarizeSample(r) {
  if (!r || r.error) return { error: r ? String(r.error).split('\n').slice(0, 2).join(' ') : 'no result' };
  const segs = (r.segs || []).map((g) => ({ label: g.label, frames: g.frames, first: g.firstChange, movers: Object.fromEntries(Object.entries(g.movers).map(([m, s]) => [m, { cls: s.cls, steps: s.steps, jump: s.jump, first: s.first, bursts: s.bursts, travel: s.travel, minOp: s.minOp }])) }));
  const g2 = { minSteps: null, maxJump: 0, maxFirst: null, snaps: [], pops: [], noChange: [] };
  for (const g of segs) {
    if (g.first === null) g2.noChange.push(g.label); else g2.maxFirst = Math.max(g2.maxFirst ?? 0, g.first);
    for (const [m, s] of Object.entries(g.movers)) {
      if (s.cls === 'still') { if (s.bursts > 0) g2.pops.push(g.label + ': ' + m + ' moved and came back'); continue; }
      g2.minSteps = g2.minSteps === null ? s.steps : Math.min(g2.minSteps, s.steps);
      g2.maxJump = Math.max(g2.maxJump, s.jump);
      if (s.cls === 'snapped' || s.cls === 'dipped') g2.snaps.push(g.label + ': ' + m + ' (' + s.travel + ' px)');
      if (s.bursts > 1) g2.pops.push(g.label + ': ' + m + ' x' + s.bursts);
    }
  }
  return { g2, segs, r1: (r.r1 || []).map((v) => ({ el: v.el, kind: v.kind, prop: v.prop, frames: v.frames })), r1ok: r.r1ok, r1filter: r.r1filter, r5: r.r5, reduced: r.reduced, frames: r.frames, note: r.note };
}

/* R10: per mover and input, whether it animated, dipped (an opacity dip with the position snapped) or snapped */
function summarizeReduced(r) {
  const s = summarizeSample(r);
  if (s.error) return s;
  const cls = { animated: [], dipped: [], snapped: [] };
  for (const g of s.segs) for (const [m, v] of Object.entries(g.movers)) if (cls[v.cls]) cls[v.cls].push(g.label + ': ' + m);
  return { reduced: s.reduced, counts: Object.fromEntries(Object.entries(cls).map(([k, v]) => [k, v.length])), snapped: cls.snapped, dipped: cls.dipped, animated: cls.animated };
}

/* ~12 frames from the strip input on, labelled with their offset, as one small JPEG */
function makeStrip(eng, name, c, dir, PYTHON) {
  const mark = (c.r && c.r.marks || []).find((m) => m.strip);
  if (!mark) return { error: 'no strip mark' };
  const tmpd = c.tmp + '.frames'; rmSync(tmpd, { recursive: true, force: true }); mkdirSync(tmpd, { recursive: true });
  const frames = [];
  if (c.j.shots) {
    const pick = c.j.shots.filter((f) => f.t >= mark.epoch - 40 && f.t <= mark.epoch + 900).slice(0, 12);
    pick.forEach((f, i) => { const p = join(tmpd, i + '.jpg'); writeFileSync(p, Buffer.from(f.data, 'base64')); frames.push([Math.round(f.t - mark.epoch), p]); });
  } else if (existsSync(c.tmp + '.nut')) {
    const pts = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v', '-show_entries', 'frame=pts_time', '-of', 'csv=p=0', c.tmp + '.nut'], { encoding: 'utf8' }).trim().split('\n').map(Number);
    const first = pts.findIndex((t) => t * 1000 >= mark.epoch - 40);
    if (first < 0) return { error: 'the grab ended before the input' };
    /* the grab is 30 fps and a WebKitGTK transition can outlast 12 of its frames: every second frame, about 800 ms */
    const idx = []; for (let n = first; n < pts.length && idx.length < 12; n += 2) idx.push(n);
    execFileSync('ffmpeg', ['-v', 'error', '-i', c.tmp + '.nut', '-vf', `select='${idx.map((n) => `eq(n\\,${n})`).join('+')}'`, '-vsync', '0', '-start_number', '0', join(tmpd, '%d.jpg')]);
    idx.forEach((n, i) => frames.push([Math.round(pts[n] * 1000 - mark.epoch), join(tmpd, i + '.jpg')]));
  } else return { error: 'no frames recorded' };
  if (!frames.length) return { error: 'no frame changed in the window' };
  const out = join(dir, eng, name + '.jpg'); mkdirSync(dirname(out), { recursive: true });
  execFileSync(PYTHON, [join(HERE, 'strip.py'), out, name + ' ' + eng + ': ' + mark.label, ...frames.map(([t, p]) => (t >= 0 ? '+' : '') + t + ' ms=' + p)]);
  rmSync(tmpd, { recursive: true, force: true });
  return { file: out, frames: frames.length, input: mark.label, from: frames[0][0], to: frames[frames.length - 1][0] };
}

export async function runJourneys(o) {
  const passes = String(o.opt('passes', 'timing,sample')).split(','), stripsDir = o.opt('strips', null);
  const dist = join(HERE, '..', '..', 'dist-e2e');
  for (const eng of o.engines) {
    const wk = eng.startsWith('webkit');
    const res = { when: new Date().toISOString(), engine: null, window: `${o.W}x${o.H} at ${o.scale}x`, repeat: o.repeat, passes, variants: {} };
    for (const variant of o.variants) {
      res.variants[variant] = {};
      for (const name of o.names) {
        const x0 = { query: QUERY[name], ready: READY[name], timeout: TIMEOUT[name] || 150 };
        const cell = async (x) => {
          const tmp = join(o.OUT, 'perf', `.tmp-${eng}-${variant}-${name}-${x.mode}.json`);
          try {
            const j = wk ? await o.webkitOnce(eng, variant, [name], tmp, { ...x0, ...x }) : await o.chromiumOnce(variant, [name], { ...x0, ...x });
            res.engine = j.engine;
            return { r: j.scenarios[name] || { error: 'no result' }, j, tmp };
          } catch (e) { return { r: { error: String(e && e.message || e).slice(0, 400) }, j: {}, tmp }; }
        };
        const J = {};
        if (passes.includes('timing')) { const runs = []; for (let i = 0; i < o.repeat; i++) { process.stderr.write(`[${eng}] ${variant} ${name} timing ${i + 1}/${o.repeat}\n`); runs.push((await cell({ mode: 'timing' })).r); } J.timing = summarizeTiming(runs, dist); }
        if (passes.includes('probe') && wk && name !== 'j1') { process.stderr.write(`[${eng}] ${name} probe\n`); const r = (await cell({ mode: 'timing', probe: true })).r; J.probe = r.error ? { error: r.error.slice(0, 200) } : { long: r.probeLong, longMax: r.probeLongMax, busyMsPerFrame: r.busyMsPerFrame }; }
        if (passes.includes('sample') && name !== 'j1') { process.stderr.write(`[${eng}] ${name} sample\n`); J.sample = summarizeSample((await cell({ mode: 'sample' })).r); }
        if (passes.includes('reduced') && !wk && name !== 'j1') { process.stderr.write(`[${eng}] ${name} reduced\n`); J.reduced = summarizeReduced((await cell({ mode: 'sample', reduced: true })).r); }
        if (passes.includes('strip') && stripsDir && !['j1', 'j15'].includes(name)) {
          process.stderr.write(`[${eng}] ${name} strip\n`);
          const c = await cell({ mode: 'strip', grab: wk });
          try { J.strip = c.r.error ? { error: c.r.error.slice(0, 200) } : makeStrip(eng, name, c, stripsDir, o.PYTHON); } catch (e) { J.strip = { error: String(e.message).slice(0, 200) }; }
          rmSync(c.tmp + '.nut', { force: true });
        }
        res.variants[variant][name] = J;
        const t = J.timing || {}, g2 = J.sample && J.sample.g2;
        console.log(`${eng} ${variant} ${name}: p95 ${t.p95} max ${t.max} >20 ${t.over20} over% ${t.pctOver} long ${t.long ? t.long.count + '/' + t.long.max : '-'}` +
          (t.g3 ? ` g3 ${t.g3.sharePct}% ${t.g3.maxOverMedian}x` : '') + (t.g4 ? ` g4 raf ${t.g4.raf} timers ${t.g4.timeouts + t.g4.intervals} inf ${t.g4.infinite}` : '') +
          (g2 ? ` g2 steps>=${g2.minSteps} jump ${g2.maxJump} first ${g2.maxFirst} snaps ${g2.snaps.length}` : '') + (t.error ? ' ERR ' + t.error.slice(0, 120) : ''));
      }
    }
    const file = String(o.opt('out', join(o.OUT, 'perf', 'journeys-<engine>.json'))).replace('<engine>', eng);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(res, null, 1));
    console.log('written', file);
  }
}
