/* Input modality (QA A6, A7): whether the person is moving with the keyboard or the pointer, as `data-modality` on the document. The
   focus ring follows it: `:focus-visible` alone shows a ring when a script moves the focus after a click (Settings' first page, the
   first run's primary, a menu's trigger after Esc), so under the pointer no ring is drawn (base.css) and no tooltip opens on focus
   (tooltip.ts); the first navigation key brings both back. Only the app starts it: the lab and the tests draw focus as forced. */
const NAV = new Set(['Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown', 'F6']);
let started = false;

export type Modality = 'pointer' | 'keyboard';
const set = (m: Modality): void => { if (document.documentElement.dataset['modality'] !== m) document.documentElement.dataset['modality'] = m; };

/** the current modality: `keyboard` where nothing tracks it (the lab, the tests), so focus draws as it always did */
export const modality = (): Modality => (document.documentElement.dataset['modality'] === 'pointer' ? 'pointer' : 'keyboard');
/** whether a focused element should show its ring and its tip now */
export const keyboardFocus = (el: Element): boolean => modality() === 'keyboard' && el.matches(':focus-visible');

/** start tracking: the window opens as the pointer's (a launch's first focus draws no ring), a navigation key makes it the keyboard's */
export function startModality(): void {
  if (started) return; started = true;
  set('pointer');
  window.addEventListener('pointerdown', () => { set('pointer'); }, true);
  window.addEventListener('keydown', (e) => { if (NAV.has(e.key) && !e.altKey && !e.metaKey && !(e.ctrlKey && e.key !== 'Tab')) set('keyboard'); }, true);
}
