/* A conversation's composer floats over its foot, and the conversation's bottom padding follows the composer's height (a custom
   property the view's stylesheet reads). When the composer grows (more lines typed, a hint, who works next, held messages), a
   conversation read to its end stays at its end, so its last entry keeps its distance above the composer and is never under it.
   One implementation for every chat: the session view and the bots' rooms. */

/** whether a scroller shows its end (within a line) */
export const atEnd = (s: HTMLElement, slack = 48): boolean => s.scrollHeight - s.scrollTop - s.clientHeight < slack;

/** measure `zone` into `prop` on `root` whenever it changes size, keeping a conversation that showed its end at its end. A hidden
 *  pane's zone measures 0 and is skipped: the pane on screen owns the value. Returns the measure, to run once at mount. */
export function followZone(zone: HTMLElement, scroll: () => HTMLElement | null, root: () => HTMLElement | null, prop: string): () => void {
  const measure = (): void => {
    const pane = zone.parentElement;
    if (!pane || pane.offsetParent === null) return;
    const sc = scroll(), pin = !!sc && atEnd(sc);
    root()?.style.setProperty(prop, zone.offsetHeight + 'px');
    if (pin && sc) sc.scrollTop = sc.scrollHeight;
  };
  /* written in the next frame: a size written inside the observer's own turn can resize what it watches and loop it (QA D14) */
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
