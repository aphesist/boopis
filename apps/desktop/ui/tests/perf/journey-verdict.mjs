/* Q4's in-job A/B (L-code-27): which flagged journeys are rerun, the passes they need, and the verdict on base against head.
   Pure, so journey-verdict.test.mjs holds the rules; journey-ab.mjs runs the rounds. README.md, "Q4 in CI". */
import { createHash } from 'node:crypto';
import { METRICS, worse } from './journey-goals.mjs';

export const ROUNDS = 5;
/* past four journeys the A/B would not fit the job's timeout in webkit-cpu */
export const CAP = 4;
/* a goal is real only when head misses it in at least 4 of 5 rounds and base in at most 1 */
export const HEAD_MISSES = 4, BASE_MISSES = 1;
const MISS = new Set(['fail', 'unknown']);

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
const count = (a) => `${a.filter((s) => MISS.has(s) || s === 'error').length}/${a.length}`;
export const REAL = 'real', BOTH = 'fails on base too', NOISE = 'noise (A/B)';

/* states: one goal's state per round on each side (journey-goals.mjs GOALS); src: new (unlisted) or flaky (listed). A head error
   counts as a miss; a base that could not run the goal (error, n/a, a round missing) cannot clear head, so the item stays real */
export function goalVerdict(base, head, src = 'new') {
  const values = { base: `missed ${count(base)}` + (base.length ? ` (${base.join(' ')})` : ''), head: `missed ${count(head)}` + (head.length ? ` (${head.join(' ')})` : '') };
  if (base.length < ROUNDS || head.length < ROUNDS) return { real: true, verdict: REAL, why: 'unjudged: fewer than 5 rounds', ...values };
  if (base.some((s) => s === 'error' || s === 'n/a')) return { real: true, verdict: REAL, why: 'unjudged: base could not run it', ...values };
  const h = head.filter((s) => MISS.has(s) || s === 'error' || s === 'n/a').length, b = base.filter((s) => MISS.has(s)).length;
  const why = `head ${h} of ${head.length}, base ${b} of ${base.length}`;
  if (h >= HEAD_MISSES && b <= BASE_MISSES) return { real: true, verdict: REAL, why, ...values };
  /* both sides miss it more than once: not this change's, but an unlisted goal must pass, and a listed one that never passes
     is a failure, not flaky (L-code-32) */
  if (h >= 2 && b >= 2) {
    const passed = head.length + base.length - h - b, total = head.length + base.length;
    if (src === 'flaky' && passed) return { real: false, verdict: NOISE, why: why + ': fails on base too, flaky as listed', ...values };
    const more = src === 'flaky' ? '; listed flaky, never passed: a failure (L-code-32)' : '; unlisted, so it must pass';
    /* head missing it nearly always is a failure to list or fix, whatever base did; only a goal that flips both ways is flaky */
    const fix = !passed ? '"fail"' : h >= HEAD_MISSES ? `"fail", or fix it (head missed it in ${h} of ${head.length})` : `"flaky: passed in ${passed} of ${total} A/B rounds"`;
    return { real: true, verdict: BOTH, why: why + more, fix, ...values };
  }
  return { real: false, verdict: NOISE, why, ...values };
}

/* real when head's median is over base's by 10% AND the floor. Base over the stored baseline (was) too: it predates the change,
   real when that baseline is older than base (or unknown), else the runner drifted since */
