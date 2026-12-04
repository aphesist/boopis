/* Frame timing from requestAnimationFrame deltas: the one place the statistics are worked out (the 5 s measure and the last interaction). */

/** frame timing from requestAnimationFrame deltas (what the perf harness measures) */
export interface FrameStats { seconds: number; frames: number; fps: number; p50: number; p95: number; p99: number; max: number; over33: number }

/** pure: the statistics of a list of frame deltas in ms */
export function summarizeFrames(deltas: readonly number[]): FrameStats {
  const sorted = [...deltas].sort((a, b) => a - b), n = sorted.length, sum = deltas.reduce((a, b) => a + b, 0);
  const at = (p: number): number => sorted[Math.min(n - 1, Math.floor(p * n))] ?? 0;
  const r1 = (x: number): number => Math.round(x * 10) / 10;
  return { seconds: r1(sum / 1000), frames: n, fps: n && sum ? r1(n / (sum / 1000)) : 0, p50: r1(at(0.5)), p95: r1(at(0.95)), p99: r1(at(0.99)), max: r1(sorted[n - 1] ?? 0), over33: deltas.filter((d) => d > 34.4).length };
}
