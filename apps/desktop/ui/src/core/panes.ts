// HAZARD: in Chromium a CSS animation or transition started inside content-visibility: hidden does not run until the box is shown; WebKitGTK settles it unseen.
export const HIDDEN_PANES = '.hx-list:not(.is-active), .hx[data-left="rail"] .hx-side__inner, .hx:not([data-left="rail"]) .hx-rail, .hx-view:not(.is-active)';

export const inHiddenPane = (el: Element): boolean => !!el.closest(HIDDEN_PANES);

let styled: boolean | null = null, probing = false;
export const stylesHidden = (): boolean | null => styled;
export function probeHiddenStyle(doc: Document = document): void {
  if (probing || !doc.body || typeof requestAnimationFrame !== 'function') return;
  probing = true;
  const box = doc.createElement('div'), c = doc.createElement('i');
  box.style.cssText = 'content-visibility:hidden;position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';
  c.style.cssText = 'display:block;opacity:0;transition:opacity var(--dur-breathe) linear';
  box.setAttribute('aria-hidden', 'true'); box.append(c); doc.body.append(box);
  requestAnimationFrame(() => requestAnimationFrame(() => {
    c.style.opacity = '1';
    requestAnimationFrame(() => { styled = typeof c.getAnimations === 'function' && c.getAnimations().length > 0; box.remove(); });
  }));
}
