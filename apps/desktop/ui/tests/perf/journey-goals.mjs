/* PLAN.md section 2 (G1-G4) and the section 6 rules the journeys measure, judged on one journey's JSON from journey-run.mjs.
   journey-report.mjs prints them; journey-check.mjs holds them against the stored red list (Q4). */

export const longOf = (j) => (j.timing && j.timing.long ? j.timing.long : j.probe && !j.probe.error ? { count: j.probe.long, max: j.probe.longMax, probe: true } : null);

/* each returns [text, ok]: ok true, false, null (unknown, never a pass) or undefined (not applicable) */
/* without long-task data G1 cannot pass: it fails on frames, or reads unknown (AGENTS.md invariant 5) */
export function g1(j) {
  const t = j.timing; if (!t || !t.runs) return ['error: ' + (t && t.error || 'no run').slice(0, 80), undefined];
  const lg = longOf(j), frames = t.over20 === 0 && t.pctOver <= 5;
  const ok = !frames ? false : lg ? lg.max <= 50 : null;
  const longText = lg ? lg.count + (lg.count ? ' (max ' + lg.max + ')' : '') + (lg.probe ? ' probe' : '') : 'unknown';
  return [`p95 ${t.p95} / max ${t.max} ms, >20 ms: ${t.over20}, over budget ${t.pctOver}%, long ${longText}`, ok];
}
/* the 24 px limit as the lead reads it (snap.js); a report from before it has only the raw jump, which can prove a pass but not a fail */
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
  return [`${g.sharePct}% of frames moved, max/median step ${g.maxOverMedian} (${g.maxStep}/${g.medianStep} px)`, g.sharePct >= 90 && g.maxOverMedian <= 2];
}
/* the orb drift is exempt (owner, 4 Dec): G4 is judged on everything else; the orbs' own main-thread scheduling is shown beside it */
export function g4(j) {
  const g = j.rest && j.rest.g4; if (!g) return ['', undefined];
  const o = g.other, msgs = g.toWorker + g.fromWorker;
  return [`everything but the orbs: rAF ${o.raf}, timers ${o.timers}, message ports ${o.ports}, infinite animations ${g.infinite}; ` +
    `the orbs on the page: rAF ${g.orbs.raf}, timers ${g.orbs.timers}; worker messages ${msgs} (10 s, ${g.orbsInView} orbs in view)`,
  o.raf === 0 && o.timers === 0 && o.ports === 0 && g.infinite === 0];
}

/* Q4's states: pass, fail, unknown, n/a, error. A pass that errored is an error, not n/a, so a broken run never reads green */
const state = (ok) => (ok === true ? 'pass' : ok === false ? 'fail' : ok === null ? 'unknown' : 'n/a');
const moved = (j) => j.sample && !j.sample.error && j.sample.g2.minSteps !== null;
export const GOALS = {
  G1: (j) => (!j.timing || !j.timing.runs || j.timing.error ? 'error' : state(g1(j)[1])),
  G2: (j) => (j.sample && j.sample.error ? 'error' : state(g2(j)[1])),
  G3: (j) => (j.timing && j.timing.error ? 'error' : state(g3(j)[1])),
  G4: (j) => (j.rest && (j.rest.error || !j.rest.runs) ? 'error' : state(g4(j)[1])),
  /* R3: the jump detector, no mover snapping, in one frame or over 24 px as snap.js reads it (G2's motion half) */
  R3: (j) => (j.sample && j.sample.error ? 'error' : !moved(j) ? 'n/a' : state(and3(!j.sample.g2.snaps.length, snapOk(j.sample.g2)))),
  /* R8: the G4 counts themselves, rAF, timers, ports and infinite animations over 10 s at rest */
  R8: (j) => GOALS.G4(j),
  /* R9: the late-pop check, nothing moving again after it settled (G2's pop half) */
  R9: (j) => (j.sample && j.sample.error ? 'error' : !moved(j) ? 'n/a' : state(!j.sample.g2.pops.length)),
  /* R10: under reduced motion nothing snaps (Chromium only; the WebKitGTK runner has no switch for the media query) */
  /* a run where the media query did not match measured nothing: an error, not a pass */
  R10: (j) => (!j.reduced ? 'n/a' : j.reduced.error || j.reduced.reduced !== true ? 'error' : state(j.reduced.counts.snapped === 0))
};
/* what the harness does not measure yet; each has a LEDGER.md row */
export const NOT_MEASURED = {
  R4: 'every surface that enters also exits, no hidden or display:none mid-transition: no exit-frame check yet (L-code-23)',
  R11: 'motion against MOTION-SPEC (duration within a frame, curve, parts): no trace comparison yet (L-code-24)',
  'R10 freeze': 'the "never a freeze" half of reduced motion: nothing checks that a dip shows at all (L-code-26)',
  'G4 CPU': 'CPU under 1% at rest with six bots in view: J15 counts callbacks, not CPU time (L-code-28)',
  'R10 webkit': 'reduced motion in WebKitGTK: the runner cannot set prefers-reduced-motion (L-code-25)'
};
