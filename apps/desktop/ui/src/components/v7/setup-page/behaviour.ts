/* SetupPage's behaviour: the hello entrance's last beat. The page draws the logomark with its eyes shut when it enters as hello
   (`enter: 'hello'`); once the mark has arrived (its entrance animation ends), the eyes open with the logo's own morph. Reduced motion:
   they open at once, a short crossfade (the logo's own). Wired by wire.ts. */
import { reduced } from '../../../core/dom';

export function wireSetupPage(el: HTMLElement): void {
  if (el.dataset['enter'] !== 'hello') return;
  const box = el.querySelector<HTMLElement>('[data-kit-part~="SetupMark"]');
  const logo = box?.querySelector('boopis-logo') as (HTMLElement & { morph?: (s?: string) => unknown }) | null | undefined;
  if (!box || !logo) return;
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
