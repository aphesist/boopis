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

const STEP = 1000 / 120;
export function sampleSpring(s: Spring, from: readonly number[], to: readonly number[], vel: readonly number[], ms: number, rest: readonly number[]): number[][] {
  const out: number[][] = [];
  for (let t = 0; ; t += STEP) {
    const xs = from.map((f, i) => springAt(s, f - (to[i] ?? 0), vel[i] ?? 0, t / 1000));
    const settled = xs.every(([x, v], i) => Math.abs(x) <= (rest[i] ?? 0) && Math.abs(v) * STEP / 1000 <= (rest[i] ?? 0));
    if ((t >= ms && settled) || t >= 2 * ms) { out.push([...to]); return out; }
    out.push(xs.map(([x], i) => (to[i] ?? 0) + x));
  }
}

interface Track { anim: Animation; s: Spring; from: number[]; to: number[]; vel: number[] }
const tracks = new WeakMap<Element, Map<string, Track>>();

export function trackNow(el: Element, key: string): { value: number[]; velocity: number[] } | null {
  const tr = tracks.get(el)?.get(key);
  if (!tr || tr.anim.playState === 'finished' || tr.anim.playState === 'idle') return null;
  const t = Number(tr.anim.currentTime ?? 0) / 1000;
  const xs = tr.from.map((f, i) => springAt(tr.s, f - (tr.to[i] ?? 0), tr.vel[i] ?? 0, t));
  return { value: xs.map(([x], i) => (tr.to[i] ?? 0) + x), velocity: xs.map(([, v]) => v) };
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
  const values = sampleSpring(o.spring, o.from, o.to, vel, o.duration, o.rest);
  const time = Math.max(1, (values.length - 1) * STEP);
  const anim = el.animate(values.map(o.frame), { duration: time, easing: 'linear', fill: o.hold ? 'forwards' : 'none', composite: o.composite ?? 'replace' });
  let m = tracks.get(el);
  if (!m) { m = new Map(); tracks.set(el, m); }
  const tr: Track = { anim, s: o.spring, from: [...o.from], to: [...o.to], vel };
  m.set(key, tr);
  void anim.finished.then(() => { if (m.get(key) === tr && !o.hold) m.delete(key); }, () => undefined);
  return pace(anim, time);
}
