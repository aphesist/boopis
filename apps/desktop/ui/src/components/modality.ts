/* Input modality (QA A6, A7): whether the person is moving with the keyboard or the pointer, as `data-modality` on the document. The
   focus ring follows it: `:focus-visible` alone shows a ring when a script moves the focus after a click (Settings' first page, the
   first run's primary, a menu's trigger after Esc), so under the pointer no ring is drawn (base.css) and no tooltip opens on focus
   (tooltip.ts); any key but Esc brings both back (Esc closes what a click opened, and its trigger takes the focus back: that is still
   the pointer's). Only the app starts it: the lab and the tests draw focus as forced. */
let started = false;

export type Modality = 'pointer' | 'keyboard';

/* base.css hides the ring on `data-ring-off`, set on the focused element and its parent under the pointer: a rule on the root's
   attribute restyled every element at each flip (Ctrl+K after a click: 4263 elements in the key's task) */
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

/** the current modality: `keyboard` where nothing tracks it (the lab, the tests), so focus draws as it always did */
export const modality = (): Modality => (document.documentElement.dataset['modality'] === 'pointer' ? 'pointer' : 'keyboard');
/** whether a focused element should show its ring and its tip now */
export const keyboardFocus = (el: Element): boolean => modality() === 'keyboard' && el.matches(':focus-visible');

/** start tracking: the window opens as the pointer's (a launch's first focus draws no ring), a key other than Esc makes it the keyboard's */
export function startModality(): void {
  if (started) return; started = true;
  set('pointer');
  window.addEventListener('pointerdown', () => { set('pointer'); }, true);
  window.addEventListener('keydown', (e) => { if (e.key !== 'Escape') set('keyboard'); }, true);
  window.addEventListener('focusin', markFocus, true);
  /* focus that leaves to nothing (blur to the body) takes the marks with it */
  window.addEventListener('focusout', (e) => { if (!e.relatedTarget) queueMicrotask(markFocus); }, true);
}
