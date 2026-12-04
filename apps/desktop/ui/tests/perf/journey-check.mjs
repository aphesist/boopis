#!/usr/bin/env node
/* Q4 (PLAN.md section 7): the journeys' goals against a red list that can only shrink, and their numbers against a stored baseline,
   per runner class. Usage and the rule: README.md, "Q4 in CI". */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GOALS, NOT_MEASURED } from './journey-goals.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf('--' + k); return i < 0 ? d : (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : true); };
if (opt('help', false)) {
  console.log(`node tests/perf/journey-check.mjs --dir DIR[,DIR2,...] --engines chromium,webkit-cpu [options]
  --dir DIRS         each holds journeys-<engine>.json from run.mjs --journeys; the check reads the first, --init/--write/--refresh all
  --class NAME       the runner class whose baseline is used (default: $PERF_CLASS, else local)
  --blocking MODE    report, goals or all, or per engine (chromium=goals,webkit-cpu=report); default $Q4_BLOCKING, else report
  --journeys j2,j8   judge only these (default all sixteen; a journey missing from the report is an error)
  --variant NAME     judge this variant of the report (default baseline; slow-panel is the fake regression)
  --streak FILE      the previous run's clean-run counts (JSON); the new counts are written back to it
  --init             record the baseline from the DIRs: what did not pass, what was n/a, the worst numbers
  --write            lower the red list: an entry goes only if its goal passed in every DIR (refused while anything is new)
  --refresh          re-record the numbers only (refused while any goal is new)`);
  process.exit(0);
}
const dirs = String(opt('dir', '.')).split(','), engines = String(opt('engines', 'chromium')).split(',');
const cls = String(opt('class', process.env.PERF_CLASS || 'local'));
const mode = ['init', 'write', 'refresh'].find((m) => opt(m, false));
const variant = String(opt('variant', 'baseline'));
const NAMES = opt('journeys', false) ? String(opt('journeys')).split(',') : Array.from({ length: 16 }, (_, i) => 'j' + (i + 1));
const NOT_PASS = new Set(['fail', 'unknown', 'error']);
const MODES = ['report', 'goals', 'all'];
/* Q4_BLOCKING=goals for every engine, or chromium=goals,webkit-cpu=report; an engine not named reports */
function blockingOf(eng) {
  const s = String(opt('blocking', process.env.Q4_BLOCKING || 'report'));
  const m = s.includes('=') ? (s.split(',').map((x) => x.split('=')).find(([e]) => e === eng) || [, 'report'])[1] : s;
  if (!MODES.includes(m)) { console.error('Q4_BLOCKING: unknown mode ' + m + ' (report, goals or all)'); process.exit(2); }
  return m;
}
const GH = !!process.env.GITHUB_ACTIONS;
const warn = (s) => console.log(GH ? '::warning::' + s : 'warning: ' + s);

/* the numbers held to the baseline, each with its noise floor: a regression is over 10% AND over the floor */
const tm = (j) => (j.timing && j.timing.runs ? j.timing : null);
const METRICS = {
  p95: { get: (j) => tm(j)?.p95, floor: () => 16.7, unit: ' ms' },
  over20: { get: (j) => tm(j)?.over20, floor: () => 2, unit: ' frames' },
  /* one point, or two frames' share when a journey is short */
  pctOver: { get: (j) => tm(j)?.pctOver, floor: (j) => Math.max(1, 200 / (tm(j)?.frames || 200)), unit: '%' },
  g3: { get: (j) => tm(j)?.g3?.maxOverMedian, floor: () => 0.5, unit: 'x' },
  /* G4's counts over 10 s at rest, the orbs' drift excepted; exact, so any growth counts */
  g4: { get: (j) => { const g = j.rest?.g4; return g ? g.other.raf + g.other.timers + g.other.ports + g.infinite : undefined; }, floor: () => 0, unit: '' }
};
const numbersOf = (j) => Object.fromEntries(Object.entries(METRICS).map(([k, m]) => [k, m.get(j)]).filter(([, v]) => typeof v === 'number'));
const statesOf = (j) => Object.fromEntries(Object.entries(GOALS).map(([g, f]) => [g, j ? f(j) : 'error']));
const isFlaky = (v) => typeof v === 'string' && v.startsWith('flaky');
const flakyOk = (v) => /^flaky: \S/.test(v);

