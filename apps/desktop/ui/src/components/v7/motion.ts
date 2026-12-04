/* The standard motion for a script (owner Q-3, 4 Dec): the curve and the duration the person chose in Settings › Appearance, read from the
   same tokens the stylesheets read (--ease-motion, --dur-motion), so animate() and a CSS transition move alike. */
import { settleMs, springNamed, springOf } from './spring';
import type { Spring } from './spring';

export interface Motion { easing: string; duration: number }

const ms = (v: string): number => { const n = parseFloat(v); return Number.isNaN(n) ? 0 : /ms$/.test(v.trim()) ? n : n * 1000; };

/** the standard motion as `el` resolves it (its v7 root's choice); duration in ms, 0 where no stylesheet is loaded */
export function standardMotion(el: Element = document.body): Motion {
  const cs = getComputedStyle(el);
  return { easing: cs.getPropertyValue('--ease-motion').trim() || 'linear', duration: ms(cs.getPropertyValue('--dur-motion')) };
}

export const reducedMotion = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** move `el` by `keyframes` (transform, opacity) on the standard motion. Under reduced motion, or with no keyframes (it only appears), it
    fades in over --dur-dip instead (R10: a short dip, never a snap). A token cannot turn a CSS move into a fade, so scripts use this */
export function standardMove(el: Element, keyframes: Keyframe[] | null): Animation {
  if (!keyframes || reducedMotion()) return el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: ms(getComputedStyle(el).getPropertyValue('--dur-dip')), easing: 'linear' });
  return el.animate(keyframes, standardMotion(el));
}

/** what a primitive takes from the tokens, read once in a read pass: the standard curve and duration, the person's spring, the dip's
    duration and whether motion is reduced */
export interface MotionRead extends Motion { spring: Spring; dip: number; reduced: boolean }
export function readMotion(el: Element): MotionRead {
  const cs = getComputedStyle(el), spring = springOf(el);
  /* a missing or zero token never makes a snap: the spring's own time, and the sheet's dip */
  return { easing: cs.getPropertyValue('--ease-motion').trim() || 'linear', duration: msOr(cs, '--dur-motion', settleMs(spring)), spring, dip: msOr(cs, '--dur-dip', DIP), reduced: reducedMotion() };
}
const DIP = settleMs(springNamed('smooth')) * 0.27;   /* about --dur-dip's 160 ms, for a page without the sheet */
const msOr = (cs: CSSStyleDeclaration, name: string, fallback: number): number => ms(cs.getPropertyValue(name)) || fallback;
/** the reduced-motion dip (R10): `el` fades in over `dip` ms, or out and holds there until its owner hides it */
export const dipFade = (el: Element, dip: number, out = false): Animation =>
  el.animate(out ? [{ opacity: 1 }, { opacity: 0 }] : [{ opacity: 0 }, { opacity: 1 }], { duration: dip, easing: 'linear', fill: out ? 'forwards' : 'none' });

/** one motion per element: a request the same way shares the running one's promise, a reversal settles it false and takes over */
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
