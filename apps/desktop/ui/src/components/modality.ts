let started = false;

export type Modality = 'pointer' | 'keyboard';

const RING_OFF = 'data-ring-off';
let marked: Element[] = [];
function markFocus(): void {
  for (const e of marked) e.removeAttribute(RING_OFF);
  marked = [];
  const a = document.activeElement;
  if (modality() !== 'pointer' || !a || a === document.body || a === document.documentElement) return;
  marked = a.parentElement ? [a, a.parentElement] : [a];
  for (const e of marked) e.setAttribute(RING_OFF, '');
}

const set = (m: Modality): void => {
  if (document.documentElement.dataset['modality'] === m) return;
  document.documentElement.dataset['modality'] = m;
  markFocus();
};

export const modality = (): Modality => (document.documentElement.dataset['modality'] === 'pointer' ? 'pointer' : 'keyboard');
export const keyboardFocus = (el: Element): boolean => modality() === 'keyboard' && el.matches(':focus-visible');

export function startModality(): void {
  if (started) return; started = true;
  set('pointer');
  window.addEventListener('pointerdown', () => { set('pointer'); }, true);
  window.addEventListener('keydown', (e) => { if (e.key !== 'Escape') set('keyboard'); }, true);
  window.addEventListener('focusin', markFocus, true);
  window.addEventListener('focusout', (e) => { if (!e.relatedTarget) queueMicrotask(markFocus); }, true);
}
