/* Q4's in-job A/B (L-code-27): which flagged journeys are rerun, the passes they need, and the verdict on base against head.
   Pure, so journey-verdict.test.mjs holds the rules; journey-ab.mjs runs the rounds. README.md, "Q4 in CI". */
import { METRICS, worse } from './journey-goals.mjs';

export const ROUNDS = 5;
/* past four journeys the A/B would not fit the job's timeout in webkit-cpu */
export const CAP = 4;
/* a goal is real only when head misses it in at least 4 of 5 rounds and base in at most 1 */
export const HEAD_MISSES = 4, BASE_MISSES = 1;
const MISS = new Set(['fail', 'unknown']);

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
const count = (a) => `${a.filter((s) => MISS.has(s) || s === 'error').length}/${a.length}`;

/* states: one goal's state per round on each side (journey-goals.mjs GOALS). A head error counts as a miss; a base that could
   not run the goal (error, n/a, a round missing) cannot clear head, so the item stays real */
export function goalVerdict(base, head) {
  const values = { base: `missed ${count(base)}` + (base.length ? ` (${base.join(' ')})` : ''), head: `missed ${count(head)}` + (head.length ? ` (${head.join(' ')})` : '') };
  if (base.length < ROUNDS || head.length < ROUNDS) return { real: true, why: 'unjudged: fewer than 5 rounds', ...values };
  if (base.some((s) => s === 'error' || s === 'n/a')) return { real: true, why: 'unjudged: base could not run it', ...values };
  const h = head.filter((s) => MISS.has(s) || s === 'error' || s === 'n/a').length, b = base.filter((s) => MISS.has(s)).length;
  return { real: h >= HEAD_MISSES && b <= BASE_MISSES, why: `head ${h} of ${head.length}, base ${b} of ${base.length}`, ...values };
}

/* values: one number per round on each side; real when head's median is over base's by 10% AND by the metric's floor */
export function numberVerdict(metric, base, head, j) {
  const show = (a) => (a.length ? `median ${median(a)} (${a.join(', ')})` : 'none');
  const values = { base: show(base), head: show(head) };
  if (base.length < 3 || head.length < 3) return { real: true, why: 'unjudged: fewer than 3 rounds with a value', ...values };
  const b = median(base), h = median(head), w = worse(metric, b, h, j), u = METRICS[metric].unit;
  return { real: w.worse, why: `${b} -> ${h}${u} (${w.d >= 0 ? '+' : ''}${w.d}; floor ${w.fl}${u})`, ...values };
}

/* the journeys to rerun, worst first: most goal findings and regressions, then the largest regression, then flaky goals not
   passing. Hard items (an error, a missing pass) are real at once and need no rerun */
export function pickJourneys(items) {
  const by = new Map();
  for (const x of items) {
    if (x.src === 'hard') continue;
    const s = by.get(x.j) || { j: x.j, firm: 0, rel: 0, flaky: 0 };
    if (x.src === 'flaky') s.flaky++; else s.firm++;
    if (x.kind === 'number') s.rel = Math.max(s.rel, x.rel || 0);
    by.set(x.j, s);
  }
  const all = [...by.values()].sort((a, b) => b.firm - a.firm || b.rel - a.rel || b.flaky - a.flaky || (a.j < b.j ? -1 : 1));
  return { run: all.slice(0, CAP).map((x) => x.j), over: all.slice(CAP).map((x) => x.j) };
}

/* the passes a round needs for its items; webkit-cpu's long tasks come from the probe pass, which G1 needs */
const GOAL_PASS = { G1: ['timing'], G3: ['timing'], G2: ['sample'], R3: ['sample'], R9: ['sample'], R10: ['reduced'], G4: ['rest'], R8: ['rest'] };
const ORDER = ['timing', 'rest', 'sample', 'probe', 'reduced'];
export function passesFor(items, eng) {
  const p = new Set();
  for (const x of items) {
    const need = x.kind === 'number' ? [x.what === 'g4' ? 'rest' : 'timing'] : GOAL_PASS[x.what] || ['timing', 'sample'];
    need.forEach((n) => p.add(n));
    if (x.kind === 'goal' && x.what === 'G1' && String(eng).startsWith('webkit')) p.add('probe');
  }
  return ORDER.filter((n) => p.has(n));
}

/* the clean-run count after this run; a q4_record run leaves it as it was, neither counted nor reset */
export function nextStreak(prev, clean, record) {
  const p = prev || { goals: 0, numbers: 0, runs: 0 };
  if (record) return { ...p };
  return { goals: clean.goals ? p.goals + 1 : 0, numbers: clean.numbers ? p.numbers + 1 : 0, runs: p.runs + 1 };
}

/* every flagged item's verdict. Past the cap, a goal finding or a regression stays real (unjudged, fail closed); a flaky goal
   there keeps its flaky allowance. clean: no real goal item; for numbers, no real item at all */
export function verdicts(items, run, judge) {
  const rows = items.map((x) => {
    if (x.src === 'hard') return { ...x, real: true, why: 'error or missing pass: not rerun', base: '-', head: x.state || '-' };
    if (!run.includes(x.j)) return { ...x, real: x.src !== 'flaky', why: 'not rerun: past the cap of ' + CAP + ' journeys', base: '-', head: '-' };
    return { ...x, ...judge(x) };
  });
  const real = rows.filter((r) => r.real);
  return { rows, clean: { goals: !real.some((r) => r.kind === 'goal'), numbers: !real.length } };
}
