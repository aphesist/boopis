const own = new WeakMap<HTMLElement, Map<string, string>>();

export function pin(el: HTMLElement, styles: Record<string, string>): void {
  const was = own.get(el) ?? new Map<string, string>();
  own.set(el, was);
  for (const [k, v] of Object.entries(styles)) {
    if (!was.has(k)) was.set(k, el.style.getPropertyValue(k));
    el.style.setProperty(k, v);
  }
}
export function unpin(el: HTMLElement): void {
  for (const [k, v] of own.get(el) ?? []) if (v) el.style.setProperty(k, v); else el.style.removeProperty(k);
  own.delete(el);
  if (!el.getAttribute('style')) el.removeAttribute('style');
}
export const CLIP = { 'overflow-x': 'visible', 'overflow-y': 'clip', 'pointer-events': 'none' };
export const outOfFlow = (x: number, y: number, w: number, shows: string): Record<string, string> => ({
  position: 'absolute', left: String(x) + 'px', top: String(y) + 'px', width: String(w) + 'px', 'box-sizing': 'border-box', display: shows,
  'margin-top': '0px', 'margin-right': '0px', 'margin-bottom': '0px', 'margin-left': '0px'
});
