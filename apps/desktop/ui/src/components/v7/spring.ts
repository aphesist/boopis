import { pace } from './clock';

export const SPRINGS = { smooth: [0.5, 0], snappy: [0.5, 0.15], bouncy: [0.5, 0.3] } as const;
type SpringName = keyof typeof SPRINGS;
export interface Spring { omega: number; zeta: number }

export function springNamed(name: string | null | undefined): Spring {
  const [d, bounce] = SPRINGS[(name ?? '') in SPRINGS ? name as SpringName : 'smooth'];
  return { omega: 2 * Math.PI / d, zeta: 1 - bounce };
}
export const springOf = (el: Element): Spring => springNamed(el.closest('[data-motion]')?.getAttribute('data-motion'));

export function springAt(s: Spring, x0: number, v0: number, t: number): [number, number] {
  const { omega: w, zeta: z } = s;
  if (z >= 1) {
    const e = Math.exp(-w * t), b = v0 + w * x0;
    return [e * (x0 + b * t), e * (v0 - w * t * b)];
  }
  const a = z * w, wd = w * Math.sqrt(1 - z * z), e = Math.exp(-a * t), c = Math.cos(wd * t), sn = Math.sin(wd * t);
  const b = (v0 + a * x0) / wd;
  return [e * (x0 * c + b * sn), e * (v0 * c - (a * b + x0 * wd) * sn)];
}

const STEP = 1000 / 120, SETTLE = 12;
export function stepsTo(s: Spring, from: readonly number[], to: readonly number[], vel: readonly number[], ms: number, rest: readonly number[]): number {
  const most = Math.max(1, Math.ceil(2 * ms / STEP));
  const there = (t: number): boolean => from.every((f, i) => {
    const [x, v] = springAt(s, f - (to[i] ?? 0), vel[i] ?? 0, t);
    return Math.hypot(x, v / s.omega) <= (rest[i] ?? 0);
  });
  let n = 1;
  while (n < most && !there(n * STEP / 1000)) n++;
  return n;
}
function at(r: Run, i: number, t: number): [number, number] {
  const to = r.to[i] ?? 0, x0 = (r.from[i] ?? 0) - to, v0 = r.vel[i] ?? 0, end = r.steps * STEP / 1000, span = Math.min(SETTLE * STEP / 1000, end);
  const [x, v] = springAt(r.s, x0, v0, Math.min(t, end)), k = (t - (end - span)) / span;
  if (k <= 0) return [to + x, v];
  const [left] = springAt(r.s, x0, v0, end);
  return k > 1 - 1e-6 ? [to, 0] : [to + x - left * k * k * (3 - 2 * k), v - left * 6 * k * (1 - k) / span];
}
interface Run { s: Spring; from: number[]; to: number[]; vel: number[]; steps: number }
export function sampleSpring(s: Spring, from: readonly number[], to: readonly number[], vel: readonly number[], ms: number, rest: readonly number[], steps = stepsTo(s, from, to, vel, ms, rest)): number[][] {
  const r: Run = { s, from: [...from], to: [...to], vel: [...vel], steps };
  return Array.from({ length: steps + 1 }, (_, n) => from.map((_f, i) => at(r, i, n * STEP / 1000)[0]));
}

interface Track extends Run { anim: Animation }
const tracks = new WeakMap<Element, Map<string, Track>>();

export function trackNow(el: Element, key: string): { value: number[]; velocity: number[] } | null {
  const tr = tracks.get(el)?.get(key);
  if (!tr || tr.anim.playState === 'finished' || tr.anim.playState === 'idle') return null;
  const t = Number(tr.anim.currentTime ?? 0) / 1000;
  const xs = tr.from.map((_, i) => at(tr, i, t));
  return { value: xs.map(([x]) => x), velocity: xs.map(([, v]) => v) };
}
export function stopTrack(el: Element, key: string): void {
  const m = tracks.get(el), tr = m?.get(key);
  if (!tr) return;
  m?.delete(key);
  tr.anim.cancel();
}

export interface Drive {
  from: readonly number[]; to: readonly number[];
  velocity?: readonly number[];
  rest: readonly number[];
  frame: (v: readonly number[]) => Keyframe;
  spring: Spring;
  duration: number;
  hold?: boolean;
  steps?: number;
  composite?: CompositeOperation;
}
export function settleMs(s: Spring): number {
  let t = 0;
  while (t < 5000 && Math.abs(springAt(s, 1, 0, t / 1000)[0]) > 0.005) t += 1;
  return t;
}
export function drive(el: Element, key: string, o: Drive): Animation {
  stopTrack(el, key);
  const vel = o.velocity ? [...o.velocity] : o.from.map(() => 0);
  const steps = o.steps ?? stepsTo(o.spring, o.from, o.to, vel, o.duration, o.rest);
  const values = sampleSpring(o.spring, o.from, o.to, vel, o.duration, o.rest, steps), time = steps * STEP;
  const anim = el.animate(values.map(o.frame), { duration: time, easing: 'linear', fill: o.hold ? 'forwards' : 'none', composite: o.composite ?? 'replace' });
  let m = tracks.get(el);
  if (!m) { m = new Map(); tracks.set(el, m); }
  const tr: Track = { anim, s: o.spring, from: [...o.from], to: [...o.to], vel, steps };
  m.set(key, tr);
  void anim.finished.then(() => { if (m.get(key) === tr && !o.hold) m.delete(key); }, () => undefined);
  return pace(anim, time);
}
