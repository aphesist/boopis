#!/usr/bin/env node
/* Q4 (PLAN.md section 7): the journeys' goals against a red list that can only shrink, and their numbers against a stored baseline,
   per runner class. Usage and the rule: README.md, "Q4 in CI". */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GOALS, NOT_MEASURED } from './journey-goals.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf('--' + k); return i < 0 ? d : (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : true); };
if (opt('help', false)) {
  console.log(`node tests/perf/journey-check.mjs --dir DIR[,DIR2] --engines chromium,webkit-cpu [options]
  --dir DIR          holds journeys-<engine>.json from run.mjs --journeys (several, comma-separated, only with --init)
  --class NAME       the runner class whose baseline is used (default: $PERF_CLASS, else local)
  --journeys j2,j8   judge only these (default all sixteen; a journey missing from the report is an error)
  --variant NAME     judge this variant of the report (default baseline; slow-panel is the fake regression)
  --numbers report   print the number regressions without failing (goals still block)
  --init             record the baseline from DIR: every goal not passing is listed, numbers are the worst over the DIRs
  --write            lower the red list after a fix (refused while anything is new); the numbers are kept
  --refresh          re-record the numbers only (refused while any goal is new)`);
  process.exit(0);
}
const dirs = String(opt('dir', '.')).split(','), engines = String(opt('engines', 'chromium')).split(',');
const cls = String(opt('class', process.env.PERF_CLASS || 'local'));
const mode = ['init', 'write', 'refresh'].find((m) => opt(m, false));
const variant = String(opt('variant', 'baseline'));
const blockNumbers = opt('numbers', 'block') !== 'report';
const NAMES = opt('journeys', false) ? String(opt('journeys')).split(',') : Array.from({ length: 16 }, (_, i) => 'j' + (i + 1));
const NOT_PASS = new Set(['fail', 'unknown', 'error']);

/* the numbers held to the baseline, each with its noise floor: a regression is over 10% AND over the floor */
const tm = (j) => (j.timing && j.timing.runs ? j.timing : null);
const METRICS = {
  p95: { get: (j) => tm(j)?.p95, floor: () => 2, unit: ' ms' },
  over20: { get: (j) => tm(j)?.over20, floor: () => 2, unit: ' frames' },
  /* one point, or two frames' share when a journey is short */
  pctOver: { get: (j) => tm(j)?.pctOver, floor: (j) => Math.max(1, 200 / (tm(j)?.frames || 200)), unit: '%' },
  g3: { get: (j) => tm(j)?.g3?.maxOverMedian, floor: () => 0.5, unit: 'x' },
  /* G4's counts over 10 s at rest, the orbs' drift excepted; exact, so any growth counts */
  g4: { get: (j) => { const g = j.rest?.g4; return g ? g.other.raf + g.other.timers + g.other.ports + g.infinite : undefined; }, floor: () => 0, unit: '' }
};
const numbersOf = (j) => Object.fromEntries(Object.entries(METRICS).map(([k, m]) => [k, m.get(j)]).filter(([, v]) => typeof v === 'number'));
const statesOf = (j) => Object.fromEntries(Object.entries(GOALS).map(([g, f]) => [g, j ? f(j) : 'error']));

const baseFile = (eng) => join(HERE, 'baselines', cls, `journeys-${eng}.json`);
const readJson = (f) => JSON.parse(readFileSync(f, 'utf8'));
const sortKeys = (o) => Object.fromEntries(Object.keys(o).sort((a, b) => key(a) - key(b) || (a < b ? -1 : 1)).map((k) => [k, o[k]]));
const key = (k) => +(k.match(/^j(\d+)/) || [0, 99])[1];
/* one entry per line, so a lowered list reads as a short diff */
function save(file, b) {
  mkdirSync(dirname(file), { recursive: true });
  const obj = (o, ind) => '{' + Object.entries(o).map(([k, v]) => '\n' + ind + '  ' + JSON.stringify(k) + ': ' + JSON.stringify(v)).join(',') + (Object.keys(o).length ? '\n' + ind : '') + '}';
  writeFileSync(file, '{\n' + ['class', 'engine', 'recorded', 'runs'].map((k) => '  ' + JSON.stringify(k) + ': ' + JSON.stringify(b[k])).join(',\n') +
    ',\n  "red": ' + obj(sortKeys(b.red), '  ') + ',\n  "numbers": ' + obj(sortKeys(b.numbers), '  ') + '\n}\n');
}