export function numberVerdict(metric, base, head, j, { was, baselineBeforeBase = null } = {}) {
  const show = (a) => (a.length ? `median ${median(a)} (${a.join(', ')})` : 'none');
  const values = { base: show(base), head: show(head) };
  if (base.length < 3 || head.length < 3) return { real: true, verdict: REAL, why: 'unjudged: fewer than 3 rounds with a value', ...values };
  const b = median(base), h = median(head), u = METRICS[metric].unit, w = worse(metric, b, h, j);
  const why = `${b} -> ${h}${u} (${w.d >= 0 ? '+' : ''}${w.d}; floor ${w.fl}${u})`;
  if (w.worse) return { real: true, verdict: REAL, why, ...values };
  if (typeof was === 'number' && worse(metric, was, b, j).worse && worse(metric, was, h, j).worse) {
    if (baselineBeforeBase === false) return { real: false, verdict: NOISE, why: `${why}; base over the baseline ${was}${u} too, but the baseline is newer than base`, ...values };
    return { real: true, verdict: BOTH, why: `${why}; base over the baseline ${was}${u} too`, fix: `the baseline's ${metric} (${was}${u}): fix it, or re-record with --refresh`, ...values };
  }
  return { real: false, verdict: NOISE, why, ...values };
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

const canon = (v) => (Array.isArray(v) ? '[' + v.map(canon).join(',') + ']'
  : v && typeof v === 'object' ? '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}' : JSON.stringify(v));
/* the baseline's hash: sha256 of canonical JSON (keys sorted, no whitespace) of `red`, `na` and `numbers`, so formatting edits keep
   the count; null for a missing file, and text that does not parse hashes as bytes (any edit to it restarts) */
export function baselineHashOf(text) {
  if (text == null) return null;
  let body;
  try { const j = JSON.parse(text); body = canon({ red: j.red ?? null, na: j.na ?? null, numbers: j.numbers ?? null }); } catch { body = 'unparsed:' + text; }
  return createHash('sha256').update(body).digest('hex');
}

/* whether the baseline changed since the stored count (`baseline`: a hash, or null for a missing file); a count with no
   `baseline` key, from before 5 Dec, counts as changed. undefined: the hash is unknown, nothing is compared */
export function baselineChanged(prev, baseline) {
  return !!prev && baseline !== undefined && (!('baseline' in prev) || prev.baseline !== baseline);
}

/* the job summary's sentence when the count restarted for a changed baseline, else '' */
export function restartNote(prev, baseline) {
  if (!baselineChanged(prev, baseline)) return '';
  const why = !('baseline' in prev) ? 'The stored count has no baseline hash (a cache from before 5 Dec)'
    : prev.baseline === null ? 'The baseline file was missing on the last run' : baseline === null ? 'The baseline file is missing'
      : 'The baseline changed (its red list or numbers)';
  return why + ': the count restarted from 0.';
}

/* the clean-run count after this run, with the head it judged (the next run's base). A q4_record run leaves it as it was; a
   same-UI run (hold) holds it, a real finding resets it; a changed baseline zeroes it first (lead, 5 Dec) */
export function nextStreak(prev, clean, record, head, hold = false, baseline = undefined) {
  const p = prev || { goals: 0, numbers: 0, runs: 0 };
  if (record) return { ...p };
  const from = baselineChanged(prev, baseline) ? { goals: 0, numbers: 0 } : p;
  const step = (ok, n) => (ok ? (hold ? n : n + 1) : 0);
  const hash = baseline !== undefined ? baseline : p.baseline;
  return { goals: step(clean.goals, from.goals), numbers: step(clean.numbers, from.numbers), runs: p.runs + 1,
    ...(head ? { head } : p.head ? { head: p.head } : {}), ...(hash !== undefined ? { baseline: hash } : {}) };
}

/* every item's verdict; past the cap a finding stays real (fail closed), a flaky goal keeps its allowance. Clean: nothing real,
   and for numbers a baseline of this engine build; hold: base has head's UI, so the count holds instead of rising */
export function verdicts(items, run, judge, { comparable = true, sameUi = false } = {}) {
  const rows = items.map((x) => {
    if (x.src === 'hard') return { ...x, real: true, verdict: REAL, why: 'error or missing pass: not rerun', base: '-', head: x.state || '-' };
    if (!run.includes(x.j)) {
      const real = x.src !== 'flaky';
      return { ...x, real, verdict: real ? REAL : NOISE, why: 'not rerun: past the cap of ' + CAP + ' journeys' + (real ? '' : ', flaky as listed'), base: '-', head: '-' };
    }
    const v = judge(x);
    return { ...x, verdict: v.real ? REAL : NOISE, ...v };
  });
  const real = rows.filter((r) => r.real), goals = !real.some((r) => r.kind === 'goal');
  return { rows, clean: { goals, numbers: goals && !real.length && comparable }, hold: sameUi };
}
