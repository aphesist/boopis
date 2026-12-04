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

/* the first swing: 5% of the box's width (q9-shake, the source's vigour), at most the approved clip's 17.6 px on a 352 px Field */
const SWING = 'min(5%, 18px)';
let shakeTokens: Motion | null = null;
/* read once, from the v7 root, the first time a shake runs: no theme or motion choice changes them. Not cached while no sheet is loaded */
function shakeMotion(): Motion | null {
  if (shakeTokens) return shakeTokens;
  const cs = getComputedStyle(document.querySelector('[data-ui="v7"]') ?? document.documentElement);
  const m = { easing: cs.getPropertyValue('--ease-shake').trim(), duration: ms(cs.getPropertyValue('--dur-shake')) };
  return m.easing && m.duration ? (shakeTokens = m) : null;
}
const shaking = new WeakMap<Element, Animation>();
/** the wrong-entry shake (L-motion-13): a damped sideways swing on --ease-shake and --dur-shake, transform only; one running starts over.
    A caller shakes on every failed submit. Nothing under reduced motion, where the error's red edge alone marks it, or with no stylesheet */
export function shake(el: Element): Animation | null {
  const m = reducedMotion() || typeof el.animate !== 'function' ? null : shakeMotion();
  if (!m) return null;
  shaking.get(el)?.cancel();
  let a: Animation;
  try { a = el.animate([{ transform: 'translateX(0)' }, { transform: `translateX(${SWING})` }], { duration: m.duration, easing: m.easing }); }
  catch {   /* an engine without linear(): the curve's own stops as evenly spaced keyframes */
    const stops = m.easing.replace(/^linear\(|\)$/g, '').split(',').map((v) => ({ transform: `translateX(calc(${parseFloat(v)} * ${SWING}))` }));
    a = el.animate(stops, { duration: m.duration, easing: 'linear' });
  }
  shaking.set(el, a);
  /* data-shake while it swings: a Field clips its box then, so a scroller gains no sideways scroll (field.css) */
  el.setAttribute('data-shake', '');
  const off = (): void => { if (shaking.get(el) === a) { shaking.delete(el); el.removeAttribute('data-shake'); } };
  a.finished.then(off, off);
  return a;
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