function load(dir, eng) {
  const f = join(dir, `journeys-${eng}.json`);
  if (!existsSync(f)) throw new Error('no ' + f + ' (run.mjs --journeys --out it first)');
  const r = readJson(f);
  if (!r.variants[variant]) throw new Error(f + ' has no variant ' + variant);
  return { r, base: r.variants[variant] };
}
/* a fresh baseline: a goal is listed if it did not pass in any of the runs, a number is the worst seen */
function record(eng) {
  const runs = dirs.map((d) => load(d, eng));
  const red = {}, numbers = {};
  for (const n of NAMES) {
    const seen = {};
    for (const { base } of runs) {
      for (const [g, s] of Object.entries(statesOf(base[n]))) (seen[g] ??= new Set()).add(NOT_PASS.has(s) ? s : 'ok');
      for (const [k, v] of Object.entries(base[n] ? numbersOf(base[n]) : {})) (numbers[n] ??= {})[k] = Math.max(numbers[n]?.[k] ?? -Infinity, v);
    }
    /* passing in one run and not in another is flaky: listed, and allowed either way */
    for (const [g, s] of Object.entries(seen)) if ([...s].some((x) => x !== 'ok')) red[n + ' ' + g] = s.has('ok') ? 'flaky' : s.size > 1 ? 'fail' : [...s][0];
  }
  const r0 = runs[0].r;
  return { class: cls, engine: r0.engine, recorded: r0.when.slice(0, 10), runs: `${runs.length} runs (timing median of ${runs.map((x) => x.r.repeat).join('/')}; ${r0.passes.join(',')})`, red, numbers };
}

function check(eng) {
  const { r, base } = load(dirs[0], eng);
  const out = { engine: eng, version: r.engine, cls, goals: [], newly: [], stale: [], regressions: [], improved: [], notes: [] };
  const fresh = record(eng);
  /* every run leaves what --init would write, so CI's first run hands a maintainer the file to commit */
  save(join(dirs[0], 'baseline', cls, `journeys-${eng}.json`), fresh);
  if (!existsSync(baseFile(eng))) { out.missing = baseFile(eng); return out; }
  const b = readJson(baseFile(eng));
  for (const n of NAMES) {
    const st = statesOf(base[n]);
    for (const [g, s] of Object.entries(st)) {
      const k = n + ' ' + g, listed = b.red[k];
      out.goals.push({ k, s, listed: listed || null });
      if (listed === 'flaky') continue;
      if (listed && !NOT_PASS.has(s)) out.stale.push(`${k}: ${s} now, listed ${listed} (lower the list: --write)`);
      if (!listed && NOT_PASS.has(s)) out.newly.push(`${k}: ${s}`);
    }
  }
  /* a baseline from another engine build is not comparable: its numbers are reported, not held */
  out.comparable = b.engine === r.engine;
  if (!out.comparable) out.notes.push(`baseline engine ${b.engine}, this run ${r.engine}: numbers reported only; refresh the baseline (--refresh)`);
  for (const n of NAMES) {
    const was = b.numbers[n]; if (!was || !base[n]) continue;
    for (const [m, v0] of Object.entries(was)) {
      const v = METRICS[m]?.get(base[n]); if (typeof v !== 'number') continue;
      const fl = METRICS[m].floor(base[n]), u = METRICS[m].unit, d = +(v - v0).toFixed(2);
      if (v > v0 * 1.1 && d > fl) out.regressions.push(`${n} ${m}: ${v0} -> ${v}${u} (+${d}, over 10% and the ${+fl.toFixed(2)}${u} floor)`);
      else if (v < v0 / 1.1 && -d > fl) out.improved.push(`${n} ${m}: ${v0} -> ${v}${u}`);
    }
  }
  out.baseline = b;
  return out;
}

