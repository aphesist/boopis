/* snap.js against the lead's reading of G2's 24 px limit (4 Dec). node --test tests/perf/snap.test.mjs; CI runs it in the checks job. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import './snap.js';

const { snapFrames, worstSnap } = globalThis.__perfSnap;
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
