/* Q4's A/B rules (journey-verdict.mjs, L-code-27). node --test tests/perf/journey-verdict.test.mjs; CI runs it in the checks job. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GOALS, g3, metricsFor, noData } from './journey-goals.mjs';
import { BOTH, CAP, NOISE, REAL, baselineHashOf, goalVerdict, nextStreak, numberVerdict, passesFor, pickJourneys, restartNote, verdicts } from './journey-verdict.mjs';

const r = (s) => s.split(' ');
const tj = (frames) => ({ timing: { runs: 1, frames } });

test('a goal is real only when head misses it in 4 of 5 rounds or more and base in 1 or fewer', () => {
  assert.equal(goalVerdict(r('pass pass pass pass pass'), r('fail fail fail fail fail')).real, true);
  assert.equal(goalVerdict(r('fail pass pass pass pass'), r('fail fail pass fail fail')).real, true);
  assert.equal(goalVerdict(r('pass pass pass pass pass'), r('fail fail fail pass pass')).real, false);
  /* a flaky single-frame goal on the same build, listed flaky: noise */
  assert.equal(goalVerdict(r('fail pass fail pass pass'), r('pass fail pass fail pass'), 'flaky').verdict, NOISE);
  /* a head miss or two with base clean is a fluke */
  assert.equal(goalVerdict(r('pass pass pass pass pass'), r('fail pass pass pass pass')).verdict, NOISE);
});

test('a goal that fails on base too: real when unlisted, or listed flaky with no pass on either side (L-code-32)', () => {
  const unlisted = goalVerdict(r('fail fail pass pass pass'), r('fail fail fail fail fail'), 'new');
  assert.deepEqual([unlisted.real, unlisted.verdict, unlisted.fix], [true, BOTH, '"fail", or fix it (head missed it in 5 of 5)']);
  const flips = goalVerdict(r('fail fail pass pass pass'), r('fail pass fail pass fail'), 'new');
  assert.deepEqual([flips.real, flips.verdict, flips.fix], [true, BOTH, '"flaky: passed in 5 of 10 A/B rounds"']);
  const never = goalVerdict(r('fail fail fail fail fail'), r('fail fail fail fail fail'), 'flaky');
  assert.deepEqual([never.real, never.verdict, never.fix], [true, BOTH, '"fail"']);
  assert.equal(goalVerdict(r('fail fail fail fail fail'), r('fail fail fail fail fail'), 'new').fix, '"fail"');
  const flaky = goalVerdict(r('fail fail pass fail pass'), r('fail fail fail fail fail'), 'flaky');
  assert.deepEqual([flaky.real, flaky.verdict], [false, NOISE]);
  /* fails on base too never counts the run clean */
  const v = verdicts([{ j: 'j6', kind: 'goal', what: 'G1', src: 'new' }], ['j6'], () => unlisted);
  assert.deepEqual([v.rows[0].verdict, v.clean.goals], [BOTH, false]);
  /* unknown misses as fail does (never a pass) */
  assert.equal(goalVerdict(r('pass pass pass pass pass'), r('unknown unknown unknown unknown pass')).real, true);
});

test('a goal base cannot run, or with rounds missing, stays real', () => {
  assert.match(goalVerdict(r('error pass pass pass pass'), r('fail pass pass pass pass')).why, /base could not run/);
  assert.equal(goalVerdict(r('error pass pass pass pass'), r('pass pass pass pass pass')).real, true);
  assert.equal(goalVerdict(r('pass pass pass'), r('pass pass pass pass pass')).real, true);
  /* a head error is a miss */
  assert.equal(goalVerdict(r('pass pass pass pass pass'), r('error error fail fail pass')).real, true);
});