const baseFile = (eng) => join(HERE, 'baselines', cls, `journeys-${eng}.json`);
const readJson = (f) => JSON.parse(readFileSync(f, 'utf8'));
const key = (k) => +(k.match(/^j(\d+)/) || [0, 99])[1];
const byKey = (a, b) => key(a) - key(b) || (a < b ? -1 : 1);
const sortKeys = (o) => Object.fromEntries(Object.keys(o).sort(byKey).map((k) => [k, o[k]]));
/* one entry per line, so a lowered list reads as a short diff */
function save(file, b) {
  mkdirSync(dirname(file), { recursive: true });
  const obj = (o) => '{' + Object.entries(o).map(([k, v]) => '\n    ' + JSON.stringify(k) + ': ' + JSON.stringify(v)).join(',') + (Object.keys(o).length ? '\n  ' : '') + '}';
  const arr = (a) => '[' + a.map((k) => '\n    ' + JSON.stringify(k)).join(',') + (a.length ? '\n  ' : '') + ']';
  writeFileSync(file, '{\n' + ['class', 'engine', 'recorded', 'runs'].map((k) => '  ' + JSON.stringify(k) + ': ' + JSON.stringify(b[k])).join(',\n') +
    ',\n  "red": ' + obj(sortKeys(b.red)) + ',\n  "na": ' + arr([...b.na].sort(byKey)) + ',\n  "numbers": ' + obj(sortKeys(b.numbers)) + '\n}\n');
}

function load(dir, eng) {
  const f = join(dir, `journeys-${eng}.json`);
  if (!existsSync(f)) throw new Error('no ' + f + ' (run.mjs --journeys --out it first)');
  const r = readJson(f);
  if (!r.variants[variant]) throw new Error(f + ' has no variant ' + variant);
  return { r, base: r.variants[variant] };
}
/* a fresh baseline from K runs: a goal is listed if it did not pass in any, n/a if it was n/a in all, a number is the worst seen */
function record(eng) {
  const runs = dirs.map((d) => load(d, eng));
  const red = {}, na = [], numbers = {};
  for (const n of NAMES) {
    const seen = {};
    for (const { base } of runs) {
      for (const [g, s] of Object.entries(statesOf(base[n]))) (seen[g] ??= []).push(s);
      for (const [k, v] of Object.entries(base[n] ? numbersOf(base[n]) : {})) (numbers[n] ??= {})[k] = Math.max(numbers[n]?.[k] ?? -Infinity, v);
    }
    for (const [g, all] of Object.entries(seen)) {
      const k = n + ' ' + g, s = all.filter((x) => x !== 'n/a'), bad = [...new Set(s.filter((x) => NOT_PASS.has(x)))];
      if (!s.length) { na.push(k); continue; }
      if (!bad.length) continue;
      /* passing in one run and not in another: listed, allowed either way, with the evidence as its reason */
      const passed = s.filter((x) => x === 'pass').length;
      red[k] = passed ? `flaky: passed in ${passed} of ${runs.length} runs` : bad.length === 1 ? bad[0] : 'fail';
    }
  }
  const r0 = runs[0].r;
  return { class: cls, engine: r0.engine, recorded: r0.when.slice(0, 10), na,
    runs: `${runs.length} runs (timing median of ${runs.map((x) => x.r.repeat).join('/')}; ${r0.passes.join(',')})`, red, numbers };
}

/* one run against the baseline: goal findings block in goals and all, stale entries warn, numbers block in all */
function judge(base, b, r) {
  const o = { goals: [], findings: [], stale: [], notes: [], regressions: [], improved: [], flaky: [] };
  const na = new Set(b.na || []);
  for (const n of NAMES) {
    for (const [g, s] of Object.entries(statesOf(base[n]))) {
      const k = n + ' ' + g, v = b.red[k];
      o.goals.push({ k, s, listed: v || null });
      if (s === 'n/a') { if (!na.has(k)) o.findings.push(`${k}: n/a now, applicable in the baseline (a pass missing?)`); continue; }
      if (s === 'error') { if (v !== 'error') o.findings.push(`${k}: error` + (base[n] ? '' : ' (journey missing from the report)')); continue; }
      if (isFlaky(v)) { o.flaky.push(`${k}: ${s} (${v})`); if (!flakyOk(v)) o.findings.push(`${k}: flaky with no reason or LEDGER id`); continue; }
      if (!v) { if (NOT_PASS.has(s)) o.findings.push(`${k}: ${s} (new)`); continue; }
      if (s === 'pass') o.stale.push(`${k}: pass now, listed ${v} (lower with --write once it passes in every run)`);
      else if (s !== v) o.notes.push(`${k}: ${s} now, listed ${v}`);
    }
  }
  o.comparable = b.engine === r.engine;
  if (!o.comparable) o.drift = `baseline engine ${b.engine}, this run ${r.engine}: numbers reported only; re-record them (--refresh)`;
  for (const n of NAMES) {
    const was = b.numbers[n]; if (!was || !base[n]) continue;
    for (const [m, v0] of Object.entries(was)) {
      const v = METRICS[m]?.get(base[n]); if (typeof v !== 'number') continue;
      const fl = METRICS[m].floor(base[n]), u = METRICS[m].unit, d = +(v - v0).toFixed(2);
      if (v > v0 * 1.1 && d > fl) o.regressions.push(`${n} ${m}: ${v0} -> ${v}${u} (+${d}, over 10% and the ${+fl.toFixed(2)}${u} floor)`);
      else if (v < v0 / 1.1 && -d > fl) o.improved.push(`${n} ${m}: ${v0} -> ${v}${u}`);
    }
  }
  return o;
}

