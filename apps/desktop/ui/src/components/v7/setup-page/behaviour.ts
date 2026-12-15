/* SetupPage's behaviour: the mark is alive (L-onboard-1). It follows the pointer with its capped gaze (the logo's `look`) except in a
   wait (the working eyes) or a step with a look of its own, turns happy while the pointer or the focus is at the actions, and opens its
   eyes as the hello entrance's last beat: drawn shut (`enter: 'hello'`), they open with the logo's own morph once the mark has arrived.
   Reduced motion: they open at once (the logo's crossfade). Wired by wire.ts. */
import { reduced } from '../../../core/dom';

type Logo = HTMLElement & { morph?: (s?: string | null) => unknown; follow?: (s: string, on: boolean) => unknown };

/** happy by the actions: hover and focus in and out in any order (the logo's follow keeps the last word) */
function happyAt(acts: HTMLElement, logo: Logo): void {
  const set = (on: boolean): void => { if (typeof logo.follow === 'function') logo.follow('happy', on); };
  /* the keyboard's focus only: the page puts the focus on its first button as it draws, and the speaker is at rest there (O04's stills) */
  const keyed = (): boolean => { try { return !!acts.querySelector(':focus-visible'); } catch { return acts.matches(':focus-within'); } };
  acts.addEventListener('pointerenter', () => { set(true); });
  acts.addEventListener('pointerleave', () => { set(keyed()); });
  acts.addEventListener('focusin', () => { if (keyed()) set(true); });
  acts.addEventListener('focusout', (e) => { if (!acts.contains(e.relatedTarget as Node | null)) set(acts.matches(':hover')); });
}

export function wireSetupPage(el: HTMLElement): void {
  const box = el.querySelector<HTMLElement>('[data-kit-part~="SetupMark"]');
  const logo = box?.querySelector<Logo>('boopis-logo');
  if (!box || !logo) return;
  /* a wait wears the working (grid) eyes and a thinking or doubting step its own look: they replace the pointer's follow and the
     happy at the actions (the focus lands on one as the page draws), which come back with the next page, the one without a wait */
  const working = el.hasAttribute('data-working'), own = logo.getAttribute('state'), calm = !working && (!own || own === 'sleeping');
  if (calm) logo.setAttribute('look', '');
  const acts = el.querySelector<HTMLElement>('.k7-setup__acts');
  if (calm && acts?.querySelector('[data-kit~="Button"]')) happyAt(acts, logo);
  if (el.dataset['enter'] !== 'hello') return;
  let done = false;
  const open = (): void => {
    if (done) return; done = true;
    box.removeEventListener('animationend', onEnd);
    if (typeof logo.morph === 'function') logo.morph(working ? 'compute' : 'idle');
    logo.removeAttribute('state');
  };
  const onEnd = (e: AnimationEvent): void => { if (e.target === box) open(); };
  if (reduced()) { open(); return; }
  box.addEventListener('animationend', onEnd);
  /* a mark whose animation never runs (a hidden window, a page torn down and redrawn) still wakes */
  setTimeout(open, 1000);
}
