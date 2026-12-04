// The new wrong-entry shake: a damped sine, sampled into a CSS linear() easing.
//
//   x(t) = -A * e^(-k t) * sin(w t)       0 <= t <= T      (left first, like the sourced code and the old clip)
//
// Sourced (cimgf.com, 2008, which sets out to copy the macOS login window): 4 shakes, 0.5 s, amplitude 5% of the
// width of the thing shaken. So: T = 0.5 s, w = 2 pi * 4 / T (4 full cycles, ends at rest), peak of the first swing = 5% width.
// Not sourced (the source does not decay): the decay k. Chosen so the last swing is about a tenth of the first.
export const SHAKES = 4;
export const DURATION_MS = 500;
export const AMPLITUDE_PCT = 5;      // of the shaken box's own width: translateX(5%)
export const LAST_OVER_FIRST = 0.1;  // chosen; sets k
const T = DURATION_MS / 1000;
export const W = (2 * Math.PI * SHAKES) / T;                 // rad/s, 8 Hz
export const K = -Math.log(LAST_OVER_FIRST) / T;             // 1/s
export const ZETA = K / W;                                   // damping ratio (small-angle: k = zeta * w)
const raw = (t) => -Math.exp(-K * t) * Math.sin(W * t);
export const POINTS = 100;                                    // one stop every 5 ms
const samples = Array.from({ length: POINTS + 1 }, (_, i) => raw((i / POINTS) * T));
samples[POINTS] = 0;
const peak = Math.max(...samples.map(Math.abs));
export const out = samples.map((v) => v / peak);              // the easing's output: -1 .. 1 of the keyframe's distance
export const linearCss = () => 'linear(' + out.map((v) => (Math.round(v * 1000) / 1000 || 0).toString()).join(', ') + ')';
// x in % of the box width at time t seconds
export const xPct = (t) => (raw(Math.min(Math.max(t, 0), T)) / peak) * AMPLITUDE_PCT;
if (typeof process !== 'undefined' && process.argv[1]?.endsWith('curve.mjs')) {
  console.log(JSON.stringify({ SHAKES, DURATION_MS, AMPLITUDE_PCT, hz: W / (2 * Math.PI), k: K, zeta: ZETA, peak }, null, 1));
  console.log(linearCss());
}
