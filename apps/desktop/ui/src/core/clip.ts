export const isClipped = (el: HTMLElement): boolean => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1;

export function tipIfClipped(host: HTMLElement | null | undefined, textEl: HTMLElement | null | undefined, full: string): void {
  tipsIfClipped([[host, textEl, full]]);
}

export function tipsIfClipped(spots: ReadonlyArray<readonly [HTMLElement | null | undefined, HTMLElement | readonly (HTMLElement | null)[] | null | undefined, string]>): void {
  const todo: Array<[HTMLElement, string, boolean]> = [];
  for (const [host, textEl, full] of spots) {
    const parts = (Array.isArray(textEl) ? textEl : [textEl]).filter((x): x is HTMLElement => !!x && x.isConnected);
    if (!host || !parts.length) continue;
    if (host.hasAttribute('data-tip') && !host.hasAttribute('data-tip-auto')) continue;
    todo.push([host, full, parts.some(isClipped)]);
  }
  for (const [host, full, clipped] of todo) {
    if (clipped) { host.setAttribute('data-tip', full); host.setAttribute('data-tip-auto', ''); }
    else if (host.hasAttribute('data-tip-auto')) { host.removeAttribute('data-tip'); host.removeAttribute('data-tip-auto'); }
  }
}

export function clipSpots(root: ParentNode): Array<readonly [HTMLElement, readonly (HTMLElement | null)[], string]> {
  return [...root.querySelectorAll<HTMLElement>('.ui-row--item')].map((r) => {
    const t = r.querySelector<HTMLElement>('.ui-row__title'), l = r.querySelector<HTMLElement>('.ui-row__sub');
    return [r, [t, l], [t?.textContent ?? '', l?.textContent ?? ''].filter(Boolean).join('. ')] as const;
  });
}

export function watchCuts(host: HTMLElement): () => void {
  let seen = false;
  const check = (): void => { if (host.isConnected) { seen = true; tipsIfClipped(clipSpots(host)); } else if (seen) stop(); };
  let queued = 0;
  const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => { if (!queued) queued = requestAnimationFrame(() => { queued = 0; check(); }); });
  ro?.observe(host);
  const fonts = typeof document !== 'undefined' ? document.fonts : undefined;
  fonts?.addEventListener?.('loadingdone', check);
  void fonts?.ready?.then(check);
  check();
  function stop(): void { ro?.disconnect(); fonts?.removeEventListener?.('loadingdone', check); }
  return stop;
}
