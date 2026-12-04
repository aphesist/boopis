/* The standard motion for a script (owner Q-3, 4 Dec): the curve and the duration the person chose in Settings › Appearance, read from the
   same tokens the stylesheets read (--ease-motion, --dur-motion), so animate() and a CSS transition move alike. */
export interface Motion { easing: string; duration: number }

/** the standard motion as `el` resolves it (its v7 root's choice); duration in ms, 0 where no stylesheet is loaded */
export function standardMotion(el: Element = document.body): Motion {
  const cs = getComputedStyle(el), v = cs.getPropertyValue('--dur-motion').trim(), n = parseFloat(v);
  return { easing: cs.getPropertyValue('--ease-motion').trim() || 'linear', duration: Number.isNaN(n) ? 0 : /ms$/.test(v) ? n : n * 1000 };
}
