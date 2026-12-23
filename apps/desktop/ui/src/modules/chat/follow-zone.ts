export function followZone(zone: HTMLElement, root: () => HTMLElement | null, prop: string, grew: () => void): () => void {
  const measure = (): void => {
    const pane = zone.parentElement;
    if (!pane || pane.offsetParent === null) return;
    root()?.style.setProperty(prop, zone.offsetHeight + 'px');
    grew();
  };
  let queued = 0;
  new ResizeObserver(() => { if (!queued) queued = requestAnimationFrame(() => { queued = 0; measure(); }); }).observe(zone);
  return measure;
}

/** brings `el` into the scroller's view clear of what floats over its foot (the composer, the dock, a Notice): the scroller's bottom
 *  padding is that room, so it is read there, wherever the dock's length is declared (L-chat-7) */
export function revealClear(sc: HTMLElement, el: HTMLElement): void {
  const cs = getComputedStyle(sc), px = (v: string): number => parseFloat(v) || 0;
  /* past the room, the bottom edge band where it is deeper than the room's own gap (--scroll-edge over --sp-5) */
  const line = sc.getBoundingClientRect().bottom - px(cs.paddingBottom) - Math.max(0, px(cs.getPropertyValue('--scroll-edge')) - px(cs.getPropertyValue('--sp-5')));
  const r = el.getBoundingClientRect(), top = sc.getBoundingClientRect().top, under = r.bottom - line;
  if (under > 0) { sc.scrollTop += under; return; }
  const down = Math.min(top - r.top, -under);   /* a tall element's top comes into view only while its foot stays clear: the foot wins */
  if (down > 0) sc.scrollTop -= down;
}
