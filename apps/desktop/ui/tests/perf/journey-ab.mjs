#!/usr/bin/env node
/* Q4's verdict (L-code-27): what journey-check.mjs flagged is rerun on this runner, base build against head, interleaved, five rounds
   each, and judged by journey-verdict.mjs. It writes the job summary's A/B table and the clean-run count. README.md, "Q4 in CI". */
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GOALS, METRICS } from './journey-goals.mjs';
import { ROUNDS, goalVerdict, nextStreak, numberVerdict, passesFor, pickJourneys, verdicts } from './journey-verdict.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf('--' + k); return i < 0 ? d : (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : true); };
if (opt('help', false)) {
  console.log(`node tests/perf/journey-ab.mjs --dir DIR --engines chromium [options]
  --dir DIR             holds q4-check-<engine>.json from journey-check.mjs; the rounds go to DIR/ab/<side>-<n>/
  --base-dist DIR       the base build's dist-e2e (vite build --mode e2e of the base commit); without it nothing can be cleared
  --base-label TEXT     what base is, for the summary (e.g. merge-base abc1234)
  --rounds N            rounds per side (default ${ROUNDS}; the rules are written for ${ROUNDS})
  --base-variant NAME   the variant base runs (default: the one the check judged); a fake regression on head only
  --streak FILE         the previous clean-run counts (JSON); the new counts are written back to it
  --record              a q4_record run: the clean-run counts stay as they were
  --deadline-min N      start no round pair after N minutes (the job's timeout); the items then stay real, unjudged
  --python PATH         passed to run.mjs`);
  process.exit(0);
}
const dir = String(opt('dir', 'q4-report')), engines = String(opt('engines', 'chromium')).split(',');
const rounds = +opt('rounds', ROUNDS), baseDist = opt('base-dist', false) ? resolve(String(opt('base-dist'))) : null;
const GH = !!process.env.GITHUB_ACTIONS;
const readJson = (f) => JSON.parse(readFileSync(f, 'utf8'));
const summary = [];
let failed = false;

/* one round on one side: every rerun journey once, in a fresh run.mjs (its own server, so base and head never share a page) */
function round(eng, side, n, names, passes, variant) {
  const out = join(dir, 'ab', `${side}-${n}`, `journeys-${eng}.json`);
  const args = [join(HERE, 'run.mjs'), '--scenarios', names.join(','), '--engines', eng, '--passes', passes.join(','), '--repeat', '1',
    '--variants', variant, '--out', out, ...(side === 'base' ? ['--dist', baseDist] : []), ...(opt('python', false) ? ['--python', String(opt('python'))] : [])];
  console.log(`q4 a/b ${eng}: ${side} round ${n}/${rounds}: ${names.join(',')} (${passes.join(',')})`);
  const r = spawnSync(process.execPath, args, { stdio: ['ignore', 'inherit', 'inherit'] });
  if (r.status !== 0 || !existsSync(out)) { console.error(`q4 a/b ${eng}: ${side} round ${n} failed (exit ${r.status})`); return null; }
  return readJson(out).variants[variant] || null;
}

