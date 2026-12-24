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

export function revealClear(sc: HTMLElement, el: HTMLElement): void {
  const cs = getComputedStyle(sc), px = (v: string): number => parseFloat(v) || 0;
  const line = sc.getBoundingClientRect().bottom - px(cs.paddingBottom) - Math.max(0, px(cs.getPropertyValue('--scroll-edge')) - px(cs.getPropertyValue('--sp-5')));
  const r = el.getBoundingClientRect(), top = sc.getBoundingClientRect().top, under = r.bottom - line;
  if (under > 0) { sc.scrollTop += under; return; }
  const down = Math.min(top - r.top, -under);
  if (down > 0) sc.scrollTop -= down;
}
