#!/usr/bin/env node
/* Q4's verdict (L-code-27): what journey-check.mjs flagged is rerun on this runner, base build against head, interleaved, five rounds
   each, and judged by journey-verdict.mjs. It writes the job summary's A/B table and the clean-run count. README.md, "Q4 in CI". */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GOALS, METRICS } from './journey-goals.mjs';
import { BOTH, ROUNDS, goalVerdict, nextStreak, numberVerdict, passesFor, pickJourneys, restartNote, verdicts } from './journey-verdict.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const MARGIN_MIN = 10;
const opt = (k, d) => { const i = argv.indexOf('--' + k); return i < 0 ? d : (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : true); };
if (opt('help', false)) {
  console.log(`node tests/perf/journey-ab.mjs --dir DIR --engines chromium [options]
  --dir DIR             holds q4-check-<engine>.json from journey-check.mjs; the rounds go to DIR/ab/<side>-<n>/
  --base-dist DIR       the base build's dist-e2e (vite build --mode e2e of the base commit); without it nothing can be cleared
  --base-label TEXT     what base is, for the summary (e.g. HEAD^1 abc1234)
  --base-sha SHA        base's commit: whether the stored baseline was already in it ("fails on base too" for numbers)
  --head-sha SHA        stored with the clean-run count; the next run's base
  --same-ui [head]      base and head have the same apps/desktop/ui (head: the last judged head is HEAD): not clean
  --rounds N            rounds per side (default ${ROUNDS}; the rules are written for ${ROUNDS})
  --base-variant NAME   the variant base runs (default: the one the check judged); a fake regression on head only
  --streak FILE         the previous clean-run counts (JSON); the new counts are written back to it
  --class NAME          the runner class, for the baseline's hash when the first pass broke (else the check's class)
  --record              a q4_record run: the clean-run counts stay as they were
  --deadline-min N      start no round N minutes after --start (the job's timeout); the items then stay real, unjudged
  --step-timeout-min N  the step's own timeout (from this process's start): no round starts in its last ${MARGIN_MIN} minutes
  --start EPOCH         the job's start in epoch seconds (default: now)
  --python PATH         passed to run.mjs`);
  process.exit(0);
}
const dir = String(opt('dir', 'q4-report')), engines = String(opt('engines', 'chromium')).split(',');
const rounds = +opt('rounds', ROUNDS), baseDist = opt('base-dist', false) ? resolve(String(opt('base-dist'))) : null;
const GH = !!process.env.GITHUB_ACTIONS, ROUND_MIN = 20;
/* stop at whichever comes first: the deadline from the job's start (--start), or the step's timeout less a round's margin */
const NOW0 = Date.now(), T0 = opt('start', false) ? +opt('start') * 1000 : NOW0;
const STOP = Math.min(opt('deadline-min', false) ? T0 + +opt('deadline-min') * 60000 : Infinity,
  opt('step-timeout-min', false) ? NOW0 + (+opt('step-timeout-min') - MARGIN_MIN) * 60000 : Infinity);
const readJson = (f) => JSON.parse(readFileSync(f, 'utf8'));
const summary = [];
let failed = false;
const record = !!opt('record', false), sameUi = opt('same-ui', false);
/* the clean-run count, from the count this process found: record runs leave it alone, a broken or unjudged run resets it, and
   only a run that judged everything it flagged stores its head as the next run's base */
const SF = opt('streak', false) ? String(opt('streak')) : null;
const PREV = SF && existsSync(SF) ? readJson(SF) : null;
function writeStreak(clean, judged = false, hold = false, baseline = undefined) {
  if (!SF) return null;
  const s = nextStreak(PREV, clean, record, judged && opt('head-sha', false) ? String(opt('head-sha')) : null, hold, baseline);
  mkdirSync(dirname(SF), { recursive: true }); writeFileSync(SF, JSON.stringify(s) + '\n');
  return s;
}
/* the sha256 of baselines/<class>/journeys-<engine>.json (null when missing; undefined with no class); stored with the count */
const baselineHash = (cls, eng) => {
  if (!cls) return undefined;
  const f = join(HERE, 'baselines', String(cls), `journeys-${eng}.json`);
  return existsSync(f) ? createHash('sha256').update(readFileSync(f)).digest('hex') : null;
};
const restartText = (bh) => (SF && !record && restartNote(PREV, bh) ? ' ' + restartNote(PREV, bh) : '');
const streakText = (s, hold, bh) => (record ? ' Record run, streak unchanged.' : hold ? ' Same UI, streak held.' : '') + restartText(bh) +
  (s ? ` Clean runs in a row on this branch: goals ${s.goals}, numbers ${s.numbers}.` : '');
const NOT_CLEAN = { goals: false, numbers: false };
/* whether base already held the stored baseline file: true for the same blob, false only when a base that resolves lacks the
   file, null otherwise (unknown, or changed since), which counts as before (fail closed) */