test('a number is real when head\'s median is over base\'s by 10% and the floor', () => {
  assert.equal(numberVerdict('p95', [16.7, 16.8, 16.8, 16.7, 16.9], [35, 35.1, 16.8, 36, 34.9]).real, true);
  /* over 10% but under one frame */
  assert.equal(numberVerdict('p95', [16.7, 16.8, 16.8, 16.7, 16.9], [25, 25, 25, 25, 25]).real, false);
  /* medians: two bad head rounds do not make a regression */
  assert.equal(numberVerdict('p95', [16.8, 16.8, 16.8, 16.8, 16.8], [50, 50, 16.8, 16.8, 16.8]).real, false);
  assert.equal(numberVerdict('over20', [0, 1, 0, 0, 1], [4, 3, 5, 3, 4]).real, true);
  /* the 2-frame floor holds in the A/B too: a 1-frame floor called known noise real in the replay (L-code-27) */
  assert.equal(numberVerdict('over20', [0, 1, 0, 0, 1], [2, 2, 1, 2, 2]).real, false);
  /* % over budget: one point, or two frames' share of a short journey */
  assert.equal(numberVerdict('pctOver', [1, 1, 1, 1, 1], [2.5, 2.5, 2.5, 2.5, 2.5], tj(1000)).real, true);
  assert.equal(numberVerdict('pctOver', [1, 1, 1, 1, 1], [2.5, 2.5, 2.5, 2.5, 2.5], tj(100)).real, false);
  assert.equal(numberVerdict('g4', [0, 0, 0, 0, 0], [1, 1, 1, 0, 1]).real, true);
  assert.equal(numberVerdict('overMs', [400, 410, 390, 420, 405], [600, 610, 590, 620, 605]).real, true);
  assert.equal(numberVerdict('p95', [16.8, 16.8], [50, 50, 50, 50, 50]).real, true, 'too few base values: unjudged, real');
});

test('a number over the stored baseline on both sides fails on base too when the baseline is older than base', () => {
  const b = [9, 9, 10, 9, 9], h = [9, 10, 9, 9, 9];
  const older = numberVerdict('over20', b, h, undefined, { was: 2, baselineBeforeBase: true });
  assert.deepEqual([older.real, older.verdict], [true, BOTH]);
  assert.equal(numberVerdict('over20', b, h, undefined, { was: 2 }).verdict, BOTH, 'unknown counts as older (fail closed)');
  const newer = numberVerdict('over20', b, h, undefined, { was: 2, baselineBeforeBase: false });
  assert.deepEqual([newer.real, newer.verdict], [false, NOISE]);
  assert.equal(numberVerdict('over20', [2, 2, 2, 2, 2], [2, 3, 2, 2, 2], undefined, { was: 2 }).verdict, NOISE);
});

test('a same-UI run holds the count; numbers on another engine build are not clean', () => {
  const noise = () => ({ real: false, verdict: NOISE, why: '', base: '', head: '' });
  const items = [{ j: 'j2', kind: 'number', what: 'p95', src: 'regression' }];
  assert.deepEqual(verdicts(items, ['j2'], noise).clean, { goals: true, numbers: true });
  const same = verdicts(items, ['j2'], noise, { sameUi: true });
  assert.deepEqual([same.clean, same.hold], [{ goals: true, numbers: true }, true]);
  const prev = { goals: 3, numbers: 2, runs: 7 };
  assert.deepEqual(nextStreak(prev, same.clean, false, null, same.hold), { goals: 3, numbers: 2, runs: 8 }, 'held: no increment, no reset');
  const realSame = verdicts([{ j: 'j3', kind: 'goal', what: 'G1', src: 'new' }], ['j3'], () => ({ real: true, why: '', base: '', head: '' }), { sameUi: true });
  assert.deepEqual(nextStreak(prev, realSame.clean, false, null, realSame.hold), { goals: 0, numbers: 0, runs: 8 }, 'a real finding still resets');
  assert.deepEqual(verdicts([], [], noise, { comparable: false }).clean, { goals: true, numbers: false });
  assert.equal(verdicts(items, ['j2'], () => ({ real: true, why: '', base: '', head: '' })).rows[0].verdict, REAL);
});

test('webkit-cpu scroll journeys are held by p95, p99 and time over budget, not frame share (L-code-30)', () => {
  assert.deepEqual(metricsFor('webkit-cpu', 'j8'), ['p95', 'p99', 'overMs', 'g3']);
  assert.ok(metricsFor('chromium', 'j8').includes('pctOver'));
  assert.ok(metricsFor('webkit-cpu', 'j2').includes('pctOver'));
});

const it = (j, kind, what, src, x = {}) => ({ j, kind, what, src, ...x });
test('the cap reruns the 4 worst journeys; past it a finding stays real and a flaky goal stays allowed', () => {
  const items = [it('j1', 'goal', 'G1', 'flaky'), it('j2', 'goal', 'G1', 'new'), it('j2', 'number', 'p95', 'regression', { rel: 3 }),
    it('j3', 'number', 'over20', 'regression', { rel: 2 }), it('j4', 'number', 'p95', 'regression', { rel: 1.5 }), it('j5', 'goal', 'G1', 'new'),
    it('j6', 'goal', 'G2', 'hard', { state: 'error' })];
  const { run, over } = pickJourneys(items);
  assert.equal(run.length, CAP);
  assert.deepEqual(run, ['j2', 'j3', 'j4', 'j5']);
  assert.deepEqual(over, ['j1']);
  const v = verdicts(items, run, () => ({ real: false, why: 'noise', base: '', head: '' }));
  assert.equal(v.rows.find((x) => x.j === 'j1').real, false);
  assert.equal(v.rows.find((x) => x.j === 'j6').real, true);
  assert.deepEqual(v.clean, { goals: false, numbers: false });
  const w = verdicts([items[0], items[1]], ['j1', 'j2'], () => ({ real: false, why: 'noise', base: '', head: '' }));
  assert.deepEqual(w.clean, { goals: true, numbers: true });
  const n = verdicts([items[2]], ['j2'], () => ({ real: true, why: '', base: '', head: '' }));
  assert.deepEqual(n.clean, { goals: true, numbers: false });
});

