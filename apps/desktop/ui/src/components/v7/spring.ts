/* The standard motion as a spring (owner Q-3, L-motion-11): Apple's model with the person's preset, sampled into keyframes so it composites
   in WebKitGTK 2.52 (where linear() does not), and known exactly at any moment, so a retarget keeps position and velocity (L-motion-4). */

/** Apple's presets (WWDC23 "Animate with springs"): perceptual duration in seconds and bounce; the tokens' linear() curves are these */
export const SPRINGS = { smooth: [0.5, 0], snappy: [0.5, 0.15], bouncy: [0.5, 0.3] } as const;
type SpringName = keyof typeof SPRINGS;
/** a unit-mass spring: natural frequency (rad/s) and damping ratio; stiffness (2π/d)², damping 4π(1 − bounce)/d */
export interface Spring { omega: number; zeta: number }

export function springNamed(name: string | null | undefined): Spring {
  const [d, bounce] = SPRINGS[(name ?? '') in SPRINGS ? name as SpringName : 'smooth'];
  return { omega: 2 * Math.PI / d, zeta: 1 - bounce };
}
/** the spring the person chose for `el` (the nearest data-motion, Smooth by default) */
export const springOf = (el: Element): Spring => springNamed(el.closest('[data-motion]')?.getAttribute('data-motion'));

/** displacement and velocity (per second) `t` seconds after leaving displacement `x0` with velocity `v0`, the target at 0 */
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

/* one 120 Hz frame (STANDARDS §6): a 120 Hz display steps through the samples instead of drawing straight lines between them */
const STEP = 1000 / 120;
/** values from `from` to `to` (each channel its own spring, all on one clock) one 120 Hz frame apart: at least `ms` long, then on until
    every channel is within its `rest` of the target and slow, at most twice `ms`; the last sample is the target exactly */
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

/** where `el`'s running `key` motion stands now: its values and velocities; null when none runs */
export function trackNow(el: Element, key: string): { value: number[]; velocity: number[] } | null {
  const tr = tracks.get(el)?.get(key);
  if (!tr || tr.anim.playState === 'finished' || tr.anim.playState === 'idle') return null;
  const t = Number(tr.anim.currentTime ?? 0) / 1000;
  const xs = tr.from.map((f, i) => springAt(tr.s, f - (tr.to[i] ?? 0), tr.vel[i] ?? 0, t));
  return { value: xs.map(([x], i) => (tr.to[i] ?? 0) + x), velocity: xs.map(([, v]) => v) };
}
/** stop `el`'s `key` motion where it is (its own end state is the page's, so the element shows that) */
export function stopTrack(el: Element, key: string): void {
  const m = tracks.get(el), tr = m?.get(key);
  if (!tr) return;
  m?.delete(key);
  tr.anim.cancel();
}

export interface Drive {
  from: readonly number[]; to: readonly number[];
  /** each channel's velocity per second at the start (a retarget hands on trackNow's) */
  velocity?: readonly number[];
  /** how close counts as there, per channel, in its own unit (px, a scale) */
  rest: readonly number[];
  /** the keyframe for a set of channel values: transform, translate, scale or opacity only (R1) */
  frame: (v: readonly number[]) => Keyframe;
  spring: Spring;
  /** the standard duration in ms (--dur-motion); a spring with velocity left may run longer */
  duration: number;
  /** hold the last frame after the end (an exit, until its element is hidden) */
  hold?: boolean;
  /** `add`: the values move on top of the element's own (a base translate or scale stays); `replace` by default */
  composite?: CompositeOperation;
}
/** how long a unit step of `s` takes to come within .005 of its end, in ms: the tokens' durations (Smooth 592) */
export function settleMs(s: Spring): number {
  let t = 0;
  while (t < 5000 && Math.abs(springAt(s, 1, 0, t / 1000)[0]) > 0.005) t += 1;
  return t;
}
/** move `el` along a sampled spring as `key`, replacing any `key` motion it had; keyframes one 120 Hz frame apart on a linear clock */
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
  return anim;
}
