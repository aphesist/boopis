/* The shell's panes that are not shown (shell.css gives them content-visibility: hidden, L-code-39). In Chromium a CSS animation or
   transition that starts in one does not run until the pane is shown, so it would play then: a one-off animation skips to its end here. */
export const HIDDEN_PANES = '.hx-list:not(.is-active), .hx[data-left="rail"] .hx-side__inner, .hx:not([data-left="rail"]) .hx-rail, .hx-view:not(.is-active)';

/** in a pane that is not shown (or fading out): an animation that starts now would replay when it comes back */
export const inHiddenPane = (el: Element): boolean => !!el.closest(HIDDEN_PANES);

/* whether the engine keeps styling what is not rendered: WebKitGTK does (a change there settles unseen), Chromium waits for the show.
   null until the probe has answered */
let styled: boolean | null = null, probing = false;
export const stylesHidden = (): boolean | null => styled;
/** once, at boot: a transition asked for inside an unrendered box exists only where the engine styles it there */
export function probeHiddenStyle(doc: Document = document): void {
  if (probing || !doc.body || typeof requestAnimationFrame !== 'function') return;
  probing = true;
  const box = doc.createElement('div'), c = doc.createElement('i');
  box.style.cssText = 'content-visibility:hidden;position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';
  c.style.cssText = 'display:block;opacity:0;transition:opacity var(--dur-breathe) linear';   /* long enough to still run two frames on */
  box.setAttribute('aria-hidden', 'true'); box.append(c); doc.body.append(box);
  /* two frames before the change, so the box has been through a frame whatever else boot does */
  requestAnimationFrame(() => requestAnimationFrame(() => {
    c.style.opacity = '1';
    requestAnimationFrame(() => { styled = typeof c.getAnimations === 'function' && c.getAnimations().length > 0; box.remove(); });
  }));
}
