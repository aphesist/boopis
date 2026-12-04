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