test('a round runs only the passes its items need', () => {
  assert.deepEqual(passesFor([it('j3', 'goal', 'G1', 'new'), it('j3', 'number', 'p95', 'regression')], 'chromium'), ['timing']);
  assert.deepEqual(passesFor([it('j3', 'goal', 'G1', 'new')], 'webkit-cpu'), ['timing', 'probe']);
  assert.deepEqual(passesFor([it('j6', 'goal', 'R9', 'flaky'), it('j6', 'goal', 'R10', 'new'), it('j15', 'number', 'g4', 'regression')], 'chromium'),
    ['rest', 'sample', 'reduced']);
});

test('a record run leaves the clean-run count as it was; other runs count or reset it', () => {
  const prev = { goals: 3, numbers: 1, runs: 7 };
  assert.deepEqual(nextStreak(prev, { goals: true, numbers: true }, true), prev);
  assert.deepEqual(nextStreak(prev, { goals: false, numbers: false }, true), prev);
  assert.deepEqual(nextStreak(prev, { goals: true, numbers: false }, false), { goals: 4, numbers: 0, runs: 8 });
  assert.deepEqual(nextStreak(null, { goals: true, numbers: true }, false), { goals: 1, numbers: 1, runs: 1 });
  /* the judged head is kept as the next run's base; a record run keeps the old one */
  assert.equal(nextStreak(prev, { goals: true, numbers: true }, false, 'abc').head, 'abc');
  assert.equal(nextStreak({ ...prev, head: 'old' }, { goals: true, numbers: true }, true, 'abc').head, 'old');
  assert.equal(nextStreak({ ...prev, head: 'old' }, { goals: false, numbers: false }, false).head, 'old');
});

test('a changed baseline restarts the count from 0, then this run counts (lead ruling 5 Dec)', () => {
  const clean = { goals: true, numbers: true }, prev = { goals: 2, numbers: 1, runs: 5, head: 'old', baseline: 'aaa' };
  assert.deepEqual(nextStreak(prev, clean, false, 'new', false, 'bbb'), { goals: 1, numbers: 1, runs: 6, head: 'new', baseline: 'bbb' });
  assert.deepEqual(nextStreak(prev, { goals: true, numbers: false }, false, null, false, 'bbb'), { goals: 1, numbers: 0, runs: 6, head: 'old', baseline: 'bbb' });
  assert.equal(restartNote(prev, 'bbb'), 'The baseline changed (its red list or numbers): the count restarted from 0.');
  /* same-UI after a change: from 0 and held */
  assert.equal(nextStreak(prev, clean, false, null, true, 'bbb').goals, 0);
  /* the same hash keeps counting, and says nothing */
  assert.deepEqual(nextStreak(prev, clean, false, 'new', false, 'aaa'), { goals: 3, numbers: 2, runs: 6, head: 'new', baseline: 'aaa' });
  assert.equal(restartNote(prev, 'aaa'), '');
  /* an older cache with no hash counts as changed */
  const old = { goals: 2, numbers: 2, runs: 5 };
  assert.deepEqual(nextStreak(old, clean, false, null, false, 'aaa'), { goals: 1, numbers: 1, runs: 6, baseline: 'aaa' });
  assert.match(restartNote(old, 'aaa'), /no baseline hash .* restarted from 0/);
  /* no cache at all: a first count, not a restart; a record run keeps count and hash */
  assert.equal(restartNote(null, 'aaa'), '');
  assert.deepEqual(nextStreak(null, clean, false, null, false, 'aaa'), { goals: 1, numbers: 1, runs: 1, baseline: 'aaa' });
  assert.deepEqual(nextStreak(prev, clean, true, 'new', false, 'bbb'), prev);
});