function baselineBeforeBase(file) {
  const sha = opt('base-sha', false);
  if (!sha || !existsSync(file)) return null;
  const git = (...a) => spawnSync('git', a, { cwd: HERE, encoding: 'utf8' });
  if (git('cat-file', '-e', `${sha}^{commit}`).status !== 0) return null;
  const top = git('rev-parse', '--show-toplevel').stdout.trim(), rel = relative(top, file);
  const inBase = git('rev-parse', '--verify', '--quiet', `${sha}:${rel}`), now = git('hash-object', file);
  if (inBase.status !== 0) return false;
  return now.status === 0 && inBase.stdout.trim() === now.stdout.trim() ? true : null;
}

/* one round on one side: every rerun journey once, in a fresh run.mjs (its own server, so base and head never share a page) */
function round(eng, side, n, names, passes, variant) {
  const out = join(dir, 'ab', `${side}-${n}`, `journeys-${eng}.json`);
  const args = [join(HERE, 'run.mjs'), '--scenarios', names.join(','), '--engines', eng, '--passes', passes.join(','), '--repeat', '1',
    '--variants', variant, '--out', out, ...(side === 'base' ? ['--dist', baseDist] : []), ...(opt('python', false) ? ['--python', String(opt('python'))] : [])];
  console.log(`q4 a/b ${eng}: ${side} round ${n}/${rounds}: ${names.join(',')} (${passes.join(',')})`);
  /* a hung round must not eat the job: past ROUND_MIN, or 2 minutes before the stop, it is killed and counts as missing */
  const timeout = Math.min(ROUND_MIN * 60000, STOP - Date.now() - 120000);
  if (timeout <= 0) { console.error(`q4 a/b ${eng}: no time left for ${side} round ${n}: stopped`); return undefined; }
  const r = spawnSync(process.execPath, args, { stdio: ['ignore', 'inherit', 'inherit'], timeout, killSignal: 'SIGKILL' });
  if (r.status !== 0 || !existsSync(out)) { console.error(`q4 a/b ${eng}: ${side} round ${n} failed (exit ${r.status}${r.error ? ', ' + r.error.code : ''})`); return null; }
  return readJson(out).variants[variant] || null;
}

