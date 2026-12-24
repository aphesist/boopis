export const longOf = (j) => (j.timing && j.timing.long ? j.timing.long : j.probe && !j.probe.error ? { count: j.probe.long, max: j.probe.longMax, probe: true } : null);

export function g1(j) {
  const t = j.timing; if (!t || !t.runs) return ['error: ' + (t && t.error || 'no run').slice(0, 80), undefined];
  const lg = longOf(j), frames = t.over20 === 0 && t.pctOver <= 5;
  const ok = !frames ? false : lg ? lg.max <= 50 : null;
  const longText = lg ? lg.count + (lg.count ? ' (max ' + lg.max + ')' : '') + (lg.probe ? ' probe' : '') : 'unknown';
  return [`p95 ${t.p95} / max ${t.max} ms, >20 ms: ${t.over20}, over budget ${t.pctOver}%, long ${longText}`, ok];
}
const snapOk = (g) => (g.maxSnap !== undefined ? g.maxSnap === 0 : g.maxJump <= 24 ? true : null);
const and3 = (...v) => (v.includes(false) ? false : v.includes(null) ? null : true);
export function g2(j) {
  const s = j.sample; if (!s) return ['-', undefined]; if (s.error) return ['error: ' + s.error.slice(0, 80), undefined];
  const g = s.g2; if (g.minSteps === null) return ['nothing moved', undefined];
  const ok = and3(g.minSteps >= 5, snapOk(g), (g.maxFirst ?? 0) <= 1, !g.pops.length);
  const snap = g.maxSnap === undefined ? 'snap unknown (old report)' : g.worstSnap ? 'worst snap ' + g.worstSnap : 'no snap';
  return [`steps min ${g.minSteps}, ${snap}, jump max ${g.maxJump} px, first change frame ${g.maxFirst ?? '-'}, snaps ${g.snaps.length}, late ${g.pops.length}`, ok];
}
export function g3(j) {
  const g = j.timing && j.timing.g3; if (!g) return ['', undefined];
  if (g.sharePct == null || g.maxOverMedian == null) return [`no data: no scroll step measured (travel ${(g.travel || []).join('/')} px, ${g.frames} frames)`, null];
  return [`${g.sharePct}% of frames moved, max/median step ${g.maxOverMedian} (${g.maxStep}/${g.medianStep} px)`, g.sharePct >= 90 && g.maxOverMedian <= 2];
}
export const REST_CPU_MS = 10;
export function restCpu(j) {
  const c = j.restPose?.g4?.cpu;
  return c && typeof c.main === 'number' && typeof c.worker === 'number' ? +(c.main + c.worker).toFixed(1) : null;
}
export function g4(j) {
  const g = j.rest && j.rest.g4; if (!g) return ['', undefined];
  const cpu = restCpu(j), o = g.other, msgs = g.toWorker + g.fromWorker;
  return [`everything but the orbs: rAF ${o.raf}, timers ${o.timers}, message ports ${o.ports}, infinite animations ${g.infinite}; ` +
    `the orbs on the page: rAF ${g.orbs.raf}, timers ${g.orbs.timers}; worker messages ${msgs} (10 s, ${g.orbsInView} orbs in view); ` +
    `CPU with every bot at rest ${cpu === null ? 'unknown' : cpu + ' ms/s'} on the page's main thread and the orb worker (budget ${REST_CPU_MS})`,
  and3(o.raf === 0 && o.timers === 0 && o.ports === 0 && g.infinite === 0, cpu === null ? null : cpu <= REST_CPU_MS)];
}

const state = (ok) => (ok === true ? 'pass' : ok === false ? 'fail' : ok === null ? 'unknown' : 'n/a');
const moved = (j) => j.sample && !j.sample.error && j.sample.g2.minSteps !== null;
export const GOALS = {
  G1: (j) => (!j.timing || !j.timing.runs || j.timing.error ? 'error' : state(g1(j)[1])),
  G2: (j) => (j.sample && j.sample.error ? 'error' : state(g2(j)[1])),
  G3: (j) => (j.timing && j.timing.error ? 'error' : state(g3(j)[1])),
  G4: (j) => (j.rest && (j.rest.error || !j.rest.runs) ? 'error' : state(g4(j)[1])),
  R3: (j) => (j.sample && j.sample.error ? 'error' : !moved(j) ? 'n/a' : state(and3(!j.sample.g2.snaps.length, snapOk(j.sample.g2)))),
  R8: (j) => GOALS.G4(j),
  R9: (j) => (j.sample && j.sample.error ? 'error' : !moved(j) ? 'n/a' : state(!j.sample.g2.pops.length)),
  R10: (j) => (!j.reduced ? 'n/a' : j.reduced.error || j.reduced.reduced !== true ? 'error' : state(j.reduced.counts.snapped === 0))
};
export const NOT_MEASURED = {
  R4: 'every surface that enters also exits, no hidden or display:none mid-transition: no exit-frame check yet (L-code-23)',
  R11: 'motion against MOTION-SPEC (duration within a frame, curve, parts): no trace comparison yet (L-code-24)',
  'R10 freeze': 'the "never a freeze" half of reduced motion: nothing checks that a dip shows at all (L-code-26)',
  'R10 webkit': 'reduced motion in WebKitGTK: the runner cannot set prefers-reduced-motion (L-code-25)'
};

export const noData = (m, j, was) => typeof was === 'number' && m !== 'g4' && !!tm(j) && typeof METRICS[m].get(j) !== 'number';

const tm = (j) => (j && j.timing && j.timing.runs ? j.timing : null);
const FRAME = 16.7;
export const METRICS = {
  p95: { get: (j) => tm(j)?.p95, floor: () => FRAME, unit: ' ms' },
  p99: { get: (j) => tm(j)?.p99, floor: () => FRAME, unit: ' ms' },
  over20: { get: (j) => tm(j)?.over20, floor: () => 2, unit: ' frames' },
  pctOver: { get: (j) => tm(j)?.pctOver, floor: (j) => Math.max(1, 200 / (tm(j)?.frames || 200)), unit: '%' },
  overMs: { get: (j) => tm(j)?.overMs, floor: () => FRAME, unit: ' ms' },
  g3: { get: (j) => tm(j)?.g3?.maxOverMedian, floor: () => 0.5, unit: 'x' },
  g4: { get: (j) => { const g = j && j.rest?.g4; return g ? g.other.raf + g.other.timers + g.other.ports + g.infinite : undefined; }, floor: () => 0, unit: '' }
};
export const WEBKIT_SCROLL = ['j4', 'j8', 'j13'];
export const metricsFor = (eng, n) => (String(eng).startsWith('webkit') && WEBKIT_SCROLL.includes(n) ? ['p95', 'p99', 'overMs', 'g3'] : ['p95', 'over20', 'pctOver', 'g3', 'g4']);
export const reportedFor = (eng, n) => (String(eng).startsWith('webkit') && WEBKIT_SCROLL.includes(n) ? ['over20', 'pctOver'] : []);
const pick = (j, ks) => Object.fromEntries(ks.map((k) => [k, METRICS[k].get(j)]).filter(([, v]) => typeof v === 'number'));
export const numbersOf = (j, eng, n) => pick(j, metricsFor(eng, n));
export const reportedOf = (j, eng, n) => pick(j, reportedFor(eng, n));
export function worse(m, v0, v, j) {
  const fl = METRICS[m].floor(j), d = +(v - v0).toFixed(2);
  return { worse: v > v0 * 1.1 && d > fl, better: v < v0 / 1.1 && -d > fl, d, fl: +fl.toFixed(2) };
}