for (const eng of engines) {
  const f = join(dir, `q4-check-${eng}.json`);
  if (!existsSync(f)) { console.error(`q4 a/b ${eng}: no ${f} (run journey-check.mjs first)`); failed = true; continue; }
  const c = readJson(f), block = c.block || 'report', variant = c.variant || 'baseline';
  const baseVariant = String(opt('base-variant', variant));
  if (c.noBaseline) {
    summary.push(`### Q4 ${eng}: no verdict, no baseline for \`${c.cls}\``, '');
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
    const t0 = Date.now(), deadline = +opt('deadline-min', 0) * 60000;
    for (let n = 1; n <= rounds; n++) {
      if (deadline && Date.now() - t0 > deadline) { console.error(`q4 a/b ${eng}: past ${opt('deadline-min')} minutes after ${n - 1} rounds: stopped`); break; }
      sides.base.push(round(eng, 'base', n, run, passes, baseVariant));
      sides.head.push(round(eng, 'head', n, run, passes, variant));
    }
  } else if (run.length) console.error(`q4 a/b ${eng}: no base build (--base-dist ${baseDist}): the flagged items stay real`);
  const goalStates = (side, x) => sides[side].map((r) => (r ? GOALS[x.what](r[x.j] || {}) : 'error'));
  const numbers = (side, x) => sides[side].map((r) => r && r[x.j] && METRICS[x.what].get(r[x.j])).filter((v) => typeof v === 'number');
  const judge = (x) => (x.kind === 'goal' ? goalVerdict(goalStates('base', x), goalStates('head', x))
    : numberVerdict(x.what, numbers('base', x), numbers('head', x), sides.head.find((r) => r && r[x.j])?.[x.j]));
  const { rows, clean } = verdicts(items, run, judge);

  let streak = null;
  const record = !!opt('record', false);
  const streakText = () => (record ? ' Record run, streak unchanged.' : '') + (streak ? ` Clean runs in a row on this branch: goals ${streak.goals}, numbers ${streak.numbers}.` : '');
  if (opt('streak', false)) {
    const sf = String(opt('streak'));
    streak = nextStreak(existsSync(sf) ? readJson(sf) : null, clean, record);
    mkdirSync(dirname(sf), { recursive: true }); writeFileSync(sf, JSON.stringify(streak) + '\n');
  }
  const holdGoals = block !== 'report', holdNumbers = block === 'all';
  const real = rows.filter((r) => r.real), fails = real.filter((r) => (r.kind === 'goal' ? holdGoals : holdNumbers));
  if (fails.length) failed = true;
  const label = (r) => `${r.j} ${r.what}` + (r.src === 'flaky' ? ' (flaky)' : '');
  const verdict = (r) => (r.real ? 'real' : 'noise (A/B)');
  console.log(`\n== q4 a/b ${eng}: base ${opt('base-label', baseDist || 'none')}, ${sides.head.length ? run.join(',') + ' rerun' : 'nothing rerun'}` +
    (over.length ? `, past the cap: ${over.join(',')}` : '') + `, blocking: ${block} ==`);
  for (const r of rows) console.log(`${verdict(r).padEnd(12)} ${label(r)}: ${r.why}; base ${r.base}; head ${r.head}`);
  console.log(`q4 a/b ${eng}: ${real.length} real of ${rows.length} flagged, ${fails.length} failing the job; clean on goals ${clean.goals}, numbers ${clean.numbers}` +
    (record ? '; record run, streak unchanged' : '') + (streak ? `; clean runs in a row: goals ${streak.goals}, numbers ${streak.numbers}` : ''));
  writeFileSync(join(dir, `q4-verdict-${eng}.json`), JSON.stringify({ engine: eng, block, base: opt('base-label', null), record, run, over, clean, streak, rows }, null, 1));
  const cell = (s) => String(s).replace(/\|/g, '/');
  summary.push(`### Q4 ${eng}: the A/B (base ${cell(opt('base-label', 'none'))}, ${rounds} rounds each side, interleaved)`, '',
    rows.length ? '| item | first pass | base | head | verdict |\n|---|---|---|---|---|\n' +
      rows.map((r) => `| ${cell(label(r))} | ${cell(r.text || '')} | ${cell(r.base)} | ${cell(r.head)} | **${verdict(r)}**: ${cell(r.why)} |`).join('\n') : 'Nothing flagged.', '',
    `This run: ${clean.goals ? 'clean' : 'not clean'} on goals, ${clean.numbers ? 'clean' : 'not clean'} on numbers` +
      ` (blocking ${block}: ${fails.length} real items fail the job).` + streakText(), '');
}
if (summary.length && GH && process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary.join('\n') + '\n');
process.exit(failed ? 1 : 0);