/* "fails on base too": the red-list rows (or baseline numbers) to add, so the item stops being flagged */
function fixes(rows, c, eng) {
  const both = rows.filter((r) => r.verdict === BOTH);
  if (!both.length) return [];
  return [`Fails on base too: add to \`tests/perf/baselines/${c.cls}/journeys-${eng}.json\` (with a LEDGER row): ` +
    both.map((r) => (r.kind === 'goal' ? `\`"${r.j} ${r.what}": ${r.fix}\`` : `${r.j} ${r.fix}`)).join('; ') + '.', ''];
}
for (const eng of engines) {
  const f = join(dir, `q4-check-${eng}.json`);
  const stub = (why, st) => writeFileSync(join(dir, `q4-verdict-${eng}.json`), JSON.stringify({ engine: eng, record, why, clean: NOT_CLEAN, streak: st, rows: [] }, null, 1));
  if (!existsSync(f)) {
    const bh = baselineHash(opt('class', false), eng), st = writeStreak(NOT_CLEAN, false, false, bh);
    console.error(`q4 a/b ${eng}: no ${f}: the first pass broke; the clean-run count is reset`);
    summary.push(`### Q4 ${eng}: the first pass broke (no \`q4-check-${eng}.json\`); not clean.` + streakText(st, false, bh), '');
    mkdirSync(dir, { recursive: true }); stub('the first pass broke', st);
    failed = true; continue;
  }
  const c = readJson(f), block = c.block || 'report', variant = c.variant || 'baseline';
  const baseVariant = String(opt('base-variant', variant)), bh = baselineHash(c.cls || opt('class', false), eng);
  if (c.noBaseline) {
    const st = writeStreak(NOT_CLEAN, false, false, bh);
    summary.push(`### Q4 ${eng}: no verdict, no baseline for \`${c.cls}\`; not clean.` + streakText(st, false, bh), '');
    stub('no baseline for ' + c.cls, st);
    if (block !== 'report') failed = true;
    continue;
  }
  const items = c.items || [];
  const { run, over } = pickJourneys(items);
  const rerun = items.filter((x) => run.includes(x.j) && x.src !== 'hard');
  const sides = { base: [], head: [] };
  if (run.length && baseDist && existsSync(join(baseDist, 'index.html'))) {
    const passes = passesFor(rerun, eng);
    /* interleaved, base first: a drift in the runner over the job lands on both sides alike */
    writeStreak(NOT_CLEAN, false, false, bh);   /* a run killed mid-A/B must not keep the last clean count */
    /* checked before every round; a round with no time left returns undefined and ends the A/B */
    outer: for (let n = 1; n <= rounds; n++) {
      for (const [side, v] of [['base', baseVariant], ['head', variant]]) {
        const r = Date.now() >= STOP ? undefined : round(eng, side, n, run, passes, v);
        if (r === undefined) { console.error(`q4 a/b ${eng}: out of time in round ${n}: stopped, the rest stays unjudged`); break outer; }
        sides[side].push(r);
      }
    }
  } else if (run.length) console.error(`q4 a/b ${eng}: no base build (--base-dist ${baseDist}): the flagged items stay real`);
  const goalStates = (side, x) => sides[side].map((r) => (r ? GOALS[x.what](r[x.j] || {}) : 'error'));
  const numbers = (side, x) => sides[side].map((r) => r && r[x.j] && METRICS[x.what].get(r[x.j])).filter((v) => typeof v === 'number');
  const before = items.some((x) => x.kind === 'number') ? baselineBeforeBase(join(HERE, 'baselines', c.cls, `journeys-${eng}.json`)) : null;
  const judge = (x) => (x.kind === 'goal' ? goalVerdict(goalStates('base', x), goalStates('head', x), x.src)
    : numberVerdict(x.what, numbers('base', x), numbers('head', x), sides.head.find((r) => r && r[x.j])?.[x.j], { was: x.was, baselineBeforeBase: before }));
  const comparable = c.comparable !== false;
  const { rows, clean, hold } = verdicts(items, run, judge, { comparable, sameUi: !!sameUi });
  /* judged: every item that needed the A/B got all its rounds on a base build, nothing past the cap, no hard item */
  const judged = !over.length && !items.some((x) => x.src === 'hard') && (!rerun.length || (sides.base.length === rounds && sides.head.length === rounds && sides.base.every(Boolean) && sides.head.every(Boolean)));
  const streak = writeStreak(clean, judged, hold, bh);
  const holdGoals = block !== 'report', holdNumbers = block === 'all';
  const real = rows.filter((r) => r.real), fails = real.filter((r) => (r.kind === 'goal' ? holdGoals : holdNumbers));
  if (fails.length) failed = true;
  const label = (r) => `${r.j} ${r.what}` + (r.src === 'flaky' ? ' (flaky)' : '');
  const verdict = (r) => r.verdict;
  console.log(`\n== q4 a/b ${eng}: base ${opt('base-label', baseDist || 'none')}, ${sides.head.length ? run.join(',') + ' rerun' : 'nothing rerun'}` +
    (over.length ? `, past the cap: ${over.join(',')}` : '') + `, blocking: ${block} ==`);
  for (const r of rows) console.log(`${verdict(r).padEnd(17)} ${label(r)}: ${r.why}; base ${r.base}; head ${r.head}` + (r.fix ? `; red list: ${r.fix}` : ''));
  const notes = [...(sameUi === 'head' ? ['the last judged head is HEAD itself (a run of the same commit again): the clean-run count holds']
    : sameUi ? ['base and head have the same apps/desktop/ui: this A/B compares one UI with itself, so the clean-run count holds'] : []),
    ...(comparable ? [] : [`numbers not held: ${c.drift || 'the baseline is from another engine build'}`])];
  notes.forEach((x) => console.log('note: ' + x));
  console.log(`q4 a/b ${eng}: ${real.length} real of ${rows.length} flagged, ${fails.length} failing the job; clean on goals ${clean.goals}, numbers ${clean.numbers};` +
    streakText(streak, hold && clean.goals, bh));
  writeFileSync(join(dir, `q4-verdict-${eng}.json`), JSON.stringify({ engine: eng, block, base: opt('base-label', null), record, sameUi, comparable, run, over, clean, streak, rows }, null, 1));
  const cell = (s) => String(s).replace(/\|/g, '/');
  summary.push(`### Q4 ${eng}: the A/B (base ${cell(opt('base-label', 'none'))}, ${rounds} rounds each side, interleaved)`, '',
    rows.length ? '| item | first pass | base | head | verdict |\n|---|---|---|---|---|\n' +
      rows.map((r) => `| ${cell(label(r))} | ${cell(r.text || '')} | ${cell(r.base)} | ${cell(r.head)} | **${verdict(r)}**: ${cell(r.why)} |`).join('\n') : 'Nothing flagged.', '',
    ...fixes(rows, c, eng), ...notes.map((x) => `Note: ${x}.`),
    `This run: ${clean.goals ? 'clean' : 'not clean'} on goals, ${clean.numbers ? 'clean' : comparable ? 'not clean' : 'not clean (numbers not held)'} on numbers` +
      ` (blocking ${block}: ${fails.length} real items fail the job).` + streakText(streak, hold && clean.goals, bh), '');
}
if (summary.length && GH && process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary.join('\n') + '\n');
process.exit(failed ? 1 : 0);
