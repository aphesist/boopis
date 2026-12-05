/* snap.js against the lead's reading of G2's 24 px limit (4 Dec). node --test tests/perf/snap.test.mjs; CI runs it in the checks job. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import './snap.js';
import { GOALS } from './journey-goals.mjs';
import { summarizeSample } from './journey-run.mjs';

const { snapFrames, worstSnap, moverStats } = globalThis.__perfSnap;
/* Apple's spring as components/v7/motion.test.ts has it: mass 1, stiffness (2π/d)², damping 4π(1 − bounce)/d */
function spring(d, bounce) {
  const w = 2 * Math.PI / d, z = 1 - bounce;
  if (z >= 1) return (t) => 1 - (1 + w * t) * Math.exp(-w * t);
  const wd = w * Math.sqrt(1 - z * z);
  return (t) => 1 - Math.exp(-z * w * t) * (Math.cos(wd * t) + (z * w / wd) * Math.sin(wd * t));
}
/* each 60 Hz frame's move over a travel, from rest (frame 0) for 1.5 s */
const sampled = (f, travel) => {
  const d = [0];
  for (let k = 1; k <= 90; k++) d.push(Math.abs(f(k / 60) - f((k - 1) / 60)) * travel);
  return d;
};
const peak = (d) => +Math.max(...d).toFixed(1);

test('a 157 px one-frame jump is a snap', () => {
  assert.deepEqual(worstSnap([0, 0, 157, 0, 0]), { px: 157, frame: 2 });
});
test('a 2-frame move over 24 px is a snap', () => {
  assert.deepEqual(snapFrames([0, 120, 120, 0]), [1, 2]);
});
test('a lone spike inside slow motion is a snap', () => {
  assert.deepEqual(snapFrames([0, 10, 10, 10, 60, 10, 10, 10, 0]), [4]);
});
test('a fast move that peaks within 3 frames of its start is a snap', () => {
  assert.deepEqual(snapFrames([0, 20, 30, 20, 15, 10, 5, 0]), [2]);
});
test('a slow 10 px/frame continuous move passes', () => {
  assert.equal(worstSnap([0, ...Array(30).fill(10), 0]), null);
});

const SPRINGS = [['Smooth', 0], ['Snappy', 0.15], ['Bouncy', 0.3]];
for (const [name, bounce] of SPRINGS) {
  test(`${name} over the 356 px details pane passes`, (t) => {
    const d = sampled(spring(0.5, bounce), 356);
    t.diagnostic(`${name}: peak ${peak(d)} px/frame, snaps ${snapFrames(d).length}`);
    assert.ok(peak(d) > 24, 'the case is only worth testing above the limit');
    assert.equal(worstSnap(d), null);
  });
}
test('Smooth peaks about 27 px a frame on 356 px', () => {
  assert.ok(Math.abs(peak(sampled(spring(0.5, 0), 356)) - 27.3) < 0.5);
});

/* L-code-36: a mover under an opaque cover (s[5] = 1) is unseen; R9 read through the report's own summary */
const box = (x, w, op, cov) => [x, 10, w, 40, op, cov];
const rep = (n) => (k) => Array(n).fill(k);
const r9 = (s) => GOALS.R9({ sample: summarizeSample({ segs: [{ label: 'use', frames: s.length, firstChange: 1, movers: { m: moverStats(s) } }] }) });
const uncovered = (s) => s.map((x) => x && [...x.slice(0, 5), 0]);
/* w33 cd85b49d j12: boxed in under the first-run page, a change there, the page goes, then the entrance (fade and slide) */
const w33 = [null, null, ...rep(10)(box(700, 245, 1, 1)), ...rep(6)(box(700, 240, 1, 1)), ...rep(5)(box(684, 240, 0, 0)),
  box(686, 240, 0.2, 0), box(690, 240, 0.5, 0), box(696, 240, 0.8, 0), box(700, 240, 1, 0), ...rep(10)(box(700, 240, 1, 0))];
test('w33: moves under an opaque cover are not a settle, so the entrance is one burst (R9 passes)', () => {
  assert.equal(moverStats(w33).bursts, 1);
  assert.equal(r9(w33), 'pass');
});
test('w33 read without the cover (the harness before L-code-36): R9 fails', () => {
  assert.ok(moverStats(uncovered(w33)).bursts > 1);
  assert.equal(r9(uncovered(w33)), 'fail');
});
/* w35 d4ca077b j12 (CI run 47497843540): the dock boxes in under the page, shows as the page fades, and its width jumps 2 frames later */
const dock = (late) => [null, ...rep(3)(box(742, 616, 1, 1)), ...rep(late)(box(742, 616, 1, 0)), ...rep(10)(box(745, 610, 1, 0))];
test('w35: a width jump after the cover has gone, 4 frames after the mover settled, is a late pop (R9 fails)', () => {
  assert.equal(moverStats(dock(2)).bursts, 2);
  assert.equal(r9(dock(2)), 'fail');
});
test('a jump on the frame the cover goes is the first thing seen, no pop', () => {
  const s = [null, ...rep(3)(box(742, 616, 1, 1)), ...rep(10)(box(745, 610, 1, 0))];
  assert.equal(moverStats(s).bursts, 1);
});
test('a still mover that a cover hides and shows again does not move', () => {
  const s = [...rep(5)(box(10, 100, 1, 0)), ...rep(8)(box(10, 100, 1, 1)), ...rep(5)(box(10, 100, 1, 0))];
  assert.deepEqual([moverStats(s).cls, moverStats(s).bursts], ['still', 0]);
});
test('a mover that settles, moves 60 px under a cover and is shown there is a late pop (R9 fails) and a snap', () => {
  const s = [box(0, 100, 1, 0), box(4, 100, 1, 0), box(8, 100, 1, 0), ...rep(6)(box(10, 100, 1, 0)), ...rep(3)(box(10, 100, 1, 1)), ...rep(5)(box(70, 100, 1, 1)), ...rep(6)(box(70, 100, 1, 0))];
  assert.equal(moverStats(s).bursts, 2);
  assert.equal(moverStats(s).snapPx, 60);
  assert.equal(r9(s), 'fail');
});
