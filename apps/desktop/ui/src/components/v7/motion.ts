/* The standard motion for a script (owner Q-3, 4 Dec): the curve and the duration the person chose in Settings › Appearance, read from the
   same tokens the stylesheets read (--ease-motion, --dur-motion), so animate() and a CSS transition move alike. */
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
