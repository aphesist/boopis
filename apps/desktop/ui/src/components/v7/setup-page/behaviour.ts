/* SetupPage's behaviour: the mark is alive (L-onboard-1). It follows the pointer with its capped gaze (the logo's `look`), turns happy
   while the pointer or the focus is at the actions, and opens its eyes as the hello entrance's last beat: drawn shut (`enter: 'hello'`),
   they open with the logo's own morph once the mark has arrived. Reduced motion: they open at once (the logo's crossfade). Wired by wire.ts. */
import { reduced } from '../../../core/dom';

type Logo = HTMLElement & { morph?: (s?: string | null) => unknown; follow?: (s: string, on: boolean) => unknown };

/** happy by the actions: hover and focus in and out in any order (the logo's follow keeps the last word) */
function happyAt(acts: HTMLElement, logo: Logo): void {
  const set = (on: boolean): void => { if (typeof logo.follow === 'function') logo.follow('happy', on); };
  acts.addEventListener('pointerenter', () => { set(true); });
  acts.addEventListener('pointerleave', () => { set(acts.matches(':focus-within')); });
  acts.addEventListener('focusin', () => { set(true); });
  acts.addEventListener('focusout', (e) => { if (!acts.contains(e.relatedTarget as Node | null)) set(acts.matches(':hover')); });
}

export function wireSetupPage(el: HTMLElement): void {
  const box = el.querySelector<HTMLElement>('[data-kit-part~="SetupMark"]');
  const logo = box?.querySelector<Logo>('boopis-logo');
  if (!box || !logo) return;
  logo.setAttribute('look', '');
  const acts = el.querySelector<HTMLElement>('.k7-setup__acts');
  if (acts?.querySelector('[data-kit~="Button"]')) happyAt(acts, logo);
  if (el.dataset['enter'] !== 'hello') return;
  let done = false;
  const open = (): void => {
    if (done) return; done = true;
    box.removeEventListener('animationend', onEnd);
    if (typeof logo.morph === 'function') logo.morph('idle');
    logo.removeAttribute('state');
  };
  const onEnd = (e: AnimationEvent): void => { if (e.target === box) open(); };
  if (reduced()) { open(); return; }
  box.addEventListener('animationend', onEnd);
  /* a mark whose animation never runs (a hidden window, a page torn down and redrawn) still wakes */
  setTimeout(open, 1000);
}