/* --init over some journeys (--journeys) leaves the others' entries as they were */
const ours = (k) => NAMES.includes(k.split(' ')[0]);
const others = (o) => Object.fromEntries(Object.entries(o).filter(([k]) => !ours(k)));
const summary = [];
let failed = false;
for (const eng of engines) {
  const block = blockingOf(eng), cand = join(dirs[0], 'baseline', cls, `journeys-${eng}.json`);
  if (mode === 'init') {
    const b = record(eng), old = existsSync(baseFile(eng)) ? readJson(baseFile(eng)) : null;
    if (old) Object.assign(b, { red: { ...others(old.red), ...b.red }, na: [...(old.na || []).filter((k) => !ours(k)), ...b.na], numbers: { ...others(old.numbers), ...b.numbers } });
    save(baseFile(eng), b);
    console.log(`q4 ${eng} (${cls}): baseline written from ${dirs.length} runs, ${Object.keys(b.red).length} on the red list (${Object.values(b.red).filter(isFlaky).length} flaky), ${b.na.length} n/a`);
    continue;
  }
  /* every check leaves what --init would write, so CI's first run hands a maintainer the file to commit */
  save(cand, record(eng));
  const { r, base } = load(dirs[0], eng);
  console.log(`\n== q4 journeys: ${eng} (${r.engine}), runner class ${cls}, blocking: ${block} ==`);
  if (!existsSync(baseFile(eng))) {
    warn(`q4 ${eng}: no baseline for runner class ${cls} (${baseFile(eng)}); the candidate is ${cand}`);
    summary.push(`### Q4 ${eng}: no baseline for \`${cls}\`; the candidate is in the artefact (\`baseline/${cls}/\`)`);
    if (block !== 'report') failed = true;
    continue;
  }
  const b = readJson(baseFile(eng));
  const o = judge(base, b, r);
  if (mode) {
    const runs = dirs.map((d) => load(d, eng).base), all = runs.map((x) => judge(x, b, r));
    const bad = all.flatMap((x) => x.findings);
    if (bad.length) { console.error(`q4 ${eng}: --${mode} refused: ${bad.length} goal findings in the runs; fix them, nothing was written`); bad.forEach((x) => console.error('  ' + x)); failed = true; continue; }
    if (mode === 'write') {
      /* an entry goes only when its goal passed in every run given; a single lucky run lowers nothing */
      const passedAll = (k) => runs.every((x) => statesOf(x[k.split(' ')[0]])[k.split(' ')[1]] === 'pass');
      const red = Object.fromEntries(Object.entries(b.red).filter(([k]) => !ours(k) || !passedAll(k)));
      save(baseFile(eng), { ...b, red });
      console.log(`q4 ${eng}: red list ${Object.keys(b.red).length} -> ${Object.keys(red).length} (passed in all ${runs.length} runs)`);
    } else {
      const f = record(eng); save(baseFile(eng), { ...b, engine: f.engine, recorded: f.recorded, runs: f.runs, numbers: { ...others(b.numbers), ...f.numbers } });
      console.log(`q4 ${eng}: numbers re-recorded from ${runs.length} runs`);
    }
    continue;
  }
  const count = (g) => o.goals.filter((x) => x.k.endsWith(' ' + g));
  const rows = Object.keys(GOALS).map((g) => { const c = count(g); return [g, c.filter((x) => x.s === 'pass').length, c.filter((x) => NOT_PASS.has(x.s)).length, c.filter((x) => x.s === 'n/a').length, c.filter((x) => x.listed).length]; });
  console.log('goal  pass  not passing  n/a   listed');
  for (const [g, p, f, n, l] of rows) console.log(`${g.padEnd(5)} ${String(p).padStart(4)}  ${String(f).padStart(11)}  ${String(n).padStart(3)}   ${l}`);
  const flakyN = Object.values(b.red).filter(isFlaky).length;
  console.log(`red list: ${Object.keys(b.red).length} entries, ${flakyN} flaky (${b.recorded}, ${b.runs}); R8 is G4's own count, so it duplicates G4`);
  const nm = Object.entries(NOT_MEASURED).filter(([k]) => !(k === 'R10 webkit' && !eng.startsWith('webkit')));
  for (const [k, why] of nm) console.log(`not measured yet: ${k}: ${why}`);
  if (o.drift) warn(`q4 ${eng}: ${o.drift}`);
  for (const x of o.flaky) console.log('flaky: ' + x);
  for (const x of o.notes) console.log('note: ' + x);
  for (const x of o.improved) console.log('improved: ' + x + ' (re-record with --refresh to hold it)');
  for (const x of o.stale) warn('stale: ' + x);
  const holdGoals = block !== 'report', holdNumbers = block === 'all' && o.comparable;
  for (const x of o.findings) console.error((holdGoals ? 'finding: ' : 'finding (reported): ') + x);
  for (const x of o.regressions) console.error((holdNumbers ? 'regression: ' : 'regression (reported): ') + x);
  /* a clean run has no goal finding (or, for numbers, no regression); the counts gate each step of the phase-in (README) */
  const clean = { goals: !o.findings.length, numbers: !o.findings.length && !o.regressions.length };
  let streak = null;
  if (opt('streak', false)) {
    const f = String(opt('streak')), prev = existsSync(f) ? readJson(f) : { goals: 0, numbers: 0, runs: 0 };
    streak = { goals: clean.goals ? prev.goals + 1 : 0, numbers: clean.numbers ? prev.numbers + 1 : 0, runs: prev.runs + 1 };
    mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, JSON.stringify(streak) + '\n');
  }
  /* the journeys to run again: CI fails only on a finding that comes back; past four flagged, a retry would not change the verdict */
  const flagged = [...new Set([...(holdGoals ? o.findings : []), ...(holdNumbers ? o.regressions : [])].map((x) => x.split(' ')[0]))].sort(byKey);
  if (flagged.length && flagged.length <= 4) writeFileSync(join(dirs[0], `q4-retry-${eng}.txt`), flagged.join(',') + '\n');
  else if (flagged.length) console.error(`q4 ${eng}: ${flagged.length} journeys flagged: no retry`);
  writeFileSync(join(dirs[0], `q4-check-${eng}.json`), JSON.stringify({ engine: eng, version: r.engine, cls, block, clean, streak, flagged, ...o }, null, 1));
  if (flagged.length) failed = true;
  console.log(`q4 ${eng}: ${o.findings.length} goal findings, ${o.stale.length} stale, ${o.regressions.length} number regressions` +
    (streak ? `; clean runs in a row: goals ${streak.goals}, numbers ${streak.numbers}` : ''));
  const notPassing = o.goals.filter((x) => NOT_PASS.has(x.s)).map((x) => `${x.k} ${x.s}${x.listed ? '' : ' (new)'}`);
  summary.push(`### Q4 ${eng} (${r.engine}), blocking: ${block}`, '', '| goal | pass | not passing | n/a | listed |', '|---|---|---|---|---|',
    ...rows.map((x) => '| ' + x.join(' | ') + ' |'), '',
    `This run: ${clean.goals ? 'clean' : 'not clean'} on goals, ${clean.numbers ? 'clean' : 'not clean'} on numbers.` +
      (streak ? ` Clean runs in a row on this branch: goals ${streak.goals}, numbers ${streak.numbers}.` : ''),
    `Red list ${Object.keys(b.red).length} (${flakyN} flaky). Findings: ${o.findings.join('; ') || 'none'}. Regressions: ${o.regressions.join('; ') || 'none'}.`,
    `Stale: ${o.stale.map((x) => x.split(':')[0]).join(', ') || 'none'}. Not measured yet: ${nm.map(([k]) => k).join(', ')}.`, '',
    `<details><summary>Every goal not passing (${notPassing.length})</summary>\n\n${notPassing.join('<br>')}\n</details>`,
    `<details><summary>Numbers (baseline ${b.recorded})</summary>\n\n${NAMES.map((n) => base[n] ? `${n}: ${JSON.stringify(numbersOf(base[n]))}` : '').filter(Boolean).join('<br>')}\n</details>`, '');
}
if (summary.length && process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary.join('\n') + '\n');
process.exit(failed ? 1 : 0);