test('the baseline hash reads the red list, the n/a list and numbers, not the formatting', () => {
  const base = { class: 'c', recorded: '2026-12-05', red: { 'j1 G1': 'fail', 'j6 G1': 'flaky: passed in 11 of 12' }, na: ['j1 G2'],
    numbers: { j1: { p95: 16.8, over20: 2 }, j2: { p95: 33.2, over20: 11 } } };
  const h = baselineHashOf(JSON.stringify(base, null, 1)), prev = { goals: 2, numbers: 2, runs: 5, baseline: h };
  const keeps = (text) => assert.deepEqual(nextStreak(prev, { goals: true, numbers: true }, false, null, false, baselineHashOf(text)).goals, 3);
  const resets = (text) => assert.deepEqual(nextStreak(prev, { goals: true, numbers: true }, false, null, false, baselineHashOf(text)).goals, 1);
  /* whitespace only, keys reordered at every level, other sections edited: the same hash */
  keeps(JSON.stringify(base));
  keeps(JSON.stringify({ numbers: { j2: { over20: 11, p95: 33.2 }, j1: { over20: 2, p95: 16.8 } }, red: { 'j6 G1': 'flaky: passed in 11 of 12', 'j1 G1': 'fail' }, na: ['j1 G2'] }, null, 4));
  keeps(JSON.stringify({ ...base, recorded: '2026-12-06' }));
  /* a changed label, a red-list addition, a lowered entry, a changed number, a changed n/a list: restart */
  resets(JSON.stringify({ ...base, red: { ...base.red, 'j6 G1': 'flaky: passed in 10 of 12' } }));
  resets(JSON.stringify({ ...base, red: { ...base.red, 'j12 R9': 'fail' } }));
  resets(JSON.stringify({ ...base, red: { 'j1 G1': 'fail' } }));
  resets(JSON.stringify({ ...base, numbers: { ...base.numbers, j2: { p95: 33.3, over20: 11 } } }));
  resets(JSON.stringify({ ...base, na: ['j1 G2', 'j2 G4'] }));
});

test('a deleted baseline resets once, then holds; an unknown hash keeps the stored one', () => {
  const clean = { goals: true, numbers: true }, prev = { goals: 2, numbers: 2, runs: 5, baseline: 'aaa' };
  const gone = nextStreak(prev, clean, false, null, false, null);
  assert.deepEqual(gone, { goals: 1, numbers: 1, runs: 6, baseline: null });
  assert.equal(restartNote(prev, null), 'The baseline file is missing: the count restarted from 0.');
  assert.deepEqual(nextStreak(gone, clean, false, null, false, null), { goals: 2, numbers: 2, runs: 7, baseline: null });
  assert.equal(restartNote(gone, null), '');
  /* the file back: a restart that names the missing file, not an older cache */
  assert.equal(restartNote(gone, 'bbb'), 'The baseline file was missing on the last run: the count restarted from 0.');
  assert.equal(nextStreak(gone, clean, false, null, false, 'bbb').goals, 1);
  /* undefined (no class known): nothing compared, the stored hash kept */
  assert.deepEqual(nextStreak(prev, clean, false, null, false, undefined), { goals: 3, numbers: 3, runs: 6, baseline: 'aaa' });
  assert.equal(restartNote(prev, undefined), '');
  assert.equal(baselineHashOf(null), null);
});

test('a gate with no data reads unknown, "no data", never a pass or a fail (L-code-62)', () => {
  /* J4's run when the scroller did not scroll: travel 0, no step measured */
  const none = { timing: { runs: 3, g3: { travel: [0, 0], frames: 0, changed: 0, sharePct: null, medianStep: 0, maxStep: 0, maxOverMedian: null } } };
  assert.equal(GOALS.G3(none), 'unknown');
  assert.match(g3(none)[0], /^no data/);
  /* a median of 0 with moved frames is no data too (null <= 2 is true in JS: it used to pass) */
  assert.equal(GOALS.G3({ timing: { runs: 1, g3: { sharePct: 100, maxOverMedian: null, travel: [5] } } }), 'unknown');
  assert.equal(GOALS.G3({ timing: { runs: 1, g3: { sharePct: 100, maxOverMedian: 1.5 } } }), 'pass');
  assert.equal(GOALS.G3({ timing: { runs: 1, g3: { sharePct: 100, maxOverMedian: 2.9 } } }), 'fail');
  /* a held number the baseline has and the run lacks */
  assert.equal(noData('g3', none, 1.5), true);
  assert.equal(noData('g3', { timing: { runs: 1, g3: { maxOverMedian: 1.2 } } }, 1.5), false);
  assert.equal(noData('g4', none, 0), false);
  assert.equal(noData('g3', {}, 1.5), false);
});
