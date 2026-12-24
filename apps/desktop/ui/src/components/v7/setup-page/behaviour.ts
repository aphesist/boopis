import { reduced } from '../../../core/dom';

type Logo = HTMLElement & { morph?: (s?: string | null) => unknown; follow?: (s: string, on: boolean) => unknown };

function happyAt(acts: HTMLElement, logo: Logo): void {
  const set = (on: boolean): void => { if (typeof logo.follow === 'function') logo.follow('happy', on); };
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
  setTimeout(open, 1000);
}