/* a run of some journeys (--journeys) leaves the others' entries as they were */
const ours = (k) => NAMES.includes(k.split(' ')[0]);
const others = (o) => Object.fromEntries(Object.entries(o).filter(([k]) => !ours(k)));
let failed = false;
for (const eng of engines) {
  if (mode === 'init') {
    const b = record(eng), old = existsSync(baseFile(eng)) ? readJson(baseFile(eng)) : null;
    if (old) save(baseFile(eng), { ...b, red: { ...others(old.red), ...b.red }, numbers: { ...others(old.numbers), ...b.numbers } }); else save(baseFile(eng), b);
    console.log(`q4 ${eng} (${cls}): baseline written, ${Object.keys(b.red).length} goals on the red list`);
    continue;
  }
  const o = check(eng);
  console.log(`\n== q4 journeys: ${eng} (${o.version}), runner class ${cls} ==`);
  if (o.missing) {
    console.log(`no baseline for this runner class: ${o.missing}\n  commit the one this run wrote (${join(dirs[0], 'baseline', cls)}) after checking it`);
    failed = true; continue;
  }
  if (mode && o.newly.length) { console.error(`q4 ${eng}: --${mode} refused: ${o.newly.length} goals newly failing; fix them, nothing was written`); failed = true; }
  else if (mode === 'write') {
    const red = Object.fromEntries(Object.entries(o.baseline.red).filter(([k, v]) => v === 'flaky' || !ours(k) || NOT_PASS.has(o.goals.find((x) => x.k === k)?.s)));
    save(baseFile(eng), { ...o.baseline, red });
    console.log(`q4 ${eng}: red list lowered, ${Object.keys(o.baseline.red).length} -> ${Object.keys(red).length}`);
    continue;
  } else if (mode === 'refresh') {
    const f = record(eng); save(baseFile(eng), { ...o.baseline, engine: f.engine, recorded: f.recorded, runs: f.runs, numbers: { ...others(o.baseline.numbers), ...f.numbers } });
    console.log(`q4 ${eng}: numbers re-recorded`); continue;
  }
  const count = (g) => o.goals.filter((x) => x.k.endsWith(' ' + g));
  console.log('goal  pass  not passing  n/a   (red list: listed)');
  for (const g of Object.keys(GOALS)) {
    const c = count(g);
    console.log(`${g.padEnd(5)} ${String(c.filter((x) => x.s === 'pass').length).padStart(4)}  ${String(c.filter((x) => NOT_PASS.has(x.s)).length).padStart(11)}  ${String(c.filter((x) => x.s === 'n/a').length).padStart(3)}   ${c.filter((x) => x.listed).length}`);
  }
  console.log(`red list: ${Object.keys(o.baseline.red).length} entries (${o.baseline.recorded}, ${o.baseline.runs})`);
  for (const [r, why] of Object.entries(NOT_MEASURED)) if (!(r === 'R10 webkit' && !eng.startsWith('webkit'))) console.log(`not measured yet: ${r}: ${why}`);
  for (const x of o.notes) console.log('note: ' + x);
  for (const x of o.improved) console.log('improved: ' + x + ' (refresh the baseline to hold it)');
  for (const x of o.newly) console.error('new: ' + x);
  for (const x of o.stale) console.error('stale: ' + x);
  const held = blockNumbers && o.comparable;
  for (const x of o.regressions) console.error((held ? 'regression: ' : 'regression (reported, not blocking): ') + x);
  /* the journeys to run again: CI fails only on a finding that comes back in a second run (README, "Q4 in CI") */
  const retry = [...new Set([...o.newly, ...o.stale, ...(held ? o.regressions : [])].map((x) => x.split(' ')[0]))].sort((a, b) => key(a) - key(b));
  writeFileSync(join(dirs[0], `q4-check-${eng}.json`), JSON.stringify({ ...o, baseline: undefined, held, retry }, null, 1));
  if (retry.length) writeFileSync(join(dirs[0], `q4-retry-${eng}.txt`), retry.join(',') + '\n');
  if (o.newly.length || o.stale.length || (held && o.regressions.length)) failed = true;
  console.log(`q4 ${eng}: ${o.newly.length} new, ${o.stale.length} stale, ${o.regressions.length} regressions${held ? '' : ' (not blocking)'}`);
}
process.exit(failed ? 1 : 0);
