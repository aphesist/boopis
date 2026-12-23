import { pace } from './clock';
import { motionInUse } from './moves';
import type { MotionInUse } from './moves';
import { settleMs, springNamed, springOf } from './spring';
import type { Spring } from './spring';

export interface Motion { easing: string; duration: number }

const ms = (v: string): number => { const n = parseFloat(v); return Number.isNaN(n) ? 0 : /ms$/.test(v.trim()) ? n : n * 1000; };

export function standardMotion(el: Element = document.body): Motion {
  const cs = getComputedStyle(el);
  return { easing: cs.getPropertyValue('--ease-motion').trim() || 'linear', duration: ms(cs.getPropertyValue('--dur-motion')) };
}

export const reducedMotion = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export const movesNow = (): MotionInUse['moves'] => (reducedMotion() ? 'dip' : motionInUse().moves);

export function standardMove(el: Element, keyframes: Keyframe[] | null): Animation {
  if (!keyframes || reducedMotion()) {
    const dip = ms(getComputedStyle(el).getPropertyValue('--dur-dip'));
    return pace(el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: dip, easing: 'linear' }), dip);
  }
  const m = standardMotion(el);
  return pace(el.animate(keyframes, m), m.duration);
}

const SWING = 'min(5%, 18px)';
let shakeTokens: Motion | null = null;
function shakeMotion(): Motion | null {
  if (shakeTokens) return shakeTokens;
  const cs = getComputedStyle(document.querySelector('[data-ui="v7"]') ?? document.documentElement);
  const m = { easing: cs.getPropertyValue('--ease-shake').trim(), duration: ms(cs.getPropertyValue('--dur-shake')) };
  return m.easing && m.duration ? (shakeTokens = m) : null;
}
const shaking = new WeakMap<Element, Animation>();
export function shake(el: Element): Animation | null {
  const m = reducedMotion() || typeof el.animate !== 'function' ? null : shakeMotion();
  if (!m) return null;
  shaking.get(el)?.cancel();
  let a: Animation;
  try { a = el.animate([{ transform: 'translateX(0)' }, { transform: `translateX(${SWING})` }], { duration: m.duration, easing: m.easing }); }
  catch {
    const stops = m.easing.replace(/^linear\(|\)$/g, '').split(',').map((v) => ({ transform: `translateX(calc(${parseFloat(v)} * ${SWING}))` }));
    a = el.animate(stops, { duration: m.duration, easing: 'linear' });
  }
  shaking.set(el, a);
  el.setAttribute('data-shake', '');
  const off = (): void => { if (shaking.get(el) === a) { shaking.delete(el); el.removeAttribute('data-shake'); } };
  a.finished.then(off, off);
  return a;
}

export interface MotionRead extends Motion { spring: Spring; dip: number; reduced: boolean; moves: MotionInUse['moves'] }
export function readMotion(el: Element): MotionRead {
  const cs = getComputedStyle(el), spring = springOf(el), reduced = reducedMotion();
  return { easing: cs.getPropertyValue('--ease-motion').trim() || 'linear', duration: msOr(cs, '--dur-motion', settleMs(spring)), spring, dip: msOr(cs, '--dur-dip', DIP), reduced, moves: movesNow() };
}
const DIP = settleMs(springNamed('smooth')) * 0.27;
const msOr = (cs: CSSStyleDeclaration, name: string, fallback: number): number => ms(cs.getPropertyValue(name)) || fallback;
const fading = new WeakMap<Element, { a: Animation; from: number; to: number; ms: number }>();
export function dipNow(el: Element): number | null {
  const f = fading.get(el);
  if (!f || f.a.playState === 'finished' || f.a.playState === 'idle') return null;
  return f.from + (f.to - f.from) * Math.min(1, Number(f.a.currentTime ?? 0) / f.ms);
}
export function dipFade(el: Element, dip: number, out = false, from = out ? 1 : 0): Animation {
  const to = out ? 0 : 1, time = Math.max(1, dip * Math.abs(to - from));
  const a = pace(el.animate([{ opacity: from }, { opacity: to }], { duration: time, easing: 'linear', fill: out ? 'forwards' : 'none' }), time);
  fading.set(el, { a, from, to, ms: time });
  return a;
}

export interface Turn { on: boolean; promise: Promise<boolean>; done: (ok: boolean) => void }
export function takeTurn(turns: WeakMap<Element, Turn>, el: Element, on: boolean, isOn: boolean): Turn | Promise<boolean> {
  const prev = turns.get(el);
  if (prev?.on === on) return prev.promise;
  if (!prev && isOn === on) return Promise.resolve(true);
  prev?.done(false);
  let done: (ok: boolean) => void = () => undefined;
  const promise = new Promise<boolean>((r) => { done = r; });
  const t: Turn = { on, promise, done: (ok) => { done(ok); } };
  turns.set(el, t);
  return t;
}
