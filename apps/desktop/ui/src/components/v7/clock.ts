import { composited } from './moves';

const FRAME = 1000 / 60, HEAVY = 2, LONG = 250;
const mostOf = (ms: number): number => (ms > LONG ? 56 : 32);
interface Run { a: Animation; at: number; ms: number; steps: number; own: boolean }
const runs = new Set<Run>();
let last = 0, asked = false, watching = false;

const endOf = (r: Run): number => Number(r.a.effect?.getComputedTiming().endTime ?? r.ms);
const ask = (): void => { if (!asked) { asked = true; requestAnimationFrame(tick); } };

function tick(now: number): void {
  asked = false;
  const gap = Math.max(0, now - last);
  last = now;
  for (const r of runs) {
    if (r.a.playState !== 'paused' || Math.abs(Number(r.a.currentTime) - r.at) > 1) { runs.delete(r); continue; }
    r.at += Math.min(gap, r.steps < HEAVY ? FRAME : mostOf(r.ms));
    r.steps++;
    if (r.at >= endOf(r)) { runs.delete(r); r.a.finish(); continue; }
    r.a.currentTime = r.at;
    if (r.own && r.steps >= HEAVY) { runs.delete(r); r.a.play(); }
  }
  if (runs.size) ask();
}
function hidden(): void {
  if (document.visibilityState !== 'hidden') return;
  for (const r of runs) if (r.a.playState === 'paused') r.a.finish();
  runs.clear();
}

export function pace(a: Animation, ms: number): Animation {
  if (document.visibilityState === 'hidden') { a.finish(); return a; }
  if (!watching) { watching = true; document.addEventListener('visibilitychange', hidden); }
  const at = Math.min(FRAME, ms / 2);
  a.pause();
  a.currentTime = at;
  runs.add({ a, at, ms, steps: 0, own: composited() && (a.effect as KeyframeEffect | null)?.composite !== 'add' });
  ask();
  return a;
}
