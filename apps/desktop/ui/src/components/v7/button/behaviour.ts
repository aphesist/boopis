import { tokenMs } from '../../../core/dom';
import { emit } from '../events';

export function wireHold(b: HTMLElement): void {
  let timer = 0, armed = 0, words = '';
  const held = (): boolean => b.hasAttribute('data-held');
  const label = (): HTMLElement | null => b.querySelector<HTMLElement>('.k7-chip__label, .k7-btn__label');
  const disarm = (): void => { clearTimeout(armed); armed = 0; b.removeAttribute('data-armed'); const l = label(); if (l && !held() && words) l.textContent = words; };
  const commit = (): void => { if (!emit(b, 'ui:commit', undefined, true)) return; b.setAttribute('data-held', ''); };
  const ms = (): number => tokenMs('--dur-hold', 1000);
  const off = (): boolean => (b as HTMLButtonElement).disabled || b.getAttribute('aria-disabled') === 'true';
  const start = (): void => {
    if (held() || off()) return;
    b.setAttribute('data-holding', '');
    clearTimeout(timer);
    timer = window.setTimeout(() => { b.removeAttribute('data-holding'); commit(); }, ms());
  };
  const stop = (): void => { clearTimeout(timer); b.removeAttribute('data-holding'); };
  b.addEventListener('pointerdown', (e) => { if (e.button === 0) start(); });
  for (const t of ['pointerup', 'pointerleave', 'pointercancel', 'blur']) b.addEventListener(t, stop);
  b.addEventListener('keydown', (e) => {
    if (e.key === ' ' && !e.repeat) { e.preventDefault(); start(); return; }
    if (e.key !== 'Enter' || e.repeat || held() || off()) return;
    e.preventDefault();
    if (armed) { disarm(); commit(); return; }
    b.setAttribute('data-armed', '');
    const l = label(); words = l?.textContent ?? '';
    if (l) l.textContent = 'Press again to confirm';
    armed = window.setTimeout(disarm, 4000);
  });
  b.addEventListener('blur', () => { if (armed) disarm(); });
  b.addEventListener('keyup', (e) => { if (e.key === ' ') stop(); });
}

const ACTS = new WeakSet<Element>();
export function wireActions(g: HTMLElement): void {
  if (ACTS.has(g) || g.hasAttribute('data-column')) return;
  ACTS.add(g);
  let ro: ResizeObserver | null = null, watched: Element | null = null;
  const watch = (host: Element): void => {
    watched = host;
    let e: Element | null = host;
    for (let i = 0; e && e !== document.body && i < 4; i++, e = e.parentElement) ro?.observe(e);
  };
  const fit = (): void => {
    const host = g.parentElement;
    if (!host) return;
    if (ro && watched !== host) watch(host);
    g.removeAttribute('data-stack');
    const was = g.style.cssText;
    g.style.cssText = was + ';width:max-content;max-width:none;flex:none';
    const natural = g.getBoundingClientRect().width;
    g.style.cssText = was;
    const cs = getComputedStyle(host), room = host.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
    if (room > 0 && natural > room + 0.5) g.setAttribute('data-stack', '');
  };
  if (typeof ResizeObserver !== 'undefined') { ro = new ResizeObserver(fit); ro.observe(g); }
  fit();
  void document.fonts?.ready.then(fit);
}
